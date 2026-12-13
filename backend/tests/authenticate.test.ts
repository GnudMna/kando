import express from "express";
import cookieParser from "cookie-parser";
import request from "supertest";
import { SignJWT } from "jose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authenticate } from "../src/middleware/authenticate.js";
import { pool } from "../src/db.js";
import { SESSION_MAX_LIFETIME_MS, TOKEN_EXPIRY_MS } from "../src/authToken.js";

vi.hoisted(() => {
  process.env.AUTH_SECRET = "test-auth-secret-for-middleware-tests";
});

vi.mock("../src/db.js", () => ({
  pool: {
    query: vi.fn(),
  },
}));

const mockedPool = pool as unknown as { query: ReturnType<typeof vi.fn> };

/** テスト用のセッション ID。 */
const SESSION_ID = "11111111-1111-4111-8111-111111111111";

/**
 * 認証ミドルウェア検証用の最小 Express アプリを生成する。
 * @returns `/protected` に authenticate を適用したアプリ
 */
function createApp() {
  const app = express();
  app.use(cookieParser());
  app.get("/protected", authenticate, (req, res) => {
    res.json({ userId: req.userId });
  });
  return app;
}

/**
 * テスト用 JWT を生成する。
 * @param userId - subject となるユーザー ID
 * @param sessionId - jti となるセッション ID。`null` なら jti を付けない
 * @returns 署名済み JWT 文字列
 */
async function signToken(
  userId: number,
  sessionId: string | null = SESSION_ID,
): Promise<string> {
  const secretKey = new TextEncoder().encode(
    "test-auth-secret-for-middleware-tests",
  );
  const jwt = new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(String(userId))
    .setIssuedAt()
    .setExpirationTime("1h");
  if (sessionId !== null) jwt.setJti(sessionId);
  return jwt.sign(secretKey);
}

describe("authenticate middleware", () => {
  const originalAuthSecret = process.env.AUTH_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.AUTH_SECRET = "test-auth-secret-for-middleware-tests";
    mockedPool.query.mockResolvedValue({
      rows: [{ expires_at: new Date(Date.now() + TOKEN_EXPIRY_MS) }],
    });
  });

  afterEach(() => {
    process.env.AUTH_SECRET = originalAuthSecret;
  });

  it("AUTH_SECRET 未設定時は 503 を返す", async () => {
    delete process.env.AUTH_SECRET;
    vi.resetModules();
    const { authenticate: freshAuthenticate } =
      await import("../src/middleware/authenticate.js");

    const app = express();
    app.get("/protected", freshAuthenticate, (_req, res) => {
      res.json({ ok: true });
    });

    const res = await request(app).get("/protected");
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ error: "Authentication not configured" });
  });

  it("トークン未指定時は 401 を返す", async () => {
    const res = await request(createApp()).get("/protected");
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "Unauthorized" });
  });

  it("無効な Bearer トークンは 401 を返す", async () => {
    const res = await request(createApp())
      .get("/protected")
      .set("Authorization", "Bearer invalid-token");

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "Unauthorized" });
  });

  it("有効な Bearer トークンで userId を設定する", async () => {
    const token = await signToken(42);
    const res = await request(createApp())
      .get("/protected")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ userId: 42 });
  });

  it("有効な Cookie トークンで userId を設定する", async () => {
    const token = await signToken(17);
    const res = await request(createApp())
      .get("/protected")
      .set("Cookie", `token=${token}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ userId: 17 });
  });

  it("Cookie を Bearer より優先する", async () => {
    const cookieToken = await signToken(11);
    const bearerToken = await signToken(22);
    const res = await request(createApp())
      .get("/protected")
      .set("Cookie", `token=${cookieToken}`)
      .set("Authorization", `Bearer ${bearerToken}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ userId: 11 });
  });

  it("不正な subject のトークンは 401 を返す", async () => {
    const secretKey = new TextEncoder().encode(
      "test-auth-secret-for-middleware-tests",
    );
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("not-a-number")
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(secretKey);

    const res = await request(createApp())
      .get("/protected")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "Unauthorized" });
  });

  it("Cookie の残り期限が十分あれば延長しない", async () => {
    const token = await signToken(17);
    const res = await request(createApp())
      .get("/protected")
      .set("Cookie", `token=${token}`);

    expect(res.status).toBe(200);
    expect(res.headers["set-cookie"]).toBeUndefined();
    expect(mockedPool.query).toHaveBeenCalledTimes(1);
  });

  it("Cookie の残り期限が短いときはセッションを延長して Cookie を再発行する", async () => {
    mockedPool.query
      .mockResolvedValueOnce({
        rows: [{ expires_at: new Date(Date.now() + 60 * 60 * 1000) }],
      })
      .mockResolvedValueOnce({ rowCount: 1, rows: [] });
    const token = await signToken(17);
    const res = await request(createApp())
      .get("/protected")
      .set("Cookie", `token=${token}`);

    expect(res.status).toBe(200);
    expect(res.headers["set-cookie"]?.[0]).toMatch(/^token=[^;]+; Max-Age=/);
    expect(res.headers["set-cookie"]?.[0]).not.toContain(token);
    expect(mockedPool.query).toHaveBeenLastCalledWith(
      expect.stringContaining("UPDATE user_sessions"),
      [SESSION_ID, 17, TOKEN_EXPIRY_MS, SESSION_MAX_LIFETIME_MS],
    );
  });

  it("絶対期限に達していて延長できないときは Cookie を再発行しない", async () => {
    mockedPool.query
      .mockResolvedValueOnce({
        rows: [{ expires_at: new Date(Date.now() + 60 * 60 * 1000) }],
      })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] });
    const token = await signToken(17);
    const res = await request(createApp())
      .get("/protected")
      .set("Cookie", `token=${token}`);

    expect(res.status).toBe(200);
    expect(res.headers["set-cookie"]).toBeUndefined();
  });

  it("Bearer トークンは残り期限が短くても延長しない", async () => {
    mockedPool.query.mockResolvedValueOnce({
      rows: [{ expires_at: new Date(Date.now() + 60 * 60 * 1000) }],
    });
    const token = await signToken(17);
    const res = await request(createApp())
      .get("/protected")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.headers["set-cookie"]).toBeUndefined();
    expect(mockedPool.query).toHaveBeenCalledTimes(1);
  });

  it("セッションが失効済み(行がない)の場合は 401 を返す", async () => {
    mockedPool.query.mockResolvedValueOnce({ rows: [] });
    const token = await signToken(42);
    const res = await request(createApp())
      .get("/protected")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "Unauthorized" });
    expect(mockedPool.query).toHaveBeenCalledWith(
      expect.stringContaining("FROM user_sessions"),
      [SESSION_ID, 42],
    );
  });

  it("jti のない(セッション導入前の)トークンは DB を見ずに 401 を返す", async () => {
    const token = await signToken(42, null);
    const res = await request(createApp())
      .get("/protected")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(401);
    expect(mockedPool.query).not.toHaveBeenCalled();
  });

  it("jti が UUID 形式でないトークンは DB を見ずに 401 を返す", async () => {
    const token = await signToken(42, "not-a-uuid");
    const res = await request(createApp())
      .get("/protected")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(401);
    expect(mockedPool.query).not.toHaveBeenCalled();
  });
});
