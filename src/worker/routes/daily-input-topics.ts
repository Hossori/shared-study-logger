import { Hono } from "hono";
import {
  CreateDailyInputTopicRequestSchema,
  DailyInputTopicResponseSchema,
  DailyInputTopicsResponseSchema,
  DailyInputsResponseSchema,
  OkResponseSchema,
  UpdateDailyInputTopicRequestSchema,
} from "@shared/schemas";
import { DAILY_INPUT_MAX_ENABLED_TOPICS } from "@shared/daily-input";
import { jsonParsed, parseResourceId } from "../lib/httpSchema";
import {
  countEnabledDailyInputTopics,
  createDailyInputTopic,
  currentJstDate,
  disableDailyInputTopicAndPurgeVisibleInputs,
  getDailyInputTopicForUser,
  getEnabledDailyInputTopicForUser,
  getOwnedDailyInputTopic,
  getOwnedEnabledDailyInputTopic,
  getTopicGenerationState,
  listCurrentInputsForTopic,
  listEnabledDailyInputTopics,
  toDailyInputTopic,
  updateDailyInputTopic,
} from "../lib/dailyInputDb";
import { enqueueDailyInputGenerationBestEffort } from "../lib/dailyInputGeneration";
import {
  enqueueDailyInputTopicRetry,
  markDailyInputRetryEnqueueFailed,
  resolveDailyInputTopicRetry,
} from "../lib/dailyInputRetry";
import type { AuthVariables } from "../middleware/requireAuth";

/**
 * デイリーインプットのトピック API
 */
export const dailyInputTopicsRoutes = new Hono<{
  Bindings: Env;
  Variables: AuthVariables;
}>();

dailyInputTopicsRoutes.get("/", async (c) => {
  const user = c.get("user");
  const jstDate = currentJstDate();
  const topics = await listEnabledDailyInputTopics(c.env.DB, user.id, jstDate);

  return jsonParsed(c, DailyInputTopicsResponseSchema, { topics });
});

dailyInputTopicsRoutes.get("/:topicId", async (c) => {
  const user = c.get("user");
  const topicId = parseResourceId(c.req.param("topicId"));
  if (!topicId) {
    return c.json({ error: "invalid_request" }, 400);
  }

  const topic = await getDailyInputTopicForUser(
    c.env.DB,
    user.id,
    topicId,
    currentJstDate(),
  );
  if (!topic) {
    return c.json({ error: "not_found" }, 404);
  }
  return jsonParsed(c, DailyInputTopicResponseSchema, { topic });
});

dailyInputTopicsRoutes.get("/:topicId/inputs", async (c) => {
  const user = c.get("user");
  const topicId = parseResourceId(c.req.param("topicId"));
  if (!topicId) {
    return c.json({ error: "invalid_request" }, 400);
  }

  const row = await getOwnedDailyInputTopic(c.env.DB, user.id, topicId);
  if (!row) {
    return c.json({ error: "not_found" }, 404);
  }

  const inputs = await listCurrentInputsForTopic(c.env.DB, user.id, topicId);
  return jsonParsed(c, DailyInputsResponseSchema, { inputs });
});

dailyInputTopicsRoutes.post("/", async (c) => {
  const user = c.get("user");
  const json = await c.req.json().catch(() => null);
  const parsed = CreateDailyInputTopicRequestSchema.safeParse(json);
  if (!parsed.success) {
    return c.json(
      { error: "invalid_request", issues: parsed.error.issues },
      400,
    );
  }

  const enabledCount = await countEnabledDailyInputTopics(c.env.DB, user.id);
  if (enabledCount >= DAILY_INPUT_MAX_ENABLED_TOPICS) {
    return c.json({ error: "topic_limit_reached" }, 409);
  }

  const row = await createDailyInputTopic(c.env.DB, {
    id: crypto.randomUUID(),
    userId: user.id,
    title: parsed.data.title,
    content: parsed.data.content,
  });

  const jstDate = currentJstDate();
  await enqueueDailyInputGenerationBestEffort(c.env, {
    topicId: row.id,
    userId: user.id,
    jstDate,
  });

  const state = await getTopicGenerationState(c.env.DB, row.id, jstDate);
  return jsonParsed(
    c,
    DailyInputTopicResponseSchema,
    { topic: toDailyInputTopic(row, state) },
    201,
  );
});

dailyInputTopicsRoutes.post("/:topicId/retry", async (c) => {
  const user = c.get("user");
  const topicId = parseResourceId(c.req.param("topicId"));
  if (!topicId) {
    return c.json({ error: "invalid_request" }, 400);
  }

  const resolved = await resolveDailyInputTopicRetry(c.env.DB, user.id, topicId);
  if (!resolved.ok) {
    if (resolved.reason === "not_found") {
      return c.json({ error: "not_found" }, 404);
    }
    if (resolved.reason === "generation_in_progress") {
      return c.json({ error: "generation_in_progress" }, 409);
    }
    return c.json({ error: "not_retryable" }, 409);
  }

  try {
    await enqueueDailyInputTopicRetry(c.env, {
      topicId,
      userId: user.id,
      jstDate: currentJstDate(),
    });
  } catch (error) {
    console.error("Failed to enqueue daily input retry", error);
    await markDailyInputRetryEnqueueFailed(c.env.DB, topicId);
    return c.json({ error: "enqueue_failed" }, 503);
  }
  return jsonParsed(c, OkResponseSchema, { ok: true });
});

dailyInputTopicsRoutes.patch("/:topicId", async (c) => {
  const user = c.get("user");
  const topicId = parseResourceId(c.req.param("topicId"));
  if (!topicId) {
    return c.json({ error: "invalid_request" }, 400);
  }

  const existing = await getOwnedEnabledDailyInputTopic(c.env.DB, user.id, topicId);
  if (!existing) {
    return c.json({ error: "not_found" }, 404);
  }

  const json = await c.req.json().catch(() => null);
  const parsed = UpdateDailyInputTopicRequestSchema.safeParse(json);
  if (!parsed.success) {
    return c.json(
      { error: "invalid_request", issues: parsed.error.issues },
      400,
    );
  }

  const updated = await updateDailyInputTopic(c.env.DB, topicId, parsed.data);
  if (!updated) {
    return c.json({ error: "not_found" }, 404);
  }

  const topic = await getEnabledDailyInputTopicForUser(
    c.env.DB,
    user.id,
    topicId,
    currentJstDate(),
  );
  if (!topic) {
    return c.json({ error: "not_found" }, 404);
  }
  return jsonParsed(c, DailyInputTopicResponseSchema, { topic });
});

dailyInputTopicsRoutes.delete("/:topicId", async (c) => {
  const user = c.get("user");
  const topicId = parseResourceId(c.req.param("topicId"));
  if (!topicId) {
    return c.json({ error: "invalid_request" }, 400);
  }

  const disabled = await disableDailyInputTopicAndPurgeVisibleInputs(
    c.env.DB,
    user.id,
    topicId,
  );
  if (!disabled) {
    return c.json({ error: "not_found" }, 404);
  }
  return jsonParsed(c, OkResponseSchema, { ok: true });
});