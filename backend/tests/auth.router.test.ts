import express from "express";
import cookieParser from "cookie-parser";
import request from "supertest";
import { hash, parseOptions, verify } from "@node-rs/bcrypt";
import { SignJWT } from "jose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { errorHandler } from "../src/middleware/errorHandler.js";
import { authenticate } from "../src/middleware/authenticate.js";
import { pool } from "../src/db.js";
import { MAX_SESSIONS_PER_USER } from "../src/authToken.js";
import { closeAllSubscribers, subscribeChanges } from "../src/changeEvents.js";

vi.hoisted(() => {
  process.env.AUTH_SECRET = "test-auth-secret-for-integration-tests";
});

const { default: authRouter } = await import("../src/routes/auth.js");

vi.mock("@node-rs/bcrypt", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@node-rs/bcrypt")>();
  return { ...actual, verify: vi.fn(actual.verify) };
});

vi.mock("../src/db.js", () => ({
  pool: {
    query: vi.fn(),
    connect: vi.fn(),
  },
}));

type MockFn = ReturnType<typeof vi.fn>;
type MockedClient = {
  query: MockFn;
  release: MockFn;
};
type MockedPool = {
  query: MockFn;
  connect: MockFn;
};

const mockedPool = pool as unknown as MockedPool;

/**
 * 認証ルーターテスト用の Express アプリを生成する。
 * @returns auth API をマウントした Express アプリ
 */
function createApp() {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use("/api/auth", authRouter);
  app.use(errorHandler);
  return app;
}

/**
 * セッション作成のトランザクション用に、全クエリが空結果を返すクライアントを `pool.connect` へ設定する。
 * @returns モックしたクライアント
 */
function mockSessionClient(): MockedClient {
  const client: MockedClient = {
    query: vi.fn().mockResolvedValue({ rows: [] }),
    release: vi.fn(),
  };
  mockedPool.connect.mockResolvedValue(client);
  return client;
}

/** テスト用のセッション ID。 */
const TEST_SESSION_ID = "11111111-1111-4111-8111-111111111111";

/**
 * テスト用 JWT Cookie 文字列を生成する。
 * @param userId - JWT subject となるユーザー ID
 * @param sessionId - JWT の jti となるセッション ID
 * @returns `token=...` 形式の Cookie ヘッダー値
 */
async function createAuthCookie(
  userId: number,
  sessionId = TEST_SESSION_ID,
): Promise<string> {
  const secretKey = new TextEncoder().encode(
    "test-auth-secret-for-integration-tests",
  );
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(String(userId))
    .setJti(sessionId)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(secretKey);
  return `token=${token}`;
}

describe("auth router", () => {
  const originalAuthSecret = process.env.AUTH_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.AUTH_SECRET = "test-auth-secret-for-integration-tests";
  });

  afterEach(() => {
    process.env.AUTH_SECRET = originalAuthSecret;
  });

  it("GET /api/auth/status は登録ユーザー有無を返す", async () => {
    mockedPool.query.mockResolvedValueOnce({ rows: [{ count: "2" }] });

    const res = await request(createApp()).get("/api/auth/status");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ hasUsers: true });
    expect(mockedPool.query).toHaveBeenCalledWith("SELECT COUNT(*) FROM users");
  });

  it("GET /api/auth/status はユーザー未登録時に hasUsers=false を返す", async () => {
    mockedPool.query.mockResolvedValueOnce({ rows: [{ count: "0" }] });

    const res = await request(createApp()).get("/api/auth/status");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ hasUsers: false });
  });

  it("POST /api/auth/register はユーザーを作成して Cookie をセットする", async () => {
    const client: MockedClient = {
      query: vi.fn(),
      release: vi.fn(),
    };
    mockedPool.connect.mockResolvedValue(client);
    client.query.mockImplementation(async (sql: unknown) => {
      const statement = String(sql);
      if (
        statement === "BEGIN" ||
        statement === "COMMIT" ||
        statement.includes("LOCK TABLE users")
      ) {
        return { rows: [] };
      }
      if (statement.includes("SELECT COUNT(*) FROM users")) {
        return { rows: [{ count: "0" }] };
      }
      if (statement.includes("INSERT INTO users")) {
        return { rows: [{ id: 7 }] };
      }
      if (statement.includes("UPDATE rows SET user_id")) {
        return { rowCount: 0, rows: [] };
      }
      if (
        statement.includes("user_sessions") ||
        statement.includes("FOR UPDATE")
      ) {
        return { rows: [] };
      }
      throw new Error(`Unexpected SQL: ${statement}`);
    });

    const res = await request(createApp())
      .post("/api/auth/register")
      .send({ username: "newuser", password: "validpassword12" });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ ok: true });
    expect(res.headers["set-cookie"]?.[0]).toMatch(/^token=/);
    // 初回のユーザーは管理者になる
    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining("is_admin) VALUES ($1, $2, true)"),
      ["newuser", expect.any(String)],
    );
    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO user_sessions"),
      [expect.any(String), 7, expect.any(Number)],
    );
    expect(client.release).toHaveBeenCalled();
  });

  it("POST /api/auth/register は短いパスワードを 400 で拒否する", async () => {
    const res = await request(createApp())
      .post("/api/auth/register")
      .send({ username: "newuser", password: "short" });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("パスワードは12文字以上で入力してください");
    expect(mockedPool.connect).not.toHaveBeenCalled();
  });

  it("POST /api/auth/register は重複ユーザー名を 409 で拒否する", async () => {
    const client: MockedClient = {
      query: vi.fn(),
      release: vi.fn(),
    };
    mockedPool.connect.mockResolvedValue(client);
    client.query.mockImplementation(async (sql: unknown) => {
      const statement = String(sql);
      if (statement === "BEGIN" || statement.includes("LOCK TABLE users")) {
        return { rows: [] };
      }
      if (statement.includes("SELECT COUNT(*) FROM users")) {
        return { rows: [{ count: "0" }] };
      }
      if (statement.includes("INSERT INTO users")) {
        const err = Object.assign(new Error("duplicate"), { code: "23505" });
        throw err;
      }
      if (statement === "ROLLBACK") return { rows: [] };
      throw new Error(`Unexpected SQL: ${statement}`);
    });

    const res = await request(createApp())
      .post("/api/auth/register")
      .send({ username: "existing", password: "validpassword12" });

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("このユーザー名は既に使用されています");
    expect(client.release).toHaveBeenCalled();
  });

  it("POST /api/auth/register は登録済みなら 403 で孤立行を渡さない", async () => {
    const client: MockedClient = {
      query: vi.fn(),
      release: vi.fn(),
    };
    mockedPool.connect.mockResolvedValue(client);
    client.query.mockImplementation(async (sql: unknown) => {
      const statement = String(sql);
      if (statement === "BEGIN" || statement.includes("LOCK TABLE users")) {
        return { rows: [] };
      }
      if (statement.includes("SELECT COUNT(*) FROM users")) {
        return { rows: [{ count: "1" }] };
      }
      if (statement === "ROLLBACK") return { rows: [] };
      throw new Error(`Unexpected SQL: ${statement}`);
    });

    const res = await request(createApp())
      .post("/api/auth/register")
      .send({ username: "second", password: "validpassword12" });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("ユーザー登録は初回セットアップ時のみ可能です");
    const statements = client.query.mock.calls.map((call) => String(call[0]));
    expect(statements.some((sql) => sql.includes("UPDATE rows"))).toBe(false);
    expect(statements.some((sql) => sql.includes("INSERT INTO users"))).toBe(
      false,
    );
    expect(client.release).toHaveBeenCalled();
  });

  it("POST /api/auth/login は正しい認証情報で Cookie を返す", async () => {
    const passwordHash = await hash("validpassword12", { cost: 12 });
    mockedPool.query.mockResolvedValueOnce({
      rows: [{ id: 3, password_hash: passwordHash }],
    });
    const client = mockSessionClient();

    const res = await request(createApp())
      .post("/api/auth/login")
      .send({ username: "alice", password: "validpassword12" });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(res.headers["set-cookie"]?.[0]).toMatch(/^token=/);
    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO user_sessions"),
      [expect.any(String), 3, expect.any(Number)],
    );
  });

  it("POST /api/auth/login はセッション作成を 1 トランザクションで行う", async () => {
    const passwordHash = await hash("validpassword12", { cost: 12 });
    mockedPool.query.mockResolvedValueOnce({
      rows: [{ id: 3, password_hash: passwordHash }],
    });
    const client = mockSessionClient();

    await request(createApp())
      .post("/api/auth/login")
      .send({ username: "alice", password: "validpassword12" });

    const statements = client.query.mock.calls.map(([sql]) => String(sql));
    const order = [
      "BEGIN",
      "FOR UPDATE",
      "INSERT INTO user_sessions",
      "NOT IN (",
      "COMMIT",
    ].map((part) => statements.findIndex((sql) => sql.includes(part)));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(client.release).toHaveBeenCalled();
  });

  it("POST /api/auth/login はセッション作成に失敗したら ROLLBACK して 500 を返す", async () => {
    const passwordHash = await hash("validpassword12", { cost: 12 });
    mockedPool.query.mockResolvedValueOnce({
      rows: [{ id: 3, password_hash: passwordHash }],
    });
    const client = mockSessionClient();
    client.query.mockImplementation(async (sql: unknown) => {
      if (String(sql).includes("INSERT INTO user_sessions")) {
        throw new Error("db down");
      }
      return { rows: [] };
    });

    const res = await request(createApp())
      .post("/api/auth/login")
      .send({ username: "alice", password: "validpassword12" });

    expect(res.status).toBe(500);
    expect(res.headers["set-cookie"]).toBeUndefined();
    expect(client.query).toHaveBeenCalledWith("ROLLBACK");
    expect(client.query).not.toHaveBeenCalledWith("COMMIT");
  });

  it("POST /api/auth/login はユーザー名の前後の空白を除いて照合する", async () => {
    const passwordHash = await hash("validpassword12", { cost: 12 });
    mockedPool.query.mockResolvedValueOnce({
      rows: [{ id: 3, password_hash: passwordHash }],
    });
    mockSessionClient();

    const res = await request(createApp())
      .post("/api/auth/login")
      .send({ username: "  alice ", password: "validpassword12" });

    expect(res.status).toBe(200);
    expect(mockedPool.query).toHaveBeenCalledWith(
      expect.stringContaining("FROM users WHERE lower(username) = lower($1)"),
      ["alice"],
    );
  });

  it("POST /api/auth/register はユーザー名の前後の空白を除いて保存する", async () => {
    const client: MockedClient = { query: vi.fn(), release: vi.fn() };
    mockedPool.connect.mockResolvedValue(client);
    client.query.mockImplementation(async (sql: unknown) => {
      const statement = String(sql);
      if (statement.includes("SELECT COUNT(*) FROM users")) {
        return { rows: [{ count: "0" }] };
      }
      if (statement.includes("INSERT INTO users")) {
        return { rows: [{ id: 7 }] };
      }
      return { rows: [] };
    });

    const res = await request(createApp())
      .post("/api/auth/register")
      .send({ username: "newuser ", password: "validpassword12" });

    expect(res.status).toBe(201);
    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO users"),
      ["newuser", expect.any(String)],
    );
  });

  it("POST /api/auth/login は呼び出しごとに別のセッションを作る", async () => {
    const passwordHash = await hash("validpassword12", { cost: 12 });
    mockedPool.query.mockResolvedValue({
      rows: [{ id: 3, password_hash: passwordHash }],
    });
    const client = mockSessionClient();

    await request(createApp())
      .post("/api/auth/login")
      .send({ username: "alice", password: "validpassword12" });
    await request(createApp())
      .post("/api/auth/login")
      .send({ username: "alice", password: "validpassword12" });

    const sessionIds = client.query.mock.calls
      .filter(([sql]) => String(sql).includes("INSERT INTO user_sessions"))
      .map(([, params]) => (params as unknown[])[0]);
    expect(sessionIds).toHaveLength(2);
    expect(sessionIds[0]).not.toBe(sessionIds[1]);
  });

  it("POST /api/auth/login は 1 ユーザーのセッション数を上限に保つ", async () => {
    const passwordHash = await hash("validpassword12", { cost: 12 });
    mockedPool.query.mockResolvedValue({
      rows: [{ id: 3, password_hash: passwordHash }],
    });
    const client = mockSessionClient();

    await request(createApp())
      .post("/api/auth/login")
      .send({ username: "alice", password: "validpassword12" });

    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining("NOT IN ("),
      [3, MAX_SESSIONS_PER_USER],
    );
  });

  it("POST /api/auth/login は誤ったパスワードを 401 で拒否する", async () => {
    const passwordHash = await hash("validpassword12", { cost: 12 });
    mockedPool.query.mockResolvedValueOnce({
      rows: [{ id: 3, password_hash: passwordHash }],
    });

    const res = await request(createApp())
      .post("/api/auth/login")
      .send({ username: "alice", password: "wrongpassword1" });

    expect(res.status).toBe(401);
    expect(res.body.error).toBe("ユーザー名またはパスワードが正しくありません");
  });

  it("POST /api/auth/login は存在しないユーザーを 401 で拒否する", async () => {
    mockedPool.query.mockResolvedValueOnce({ rows: [] });

    const res = await request(createApp())
      .post("/api/auth/login")
      .send({ username: "ghost", password: "validpassword12" });

    expect(res.status).toBe(401);
    expect(res.body.error).toBe("ユーザー名またはパスワードが正しくありません");
  });

  it("POST /api/auth/login は存在しないユーザーでも実際の cost の bcrypt 比較を行う", async () => {
    mockedPool.query.mockResolvedValueOnce({ rows: [] });
    vi.mocked(verify).mockClear();

    await request(createApp())
      .post("/api/auth/login")
      .send({ username: "ghost", password: "validpassword12" });

    expect(verify).toHaveBeenCalledTimes(1);
    const dummyHash = vi.mocked(verify).mock.calls[0][1] as string;
    expect(parseOptions(dummyHash).cost).toBe(12);
  });

  it("POST /api/auth/logout は Cookie をクリアする", async () => {
    const res = await request(createApp()).post("/api/auth/logout");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(res.headers["set-cookie"]?.[0]).toMatch(/token=;/);
  });

  it("POST /api/auth/logout は提示されたトークンのセッションだけを削除する", async () => {
    mockedPool.query.mockResolvedValueOnce({ rows: [] });
    const current = {
      userId: 5,
      sessionId: TEST_SESSION_ID,
      send: vi.fn(),
      close: vi.fn(),
    };
    subscribeChanges(current);
    const otherDevice = {
      userId: 5,
      sessionId: "22222222-2222-4222-8222-222222222222",
      send: vi.fn(),
      close: vi.fn(),
    };
    subscribeChanges(otherDevice);
    const cookie = await createAuthCookie(5);

    const res = await request(createApp())
      .post("/api/auth/logout")
      .set("Cookie", cookie);

    expect(res.status).toBe(200);
    expect(current.close).toHaveBeenCalledTimes(1);
    expect(otherDevice.close).not.toHaveBeenCalled();
    expect(mockedPool.query).toHaveBeenCalledWith(
      expect.stringContaining("DELETE FROM user_sessions WHERE id = $1"),
      [TEST_SESSION_ID, 5],
    );
  });

  it("GET /api/auth/verify は有効な Cookie で 200 を返す", async () => {
    const verifyApp = express();
    verifyApp.use(cookieParser());
    verifyApp.get("/api/auth/verify", authenticate, (_req, res) => {
      res.json({ ok: true });
    });
    verifyApp.use(errorHandler);

    mockedPool.query.mockResolvedValueOnce({ rows: [{ "?column?": 1 }] });
    const cookie = await createAuthCookie(5);
    const res = await request(verifyApp)
      .get("/api/auth/verify")
      .set("Cookie", cookie);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });

  it("GET /api/auth/me はログイン中のユーザーを返す", async () => {
    mockedPool.query
      .mockResolvedValueOnce({ rows: [{ "?column?": 1 }] })
      .mockResolvedValueOnce({
        rows: [{ id: 5, username: "alice", is_admin: true }],
      });
    const cookie = await createAuthCookie(5);

    const res = await request(createApp())
      .get("/api/auth/me")
      .set("Cookie", cookie);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: 5, username: "alice", is_admin: true });
    expect(mockedPool.query.mock.calls[1][1]).toEqual([5]);
  });

  it("GET /api/auth/me は未ログインなら 401 を返す", async () => {
    const res = await request(createApp()).get("/api/auth/me");

    expect(res.status).toBe(401);
  });

  it("PUT /api/auth/password は現在のパスワードを確かめて変更し、ほかの端末だけを失効させる", async () => {
    const currentHash = await hash("old-password", { cost: 4 });
    mockedPool.query
      .mockResolvedValueOnce({ rows: [{ "?column?": 1 }] })
      .mockResolvedValueOnce({ rows: [{ password_hash: currentHash }] });
    const client: MockedClient = { query: vi.fn(), release: vi.fn() };
    client.query.mockResolvedValue({ rows: [], rowCount: 1 });
    mockedPool.connect.mockResolvedValue(client);
    const current = {
      userId: 5,
      sessionId: TEST_SESSION_ID,
      send: vi.fn(),
      close: vi.fn(),
    };
    subscribeChanges(current);
    const otherDevice = {
      userId: 5,
      sessionId: "22222222-2222-4222-8222-222222222222",
      send: vi.fn(),
      close: vi.fn(),
    };
    subscribeChanges(otherDevice);
    const cookie = await createAuthCookie(5);

    const res = await request(createApp())
      .put("/api/auth/password")
      .set("Cookie", cookie)
      .send({ current_password: "old-password", new_password: "new-password" });

    expect(res.status).toBe(200);
    expect(current.close).not.toHaveBeenCalled();
    expect(otherDevice.close).toHaveBeenCalledTimes(1);
    const statements = client.query.mock.calls.map(
      ([sql, params]) => [String(sql), params] as const,
    );
    const update = statements.find(([sql]) =>
      sql.includes("UPDATE users SET password_hash"),
    );
    expect(update?.[1]).toEqual([expect.any(String), 5]);
    expect(await verify("new-password", (update?.[1] as string[])[0])).toBe(
      true,
    );
    const revoke = statements.find(([sql]) =>
      sql.includes("DELETE FROM user_sessions"),
    );
    expect(revoke?.[0]).toContain("id <> $2");
    expect(revoke?.[1]).toEqual([5, TEST_SESSION_ID]);
  });

  it("PUT /api/auth/password は現在のパスワードが違えば 400 で変更しない", async () => {
    const currentHash = await hash("old-password", { cost: 4 });
    mockedPool.query
      .mockResolvedValueOnce({ rows: [{ "?column?": 1 }] })
      .mockResolvedValueOnce({ rows: [{ password_hash: currentHash }] });
    const cookie = await createAuthCookie(5);

    const res = await request(createApp())
      .put("/api/auth/password")
      .set("Cookie", cookie)
      .send({ current_password: "wrong", new_password: "new-password" });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "現在のパスワードが正しくありません" });
    expect(mockedPool.connect).not.toHaveBeenCalled();
  });

  it("PUT /api/auth/password は短い新しいパスワードを 400 で拒否する", async () => {
    mockedPool.query.mockResolvedValueOnce({ rows: [{ "?column?": 1 }] });
    const cookie = await createAuthCookie(5);

    const res = await request(createApp())
      .put("/api/auth/password")
      .set("Cookie", cookie)
      .send({ current_password: "old-password", new_password: "short" });

    expect(res.status).toBe(400);
    expect(mockedPool.query).toHaveBeenCalledTimes(1);
  });
});
