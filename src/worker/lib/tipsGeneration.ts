/**
 * Daily tips の Queue 生成・Cron・Push enqueue。
 * HTTP と Cron は AI を直接呼ばず、TIPS_QUEUE に積む。
 */
import {
  TIPS_GENERATED_BODY_MAX_GRAPHEMES_EXCLUDING_URLS,
  TIPS_GENERATED_BODY_MAX_GRAPHEMES_INCLUDING_URLS,
  TIPS_GENERATED_TITLE_MAX_GRAPHEMES,
  TIPS_GENERATED_URL_MAX_COUNT,
  validateGeneratedTipsContent,
} from "@shared/tips";
import type { PushQueueMessage } from "./push";
import {
  currentJstDate,
  getTipPromptRow,
  hasTipGenerationLock,
  insertGeneratedTips,
  insertTipGenerationLock,
  listPromptTipsForDuplicateCheck,
  listPromptsNeedingGeneration,
  purgeExpiredReadTips,
  TIPS_DAILY_UNREAD_TARGET,
  TIPS_RECENT_TITLE_LIMIT,
  getPromptGenerationState,
} from "./tipsDb";

export const TIPS_DEFAULT_MODEL = "@cf/google/gemma-4-26b-a4b-it";
export const TIPS_ALLOWED_MODELS = [
  TIPS_DEFAULT_MODEL,
  "@cf/zai-org/glm-4.7-flash",
] as const;
export const TIPS_MAX_TOKENS = 800;

export interface TipsQueueMessage {
  promptId: string;
  userId: string;
  jstDate: string;
}

export interface TipsAiBinding {
  run: (model: string, input: Record<string, unknown>) => Promise<unknown>;
}

export interface TipsGenerationEnv {
  DB: D1Database;
  TIPS_QUEUE: Queue;
  TIPS_MODEL: string;
  AI?: TipsAiBinding;
  PUSH_QUEUE?: Queue;
}

export function isAllowedTipsModel(
  model: string,
): model is (typeof TIPS_ALLOWED_MODELS)[number] {
  return (TIPS_ALLOWED_MODELS as readonly string[]).includes(model);
}

export function parseTipsQueueMessage(body: unknown): TipsQueueMessage | null {
  if (typeof body !== "object" || body === null) {
    return null;
  }
  const record = body as Record<string, unknown>;
  if (
    typeof record.promptId !== "string" ||
    typeof record.userId !== "string" ||
    typeof record.jstDate !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(record.jstDate)
  ) {
    return null;
  }
  return {
    promptId: record.promptId,
    userId: record.userId,
    jstDate: record.jstDate,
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

export function buildTipsGenerationMessages(input: {
  title: string;
  prompt: string;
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
        "あなたは日本語の短い学習 tips を作るアシスタントです。",
        "thinking は禁止です。出力は JSON だけにしてください。",
        '形式は { "tips": [ { "title": "...", "body": "..." } ] } です。',
        `題名は 1〜${TIPS_GENERATED_TITLE_MAX_GRAPHEMES} 文字で、URL を含めないでください。`,
        `本文は URL を除いて 1〜${TIPS_GENERATED_BODY_MAX_GRAPHEMES_EXCLUDING_URLS} 文字、URL 込みで最大 ${TIPS_GENERATED_BODY_MAX_GRAPHEMES_INCLUDING_URLS} 文字です。`,
        `本文の URL は最大 ${TIPS_GENERATED_URL_MAX_COUNT} 件、http または https のみです。`,
        "既存題名と同じ話題を繰り返さないでください。",
      ].join(""),
    },
    {
      role: "user",
      content: [
        `prompt 題名: ${input.title}`,
        `prompt 本文: ${input.prompt}`,
        `不足件数: ${input.neededCount}`,
        "除外する既存題名:",
        excluded,
      ].join("\n"),
    },
  ];
}

export async function enqueueTipGeneration(
  env: Pick<TipsGenerationEnv, "TIPS_QUEUE">,
  message: TipsQueueMessage,
): Promise<void> {
  await env.TIPS_QUEUE.send(message);
}

export async function enqueueTipGenerationBestEffort(
  env: Pick<TipsGenerationEnv, "TIPS_QUEUE">,
  message: TipsQueueMessage,
): Promise<void> {
  try {
    await enqueueTipGeneration(env, message);
  } catch (error) {
    console.error("Failed to enqueue daily tips generation", error);
  }
}

export function getDailyTipsNotificationTag(
  promptId: string,
  jstDate: string,
): string {
  return `daily-tips:${promptId}:${jstDate}`;
}

async function enqueueDailyTipsPush(
  env: TipsGenerationEnv,
  input: { userId: string; promptId: string; promptTitle: string; jstDate: string },
): Promise<void> {
  if (!env.PUSH_QUEUE) {
    return;
  }

  const tag = getDailyTipsNotificationTag(input.promptId, input.jstDate);
  const message: PushQueueMessage = {
    userId: input.userId,
    notification: {
      title: "今日の tips",
      body: input.promptTitle,
      tag,
      data: {
        url: "/tips",
        promptId: input.promptId,
        jstDate: input.jstDate,
        tag,
      },
    },
  };

  try {
    await env.PUSH_QUEUE.send(message);
  } catch (error) {
    console.error("Failed to enqueue daily tips push", error);
  }
}

async function runTipsModel(
  env: TipsGenerationEnv,
  messages: Array<{ role: "system" | "user"; content: string }>,
): Promise<string | null> {
  if (!env.AI) {
    throw new Error("tips_ai_unbound");
  }
  if (!isAllowedTipsModel(env.TIPS_MODEL)) {
    console.error("Unknown TIPS_MODEL", env.TIPS_MODEL);
    return null;
  }

  const result = await env.AI.run(env.TIPS_MODEL, {
    messages,
    max_tokens: TIPS_MAX_TOKENS,
    chat_template_kwargs: { enable_thinking: false },
  });
  return extractAiMessageContent(result);
}

export async function processTipsQueueMessage(
  env: TipsGenerationEnv,
  body: unknown,
): Promise<"ack" | "retry"> {
  const message = parseTipsQueueMessage(body);
  if (!message) {
    console.error("Invalid daily tips queue message", body);
    return "ack";
  }

  const prompt = await getTipPromptRow(env.DB, message.promptId);
  if (
    !prompt ||
    prompt.user_id !== message.userId ||
    Number(prompt.enabled) !== 1
  ) {
    return "ack";
  }

  if (await hasTipGenerationLock(env.DB, prompt.id, message.jstDate)) {
    return "ack";
  }

  const state = await getPromptGenerationState(
    env.DB,
    prompt.id,
    message.jstDate,
  );
  if (state.unreadCount >= TIPS_DAILY_UNREAD_TARGET) {
    return "ack";
  }

  const neededCount = TIPS_DAILY_UNREAD_TARGET - state.unreadCount;
  const existingTips = await listPromptTipsForDuplicateCheck(env.DB, prompt.id);
  const existingTitles = existingTips
    .slice(0, TIPS_RECENT_TITLE_LIMIT)
    .map((tip) => tip.title);

  let content: string | null;
  try {
    content = await runTipsModel(
      env,
      buildTipsGenerationMessages({
        title: prompt.title,
        prompt: prompt.prompt,
        neededCount,
        existingTitles,
      }),
    );
  } catch (error) {
    console.error("Failed to generate daily tips", error);
    return "retry";
  }

  if (content === null) {
    return "ack";
  }

  const savable = validateGeneratedTipsContent(content, existingTips).slice(
    0,
    neededCount,
  );
  await insertGeneratedTips(env.DB, {
    userId: prompt.user_id,
    promptId: prompt.id,
    tips: savable,
  });

  if (savable.length < neededCount) {
    return "ack";
  }

  await insertTipGenerationLock(env.DB, prompt.id, message.jstDate);
  await enqueueDailyTipsPush(env, {
    userId: prompt.user_id,
    promptId: prompt.id,
    promptTitle: prompt.title,
    jstDate: message.jstDate,
  });
  return "ack";
}

export async function processTipsQueueBatch(
  batch: MessageBatch<unknown>,
  env: Env,
): Promise<void> {
  for (const message of batch.messages) {
    let outcome: "ack" | "retry" = "retry";
    try {
      outcome = await processTipsQueueMessage(env, message.body);
    } catch (error) {
      console.error("Failed to process daily tips queue message", error);
      outcome = "retry";
    }

    if (outcome === "retry") {
      message.retry();
    } else {
      message.ack();
    }
  }
}

export async function processDailyTipsSchedule(
  env: Env,
  now: Date = new Date(),
): Promise<void> {
  await purgeExpiredReadTips(env.DB, now);

  const jstDate = currentJstDate(now);
  const prompts = await listPromptsNeedingGeneration(env.DB, jstDate);
  if (prompts.length === 0) {
    return;
  }

  await env.TIPS_QUEUE.sendBatch(
    prompts.map((prompt) => ({
      body: {
        promptId: prompt.promptId,
        userId: prompt.userId,
        jstDate,
      } satisfies TipsQueueMessage,
    })),
  );
}

export function isTipsQueueName(queueName: string): boolean {
  return queueName.startsWith("daily-tips");
}

export function isPushQueueName(queueName: string): boolean {
  return queueName.startsWith("push-notifications");
}
