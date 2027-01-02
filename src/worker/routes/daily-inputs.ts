import { Hono } from "hono";
import {
  DailyInputResponseSchema,
  DailyInputsResponseSchema,
  ListDailyInputsQuerySchema,
} from "@shared/schemas";
import { jsonParsed, parseResourceId } from "../lib/httpSchema";
import {
  canMarkDailyInputRead,
  canSaveDailyInput,
  canUnsaveDailyInput,
} from "@shared/daily-input-lifecycle";
import {
  getOwnedDailyInput,
  listDailyInputsByStatus,
  markDailyInputRead,
  saveDailyInput,
  unsaveDailyInput,
} from "../lib/dailyInputDb";
import type { AuthVariables } from "../middleware/requireAuth";

/**
 * デイリーインプットの生成物 API
 */
export const dailyInputsRoutes = new Hono<{
  Bindings: Env;
  Variables: AuthVariables;
}>();

dailyInputsRoutes.get("/", async (c) => {
  const user = c.get("user");
  const parsedQuery = ListDailyInputsQuerySchema.safeParse({
    status: c.req.query("status"),
    topicId: c.req.query("topicId"),
  });
  if (!parsedQuery.success) {
    return c.json(
      { error: "invalid_request", issues: parsedQuery.error.issues },
      400,
    );
  }

  const inputs = await listDailyInputsByStatus(
    c.env.DB,
    user.id,
    parsedQuery.data.status,
    parsedQuery.data.topicId,
  );
  return jsonParsed(c, DailyInputsResponseSchema, { inputs });
});

dailyInputsRoutes.post("/:inputId/read", async (c) => {
  const user = c.get("user");
  const inputId = parseResourceId(c.req.param("inputId"));
  if (!inputId) {
    return c.json({ error: "invalid_request" }, 400);
  }

  const existing = await getOwnedDailyInput(c.env.DB, user.id, inputId);
  if (!existing) {
    return c.json({ error: "not_found" }, 404);
  }
  if (!canMarkDailyInputRead(existing.status as "unread" | "read" | "archived" | "saved")) {
    return c.json({ error: "invalid_status" }, 409);
  }

  const input = await markDailyInputRead(c.env.DB, inputId);
  if (!input) {
    return c.json({ error: "invalid_status" }, 409);
  }
  return jsonParsed(c, DailyInputResponseSchema, { input });
});

dailyInputsRoutes.post("/:inputId/save", async (c) => {
  const user = c.get("user");
  const inputId = parseResourceId(c.req.param("inputId"));
  if (!inputId) {
    return c.json({ error: "invalid_request" }, 400);
  }

  const existing = await getOwnedDailyInput(c.env.DB, user.id, inputId);
  if (!existing) {
    return c.json({ error: "not_found" }, 404);
  }
  if (!canSaveDailyInput(existing.status as "unread" | "read" | "archived" | "saved")) {
    return c.json({ error: "invalid_status" }, 409);
  }

  const input = await saveDailyInput(c.env.DB, inputId);
  if (!input) {
    return c.json({ error: "invalid_status" }, 409);
  }
  return jsonParsed(c, DailyInputResponseSchema, { input });
});

dailyInputsRoutes.post("/:inputId/unsave", async (c) => {
  const user = c.get("user");
  const inputId = parseResourceId(c.req.param("inputId"));
  if (!inputId) {
    return c.json({ error: "invalid_request" }, 400);
  }

  const existing = await getOwnedDailyInput(c.env.DB, user.id, inputId);
  if (!existing) {
    return c.json({ error: "not_found" }, 404);
  }
  if (!canUnsaveDailyInput(existing.status as "unread" | "read" | "archived" | "saved")) {
    return c.json({ error: "invalid_status" }, 409);
  }

  const input = await unsaveDailyInput(c.env.DB, inputId);
  if (!input) {
    return c.json({ error: "invalid_status" }, 409);
  }
  return jsonParsed(c, DailyInputResponseSchema, { input });
});