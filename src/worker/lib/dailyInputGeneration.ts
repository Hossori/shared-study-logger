/**
 * デイリーインプットの Queue 生成・Cron・Push enqueue。
 * 整理は dailyInputOrganization.ts。HTTP と Cron は AI を直接呼ばず Queue に積む。
 */
import {
  DAILY_INPUT_PROMPT_BODY_TARGET_MAX,
  DAILY_INPUT_PROMPT_BODY_TARGET_MIN,
  DAILY_INPUT_PROMPT_TITLE_TARGET_MAX,
  DAILY_INPUT_PROMPT_TITLE_TARGET_MIN,
  DAILY_INPUT_UNREAD_SET_SIZE,
  validateGeneratedInputItemsContent,
} from "@shared/daily-input";
import type { PushQueueMessage } from "./push";
import { processDailyInputOrganization } from "./dailyInputOrganization";
import {
  countUnreadForTopic,
  currentJstDate,
  DAILY_INPUT_RECENT_TITLE_LIMIT,
  markDailyInputGenerationFinished,
  markDailyInputGenerationStarted,
  getDailyInputTopicRow,
  hasDailyInputGenerationLock,
  insertDailyInputGenerationLock,
  insertGeneratedInputs,
  listTopicInputsForDuplicateCheck,
  listTopicsNeedingGeneration,
  setDailyInputGenerationNeedsRetry,
  clearDailyInputGenerationNeedsRetry,
} from "./dailyInputDb";

export const DAILY_INPUT_DEFAULT_MODEL = "@cf/google/gemma-4-26b-a4b-it";
export const DAILY_INPUT_ALLOWED_MODELS = [
  DAILY_INPUT_DEFAULT_MODEL,
  "@cf/zai-org/glm-4.7-flash",
] as const;
export const DAILY_INPUT_MAX_TOKENS = 800;

/** `cloudflare.config.ts` の daily-input Queue `maxRetries` と一致させる。 */
export const DAILY_INPUT_QUEUE_MAX_RETRIES = 3;

export interface DailyInputQueueMessage {
  topicId: string;
  userId: string;
  jstDate: string;
  /** 06:00 日次の生成メッセージのみ true（通知の出し分け）。 */
  fromDailySchedule?: boolean;
}

export interface DailyInputAiBinding {
  run: (model: string, input: Record<string, unknown>) => Promise<unknown>;
}

export interface DailyInputGenerationEnv {
  DB: D1Database;
  DAILY_INPUT_QUEUE: Queue;
  DAILY_INPUT_MODEL: string;
  AI?: DailyInputAiBinding;
  PUSH_QUEUE?: Queue;
}

export function isAllowedDailyInputModel(
  model: string,
): model is (typeof DAILY_INPUT_ALLOWED_MODELS)[number] {
  return (DAILY_INPUT_ALLOWED_MODELS as readonly string[]).includes(model);
}

export function parseDailyInputQueueMessage(
  body: unknown,
): DailyInputQueueMessage | null {
  if (typeof body !== "object" || body === null) {
    return null;
  }
  const record = body as Record<string, unknown>;
  if (
    typeof record.topicId !== "string" ||
    typeof record.userId !== "string" ||
    typeof record.jstDate !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(record.jstDate)
  ) {
    return null;
  }
  if (
    record.fromDailySchedule !== undefined &&
    typeof record.fromDailySchedule !== "boolean"
  ) {
    return null;
  }
  const fromDailySchedule =
    record.fromDailySchedule === true ? true : undefined;
  return {
    topicId: record.topicId,
    userId: record.userId,
    jstDate: record.jstDate,
    ...(fromDailySchedule ? { fromDailySchedule } : {}),
  };
}

export function extractAiMessageContent(result: unknown): string | null {
  if (typeof result === "string" && result.trim().length > 0) {
    return result;
  }
  if (typeof result !== "object" || result === null) {
    return null;
  }

  const record = result as Record<string, unknown>;
  if (typeof record.response === "string" && record.response.trim().length > 0) {
    return record.response;
  }

  const choices = record.choices;
  if (!Array.isArray(choices) || choices.length === 0) {
    return null;
  }
  const first = choices[0];
  if (typeof first !== "object" || first === null) {
    return null;
  }
  const message = (first as Record<string, unknown>).message;
  if (typeof message !== "object" || message === null) {
    return null;
  }
  const content = (message as Record<string, unknown>).content;
  if (typeof content === "string" && content.trim().length > 0) {
    return content;
  }
  return null;
}

export function buildDailyInputGenerationMessages(input: {
  title: string;
  content: string;
  neededCount: number;
  existingTitles: string[];
}): Array<{ role: "system" | "user"; content: string }> {
  const excluded =
    input.existingTitles.length === 0
      ? "なし"
      : input.existingTitles.map((title) => `- ${title}`).join("\n");

  return [
    {
      role: "system",
      content: [
        "あなたは日本語の短い学習インプットを作るアシスタントです。",
        "thinking は禁止です。出力は JSON だけにしてください。",
        '形式は { "inputs": [ { "title": "...", "body": "..." } ] } です。',
        "1件につき1つの知識に絞り、過度な一般論を避け、具体的な事実や仕組みを中心にしてください。",
        `題名はおよそ ${DAILY_INPUT_PROMPT_TITLE_TARGET_MIN}〜${DAILY_INPUT_PROMPT_TITLE_TARGET_MAX} 文字、本文はおよそ ${DAILY_INPUT_PROMPT_BODY_TARGET_MIN}〜${DAILY_INPUT_PROMPT_BODY_TARGET_MAX} 文字にしてください。`,
        "既存題名と同じ話題を繰り返さないでください。",
      ].join(""),
    },
    {
      role: "user",
      content: [
        `トピック名: ${input.title}`,
        `内容: ${input.content}`,
        `不足件数: ${input.neededCount}`,
        "除外する既存題名:",
        excluded,
      ].join("\n"),
    },
  ];
}

export async function enqueueDailyInputGeneration(
  env: Pick<DailyInputGenerationEnv, "DAILY_INPUT_QUEUE" | "DB">,
  message: DailyInputQueueMessage,
): Promise<void> {
  await markDailyInputGenerationStarted(env.DB, message.topicId);
  try {
    await env.DAILY_INPUT_QUEUE.send(message);
  } catch (error) {
    await markDailyInputGenerationFinished(env.DB, message.topicId);
    throw error;
  }
}

export async function enqueueDailyInputGenerationBestEffort(
  env: Pick<DailyInputGenerationEnv, "DAILY_INPUT_QUEUE" | "DB">,
  message: DailyInputQueueMessage,
): Promise<void> {
  try {
    await enqueueDailyInputGeneration(env, message);
  } catch (error) {
    console.error("Failed to enqueue daily input generation", error);
    await setDailyInputGenerationNeedsRetry(env.DB, message.topicId, true);
  }
}

export function getDailyInputNotificationTag(
  topicId: string,
  jstDate: string,
): string {
  return `daily-input:${topicId}:${jstDate}`;
}

async function enqueueDailyInputPush(
  env: DailyInputGenerationEnv,
  input: {
    userId: string;
    topicId: string;
    topicTitle: string;
    jstDate: string;
    body: string;
  },
): Promise<void> {
  if (!env.PUSH_QUEUE) {
    return;
  }

  const tag = getDailyInputNotificationTag(input.topicId, input.jstDate);
  const message: PushQueueMessage = {
    userId: input.userId,
    notification: {
      title: "デイリーインプット",
      body: input.body,
      tag,
      data: {
        url: `/daily-input/topics/${input.topicId}`,
        topicId: input.topicId,
        jstDate: input.jstDate,
        tag,
      },
    },
  };

  try {
    await env.PUSH_QUEUE.send(message);
  } catch (error) {
    console.error("Failed to enqueue daily input push", error);
  }
}

async function runDailyInputModel(
  env: DailyInputGenerationEnv,
  messages: Array<{ role: "system" | "user"; content: string }>,
): Promise<string | null> {
  if (!env.AI) {
    throw new Error("daily_input_ai_unbound");
  }
  if (!isAllowedDailyInputModel(env.DAILY_INPUT_MODEL)) {
    console.error("Unknown DAILY_INPUT_MODEL", env.DAILY_INPUT_MODEL);
    return null;
  }

  const result = await env.AI.run(env.DAILY_INPUT_MODEL, {
    messages,
    max_tokens: DAILY_INPUT_MAX_TOKENS,
    chat_template_kwargs: { enable_thinking: false },
  });
  return extractAiMessageContent(result);
}

export async function processDailyInputQueueMessage(
  env: DailyInputGenerationEnv,
  body: unknown,
): Promise<"ack" | "retry"> {
  const message = parseDailyInputQueueMessage(body);
  if (!message) {
    console.error("Invalid daily input queue message", body);
    return "ack";
  }

  const topic = await getDailyInputTopicRow(env.DB, message.topicId);
  if (
    !topic ||
    topic.user_id !== message.userId ||
    Number(topic.enabled) !== 1
  ) {
    return "ack";
  }

  if (Number(topic.generation_in_progress) === 0) {
    await markDailyInputGenerationStarted(env.DB, topic.id);
  }

  if (await hasDailyInputGenerationLock(env.DB, topic.id, message.jstDate)) {
    return "ack";
  }

  const unreadCount = await countUnreadForTopic(env.DB, topic.id);

  if (unreadCount >= DAILY_INPUT_UNREAD_SET_SIZE) {
    await insertDailyInputGenerationLock(env.DB, topic.id, message.jstDate);
    await clearDailyInputGenerationNeedsRetry(env.DB, topic.id);
    return "ack";
  }

  const neededCount = DAILY_INPUT_UNREAD_SET_SIZE - unreadCount;
  const existingInputs = await listTopicInputsForDuplicateCheck(
    env.DB,
    topic.id,
  );
  const existingTitles = existingInputs
    .slice(0, DAILY_INPUT_RECENT_TITLE_LIMIT)
    .map((item) => item.title);

  let content: string | null;
  try {
    content = await runDailyInputModel(
      env,
      buildDailyInputGenerationMessages({
        title: topic.title,
        content: topic.content,
        neededCount,
        existingTitles,
      }),
    );
  } catch (error) {
    console.error("Failed to generate daily inputs", error);
    return "retry";
  }

  if (content === null) {
    await setDailyInputGenerationNeedsRetry(env.DB, topic.id, true);
    if (message.fromDailySchedule) {
      await enqueueDailyInputPush(env, {
        userId: topic.user_id,
        topicId: topic.id,
        topicTitle: topic.title,
        jstDate: message.jstDate,
        body: `${topic.title}の生成に失敗しました`,
      });
    }
    return "ack";
  }

  const savable = validateGeneratedInputItemsContent(content).slice(
    0,
    neededCount,
  );

  if (savable.length === 0) {
    await setDailyInputGenerationNeedsRetry(env.DB, topic.id, true);
    if (message.fromDailySchedule) {
      await enqueueDailyInputPush(env, {
        userId: topic.user_id,
        topicId: topic.id,
        topicTitle: topic.title,
        jstDate: message.jstDate,
        body: `${topic.title}の生成に失敗しました`,
      });
    }
    return "ack";
  }

  await insertGeneratedInputs(env.DB, {
    userId: topic.user_id,
    topicId: topic.id,
    items: savable,
  });

  if (savable.length < neededCount) {
    await setDailyInputGenerationNeedsRetry(env.DB, topic.id, true);
    if (message.fromDailySchedule) {
      await enqueueDailyInputPush(env, {
        userId: topic.user_id,
        topicId: topic.id,
        topicTitle: topic.title,
        jstDate: message.jstDate,
        body: topic.title,
      });
    }
    return "ack";
  }

  await insertDailyInputGenerationLock(env.DB, topic.id, message.jstDate);
  await clearDailyInputGenerationNeedsRetry(env.DB, topic.id);
  await enqueueDailyInputPush(env, {
    userId: topic.user_id,
    topicId: topic.id,
    topicTitle: topic.title,
    jstDate: message.jstDate,
    body: topic.title,
  });
  return "ack";
}

async function markDailyInputQueueFailureFinal(
  env: Pick<DailyInputGenerationEnv, "DB">,
  body: unknown,
): Promise<void> {
  const parsed = parseDailyInputQueueMessage(body);
  if (!parsed) {
    return;
  }
  await setDailyInputGenerationNeedsRetry(env.DB, parsed.topicId, true);
}

function topicIdFromQueueBody(body: unknown): string | null {
  const parsed = parseDailyInputQueueMessage(body);
  return parsed?.topicId ?? null;
}

export async function processDailyInputQueueBatch(
  batch: MessageBatch<unknown>,
  env: Env,
): Promise<void> {
  for (const message of batch.messages) {
    let outcome: "ack" | "retry" = "retry";
    const topicId = topicIdFromQueueBody(message.body);
    try {
      outcome = await processDailyInputQueueMessage(env, message.body);
    } catch (error) {
      console.error("Failed to process daily input queue message", error);
      outcome = "retry";
    }

    if (outcome === "retry") {
      if (message.attempts > DAILY_INPUT_QUEUE_MAX_RETRIES) {
        await markDailyInputQueueFailureFinal(env, message.body);
        message.ack();
        if (topicId) {
          await markDailyInputGenerationFinished(env.DB, topicId);
        }
      } else {
        message.retry();
      }
    } else {
      message.ack();
      if (topicId) {
        await markDailyInputGenerationFinished(env.DB, topicId);
      }
    }
  }
}

export async function processDailyInputSchedule(
  env: Env,
  now: Date = new Date(),
): Promise<void> {
  await processDailyInputOrganization(env, now);

  const jstDate = currentJstDate(now);
  const topics = await listTopicsNeedingGeneration(env.DB, jstDate);
  if (topics.length === 0) {
    return;
  }

  for (const topic of topics) {
    try {
      await enqueueDailyInputGeneration(env, {
        topicId: topic.topicId,
        userId: topic.userId,
        jstDate,
        fromDailySchedule: true,
      });
    } catch (error) {
      console.error(
        "Failed to enqueue scheduled daily input generation",
        topic.topicId,
        error,
      );
      await setDailyInputGenerationNeedsRetry(env.DB, topic.topicId, true);
    }
  }
}

export function isDailyInputQueueName(queueName: string): boolean {
  return queueName.startsWith("daily-input");
}

export function isPushQueueName(queueName: string): boolean {
  return queueName.startsWith("push-notifications");
}