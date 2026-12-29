import { Hono } from "hono";
import {
  DailyTipResponseSchema,
  DailyTipsResponseSchema,
  ListTipsQuerySchema,
} from "@shared/schemas";
import { jsonParsed, parseResourceId } from "../lib/httpSchema";
import {
  getOwnedDailyTip,
  listDailyTipsByStatus,
  markDailyTipRead,
  saveDailyTip,
  unsaveDailyTip,
} from "../lib/tipsDb";
import type { AuthVariables } from "../middleware/requireAuth";

/**
 * Daily tips API
 * - GET  /                 status=unread|read|saved の一覧
 * - POST /:tipId/read      既読
 * - POST /:tipId/save      保存
 * - POST /:tipId/unsave    保存解除
 * requireAuth は index.ts でマウント時に適用する。
 */
export const tipsRoutes = new Hono<{
  Bindings: Env;
  Variables: AuthVariables;
}>();

tipsRoutes.get("/", async (c) => {
  const user = c.get("user");
  const parsedQuery = ListTipsQuerySchema.safeParse({
    status: c.req.query("status"),
  });
  if (!parsedQuery.success) {
    return c.json(
      { error: "invalid_request", issues: parsedQuery.error.issues },
      400,
    );
  }

  const tips = await listDailyTipsByStatus(
    c.env.DB,
    user.id,
    parsedQuery.data.status,
  );
  return jsonParsed(c, DailyTipsResponseSchema, { tips });
});

tipsRoutes.post("/:tipId/read", async (c) => {
  const user = c.get("user");
  const tipId = parseResourceId(c.req.param("tipId"));
  if (!tipId) {
    return c.json({ error: "invalid_request" }, 400);
  }

  const existing = await getOwnedDailyTip(c.env.DB, user.id, tipId);
  if (!existing) {
    return c.json({ error: "not_found" }, 404);
  }
  if (existing.status !== "unread") {
    return c.json({ error: "invalid_status" }, 409);
  }

  const tip = await markDailyTipRead(c.env.DB, tipId);
  if (!tip) {
    return c.json({ error: "invalid_status" }, 409);
  }
  return jsonParsed(c, DailyTipResponseSchema, { tip });
});

tipsRoutes.post("/:tipId/save", async (c) => {
  const user = c.get("user");
  const tipId = parseResourceId(c.req.param("tipId"));
  if (!tipId) {
    return c.json({ error: "invalid_request" }, 400);
  }

  const existing = await getOwnedDailyTip(c.env.DB, user.id, tipId);
  if (!existing) {
    return c.json({ error: "not_found" }, 404);
  }
  if (existing.status === "saved") {
    return c.json({ error: "invalid_status" }, 409);
  }

  const tip = await saveDailyTip(c.env.DB, tipId);
  if (!tip) {
    return c.json({ error: "invalid_status" }, 409);
  }
  return jsonParsed(c, DailyTipResponseSchema, { tip });
});

tipsRoutes.post("/:tipId/unsave", async (c) => {
  const user = c.get("user");
  const tipId = parseResourceId(c.req.param("tipId"));
  if (!tipId) {
    return c.json({ error: "invalid_request" }, 400);
  }

  const existing = await getOwnedDailyTip(c.env.DB, user.id, tipId);
  if (!existing) {
    return c.json({ error: "not_found" }, 404);
  }
  if (existing.status !== "saved") {
    return c.json({ error: "invalid_status" }, 409);
  }

  const tip = await unsaveDailyTip(c.env.DB, tipId);
  if (!tip) {
    return c.json({ error: "invalid_status" }, 409);
  }
  return jsonParsed(c, DailyTipResponseSchema, { tip });
});
