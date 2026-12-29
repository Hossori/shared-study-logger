import { Hono } from "hono";
import {
  CreateTipPromptRequestSchema,
  OkResponseSchema,
  TipPromptResponseSchema,
  TipPromptsResponseSchema,
  UpdateTipPromptRequestSchema,
} from "@shared/schemas";
import { jsonParsed, parseResourceId } from "../lib/httpSchema";
import {
  countEnabledTipPrompts,
  createTipPrompt,
  currentJstDate,
  disableTipPromptAndPurgeVisibleTips,
  getEnabledTipPromptForUser,
  getOwnedEnabledTipPrompt,
  getPromptGenerationState,
  listEnabledTipPrompts,
  TIPS_DAILY_UNREAD_TARGET,
  TIPS_ENABLED_PROMPT_LIMIT,
  toTipPrompt,
  updateTipPrompt,
} from "../lib/tipsDb";
import { enqueueTipGenerationBestEffort } from "../lib/tipsGeneration";
import type { AuthVariables } from "../middleware/requireAuth";

/**
 * Daily tips の prompt API
 * - GET    /                 有効な prompt 一覧
 * - POST   /                 作成（生成は Queue）
 * - PATCH  /:promptId        題名・本文の更新
 * - DELETE /:promptId        無効化と未読・期限内既読の削除
 * - POST   /:promptId/retry  生成の再試行
 * requireAuth は index.ts でマウント時に適用する。
 */
export const tipPromptsRoutes = new Hono<{
  Bindings: Env;
  Variables: AuthVariables;
}>();

tipPromptsRoutes.get("/", async (c) => {
  const user = c.get("user");
  const prompts = await listEnabledTipPrompts(
    c.env.DB,
    user.id,
    currentJstDate(),
  );
  return jsonParsed(c, TipPromptsResponseSchema, { prompts });
});

tipPromptsRoutes.post("/", async (c) => {
  const user = c.get("user");
  const json = await c.req.json().catch(() => null);
  const parsed = CreateTipPromptRequestSchema.safeParse(json);
  if (!parsed.success) {
    return c.json(
      { error: "invalid_request", issues: parsed.error.issues },
      400,
    );
  }

  const enabledCount = await countEnabledTipPrompts(c.env.DB, user.id);
  if (enabledCount >= TIPS_ENABLED_PROMPT_LIMIT) {
    return c.json({ error: "prompt_limit_reached" }, 409);
  }

  const row = await createTipPrompt(c.env.DB, {
    id: crypto.randomUUID(),
    userId: user.id,
    title: parsed.data.title,
    prompt: parsed.data.prompt,
  });

  const jstDate = currentJstDate();
  await enqueueTipGenerationBestEffort(c.env, {
    promptId: row.id,
    userId: user.id,
    jstDate,
  });

  const state = await getPromptGenerationState(c.env.DB, row.id, jstDate);
  return jsonParsed(
    c,
    TipPromptResponseSchema,
    { prompt: toTipPrompt(row, state) },
    201,
  );
});

tipPromptsRoutes.post("/:promptId/retry", async (c) => {
  const user = c.get("user");
  const promptId = parseResourceId(c.req.param("promptId"));
  if (!promptId) {
    return c.json({ error: "invalid_request" }, 400);
  }

  const row = await getOwnedEnabledTipPrompt(c.env.DB, user.id, promptId);
  if (!row) {
    return c.json({ error: "not_found" }, 404);
  }

  const jstDate = currentJstDate();
  const state = await getPromptGenerationState(c.env.DB, promptId, jstDate);
  if (state.lockedToday || state.unreadCount >= TIPS_DAILY_UNREAD_TARGET) {
    return c.json({ error: "not_retryable" }, 409);
  }

  await enqueueTipGenerationBestEffort(c.env, {
    promptId,
    userId: user.id,
    jstDate,
  });
  return jsonParsed(c, OkResponseSchema, { ok: true });
});

tipPromptsRoutes.patch("/:promptId", async (c) => {
  const user = c.get("user");
  const promptId = parseResourceId(c.req.param("promptId"));
  if (!promptId) {
    return c.json({ error: "invalid_request" }, 400);
  }

  const existing = await getOwnedEnabledTipPrompt(c.env.DB, user.id, promptId);
  if (!existing) {
    return c.json({ error: "not_found" }, 404);
  }

  const json = await c.req.json().catch(() => null);
  const parsed = UpdateTipPromptRequestSchema.safeParse(json);
  if (!parsed.success) {
    return c.json(
      { error: "invalid_request", issues: parsed.error.issues },
      400,
    );
  }

  const updated = await updateTipPrompt(c.env.DB, promptId, parsed.data);
  if (!updated) {
    return c.json({ error: "not_found" }, 404);
  }

  const prompt = await getEnabledTipPromptForUser(
    c.env.DB,
    user.id,
    promptId,
    currentJstDate(),
  );
  if (!prompt) {
    return c.json({ error: "not_found" }, 404);
  }
  return jsonParsed(c, TipPromptResponseSchema, { prompt });
});

tipPromptsRoutes.delete("/:promptId", async (c) => {
  const user = c.get("user");
  const promptId = parseResourceId(c.req.param("promptId"));
  if (!promptId) {
    return c.json({ error: "invalid_request" }, 400);
  }

  const disabled = await disableTipPromptAndPurgeVisibleTips(
    c.env.DB,
    user.id,
    promptId,
  );
  if (!disabled) {
    return c.json({ error: "not_found" }, 404);
  }
  return jsonParsed(c, OkResponseSchema, { ok: true });
});
