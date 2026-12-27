import { Hono } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import {
  ChangePasswordRequestSchema,
  LoginRequestSchema,
  OkResponseSchema,
  UpdateAuthPreferencesRequestSchema,
  UpdateProfileRequestSchema,
  UserResponseSchema,
} from "@shared/schemas";
import { jsonParsed } from "../lib/httpSchema";
import {
  getUserByEmail,
  getUserById,
  toUser,
  bumpUserSessionVersion,
  updateUserPassword,
  updateUserProfile,
  updateUserTimeInputMode,
} from "../lib/db";
import {
  DUMMY_LOGIN_HASH_HEX,
  DUMMY_LOGIN_SALT_HEX,
  generateSaltHex,
  hashPassword,
  needsPasswordRehash,
  PBKDF2_ITERATIONS,
  verifyPassword,
} from "../lib/auth";
import {
  createSession,
  destroySession,
  SESSION_TTL_SECONDS,
} from "../lib/session";
import {
  requireAuth,
  SESSION_COOKIE_NAME,
  type AuthVariables,
} from "../middleware/requireAuth";

/**
 * 認証API（login / logout / me / プロフィール更新 / パスワード変更）
 * 認証・セッションフローの詳細は
 * `docs/features/auth.md` を参照。
 */
export const authRoutes = new Hono<{
  Bindings: Env;
  Variables: AuthVariables;
}>();

authRoutes.post("/login", async (c) => {
  const json = await c.req.json().catch(() => null);
  const parsed = LoginRequestSchema.safeParse(json);
  if (!parsed.success) {
    return c.json({ error: "invalid_request", issues: parsed.error.issues }, 400);
  }
  const { email, password } = parsed.data;

  const userRow = await getUserByEmail(c.env.DB, email);
  if (!userRow) {
    await verifyPassword(password, DUMMY_LOGIN_SALT_HEX, DUMMY_LOGIN_HASH_HEX);
    return c.json({ error: "invalid_credentials" }, 401);
  }

  const storedIterations =
    userRow.password_iterations ?? PBKDF2_ITERATIONS;
  const isValid = await verifyPassword(
    password,
    userRow.password_salt,
    userRow.password_hash,
    storedIterations,
  );
  if (!isValid) {
    return c.json({ error: "invalid_credentials" }, 401);
  }

  if (needsPasswordRehash(storedIterations)) {
    const salt = generateSaltHex();
    const hash = await hashPassword(password, salt);
    await updateUserPassword(
      c.env.DB,
      userRow.id,
      hash,
      salt,
      PBKDF2_ITERATIONS,
    );
  }

  const { token } = await createSession(
    c.env.SESSIONS,
    userRow.id,
    userRow.session_version ?? 0,
  );

  setSessionCookie(c, token);

  return jsonParsed(c, UserResponseSchema, { user: toUser(userRow) });
});

authRoutes.post("/logout", requireAuth, async (c) => {
  const token = getCookie(c, SESSION_COOKIE_NAME);
  if (token) {
    await destroySession(c.env.SESSIONS, token);
  }
  const isHttps = new URL(c.req.url).protocol === "https:";
  deleteCookie(c, SESSION_COOKIE_NAME, {
    path: "/",
    secure: isHttps,
    sameSite: "Lax",
  });
  return jsonParsed(c, OkResponseSchema, { ok: true });
});

authRoutes.get("/me", requireAuth, async (c) => {
  const authUser = c.get("user");
  // requireAuth 通過時点のスナップショットではなく、最新のプロフィールを返す
  const userRow = await getUserById(c.env.DB, authUser.id);
  if (!userRow) {
    return c.json({ error: "unauthorized" }, 401);
  }
  return jsonParsed(c, UserResponseSchema, { user: toUser(userRow) });
});

authRoutes.patch("/me", requireAuth, async (c) => {
  const json = await c.req.json().catch(() => null);
  const parsed = UpdateProfileRequestSchema.safeParse(json);
  if (!parsed.success) {
    return c.json({ error: "invalid_request", issues: parsed.error.issues }, 400);
  }

  const authUser = c.get("user");
  const updated = await updateUserProfile(c.env.DB, authUser.id, {
    displayName: parsed.data.displayName,
    bio: parsed.data.bio,
    avatarKey: parsed.data.avatarKey,
  });
  if (!updated) {
    return c.json({ error: "unauthorized" }, 401);
  }

  return jsonParsed(c, UserResponseSchema, { user: toUser(updated) });
});

authRoutes.patch("/preferences", requireAuth, async (c) => {
  const json = await c.req.json().catch(() => null);
  const parsed = UpdateAuthPreferencesRequestSchema.safeParse(json);
  if (!parsed.success) {
    return c.json({ error: "invalid_request", issues: parsed.error.issues }, 400);
  }

  const authUser = c.get("user");
  const updated = await updateUserTimeInputMode(
    c.env.DB,
    authUser.id,
    parsed.data.timeInputMode,
  );
  if (!updated) {
    return c.json({ error: "unauthorized" }, 401);
  }

  return jsonParsed(c, UserResponseSchema, { user: toUser(updated) });
});

authRoutes.post("/password", requireAuth, async (c) => {
  const json = await c.req.json().catch(() => null);
  const parsed = ChangePasswordRequestSchema.safeParse(json);
  if (!parsed.success) {
    return c.json({ error: "invalid_request", issues: parsed.error.issues }, 400);
  }

  const authUser = c.get("user");
  const userRow = await getUserById(c.env.DB, authUser.id);
  if (!userRow) {
    return c.json({ error: "unauthorized" }, 401);
  }

  const { currentPassword, newPassword } = parsed.data;
  const isValid = await verifyPassword(
    currentPassword,
    userRow.password_salt,
    userRow.password_hash,
    userRow.password_iterations ?? PBKDF2_ITERATIONS,
  );
  if (!isValid) {
    return c.json({ error: "invalid_credentials" }, 401);
  }

  const salt = generateSaltHex();
  const hash = await hashPassword(newPassword, salt);
  await updateUserPassword(
    c.env.DB,
    authUser.id,
    hash,
    salt,
    PBKDF2_ITERATIONS,
  );
  const sessionVersion = await bumpUserSessionVersion(c.env.DB, authUser.id);
  if (sessionVersion === null) {
    return c.json({ error: "unauthorized" }, 401);
  }

  const currentToken = getCookie(c, SESSION_COOKIE_NAME);
  if (currentToken) {
    await destroySession(c.env.SESSIONS, currentToken);
  }

  // 他端末のセッションは session_version 不一致で失効する。操作中の端末だけ新しい Cookie を発行する。
  const { token } = await createSession(
    c.env.SESSIONS,
    authUser.id,
    sessionVersion,
  );
  setSessionCookie(c, token);

  return jsonParsed(c, OkResponseSchema, { ok: true });
});

function setSessionCookie(
  c: Parameters<typeof setCookie>[0],
  token: string,
): void {
  // `pnpm dev`（Vite dev server）はHTTPで配信されるため、`Secure`属性付きCookieだと
  // ブラウザに保存されずログインE2E確認ができない。本番(Cloudflare)は常にHTTPSで配信される
  // ため、リクエストURLのプロトコルに応じて`secure`を切り替えても本番動作に影響はない。
  const isHttps = new URL(c.req.url).protocol === "https:";
  setCookie(c, SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: isHttps,
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}
