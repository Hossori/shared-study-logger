/**
 * デイリーインプットの Queue 生成・Cron・Push enqueue。
 * HTTP と Cron は AI を直接呼ばず、DAILY_INPUT_QUEUE に積む。
 */
import {
  DAILY_INPUT_PROMPT_BODY_TARGET_MAX,
  DAILY_INPUT_PROMPT_BODY_TARGET_MIN,
  DAILY_INPUT_PROMPT_TITLE_TARGET_MAX,
  DAILY_INPUT_PROMPT_TITLE_TARGET_MIN,
  validateGeneratedInputItemsContent,
} from "@shared/daily-input";
import type { PushQueueMessage } from "./push";
import {
  countUnreadForTopic,
  currentJstDate,
  DAILY_INPUT_CURRENT_SET_TARGET,
  DAILY_INPUT_RECENT_TITLE_LIMIT,
  getDailyInputTopicRow,
  hasDailyInputGenerationLock,
  insertDailyInputGenerationLock,
  prepareTopicBeforeGeneration,
  insertGeneratedInputs,
  listTopicInputsForDuplicateCheck,
  listTopicsNeedingDailyPrepOnly,
  listTopicsNeedingGeneration,
  purgeExpiredArchivedInputs,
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
  /** 06:00 日次経由のみ true。既読のアーカイブと保存済みの詳細除去。 */
  dailyPrep?: boolean;
  /** 06:00 日次でロック済み（前日以前作成・当日朝の再試行完了）トピックは prep のみ。 */
  prepOnly?: boolean;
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
    record.dailyPrep !== undefined &&
    typeof record.dailyPrep !== "boolean"
  ) {
    return null;
  }
  if (
    record.prepOnly !== undefined &&
    typeof record.prepOnly !== "boolean"
  ) {
    return null;
  }
  const dailyPrep = record.dailyPrep === true ? true : undefined;
  const prepOnly = record.prepOnly === true ? true : undefined;
  if (prepOnly && !dailyPrep) {
    return null;
  }
  return {
    topicId: record.topicId,
    userId: record.userId,
    jstDate: record.jstDate,
    ...(dailyPrep ? { dailyPrep } : {}),
    ...(prepOnly ? { prepOnly } : {}),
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
  env: Pick<DailyInputGenerationEnv, "DAILY_INPUT_QUEUE">,
  message: DailyInputQueueMessage,
): Promise<void> {
  await env.DAILY_INPUT_QUEUE.send(message);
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
      body: input.topicTitle,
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

  if (message.prepOnly === true && message.dailyPrep === true) {
    await prepareTopicBeforeGeneration(env.DB, topic.id, message.jstDate);
    return "ack";
  }

  if (await hasDailyInputGenerationLock(env.DB, topic.id, message.jstDate)) {
    return "ack";
  }

  if (message.dailyPrep === true) {
    await prepareTopicBeforeGeneration(env.DB, topic.id, message.jstDate);
  }

  const unreadCount = await countUnreadForTopic(env.DB, topic.id);

  if (unreadCount >= DAILY_INPUT_CURRENT_SET_TARGET) {
    await insertDailyInputGenerationLock(env.DB, topic.id, message.jstDate);
    await clearDailyInputGenerationNeedsRetry(env.DB, topic.id);
    return "ack";
  }

  const neededCount = DAILY_INPUT_CURRENT_SET_TARGET - unreadCount;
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
    return "ack";
  }

  const savable = validateGeneratedInputItemsContent(content).slice(
    0,
    neededCount,
  );

  if (savable.length === 0) {
    await setDailyInputGenerationNeedsRetry(env.DB, topic.id, true);
    return "ack";
  }

  await insertGeneratedInputs(env.DB, {
    userId: topic.user_id,
    topicId: topic.id,
    items: savable,
  });

  if (savable.length < neededCount) {
    await setDailyInputGenerationNeedsRetry(env.DB, topic.id, true);
    return "ack";
  }

  await insertDailyInputGenerationLock(env.DB, topic.id, message.jstDate);
  await clearDailyInputGenerationNeedsRetry(env.DB, topic.id);
  await enqueueDailyInputPush(env, {
    userId: topic.user_id,
    topicId: topic.id,
    topicTitle: topic.title,
    jstDate: message.jstDate,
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

export async function processDailyInputQueueBatch(
  batch: MessageBatch<unknown>,
  env: Env,
): Promise<void> {
  for (const message of batch.messages) {
    let outcome: "ack" | "retry" = "retry";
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
      } else {
        message.retry();
      }
    } else {
      message.ack();
    }
  }
}

export async function processDailyInputSchedule(
  env: Env,
  now: Date = new Date(),
): Promise<void> {
  await purgeExpiredArchivedInputs(env.DB, now);

  const jstDate = currentJstDate(now);
  const prepOnlyTopics = await listTopicsNeedingDailyPrepOnly(env.DB, jstDate);
  const topics = await listTopicsNeedingGeneration(env.DB, jstDate);
  const batch = [
    ...prepOnlyTopics.map((topic) => ({
      body: {
        topicId: topic.topicId,
        userId: topic.userId,
        jstDate,
        dailyPrep: true,
        prepOnly: true,
      } satisfies DailyInputQueueMessage,
    })),
    ...topics.map((topic) => ({
      body: {
        topicId: topic.topicId,
        userId: topic.userId,
        jstDate,
        dailyPrep: true,
      } satisfies DailyInputQueueMessage,
    })),
  ];
  if (batch.length === 0) {
    return;
  }

  await env.DAILY_INPUT_QUEUE.sendBatch(batch);
}

export function isDailyInputQueueName(queueName: string): boolean {
  return queueName.startsWith("daily-input");
}

export function isPushQueueName(queueName: string): boolean {
  return queueName.startsWith("push-notifications");
}