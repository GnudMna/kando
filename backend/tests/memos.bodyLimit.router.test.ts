import express from "express";
import cookieParser from "cookie-parser";
import request from "supertest";
import { SignJWT } from "jose";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { authenticate } from "../src/middleware/authenticate.js";
import { defaultJsonBody } from "../src/middleware/jsonBody.js";
import { errorHandler } from "../src/middleware/errorHandler.js";
import memosRouter from "../src/routes/memos.js";
import tasksRouter from "../src/routes/tasks.js";
import { pool } from "../src/db.js";

vi.hoisted(() => {
  process.env.AUTH_SECRET = "test-auth-secret-for-body-limit-tests";
});

vi.mock("../src/db.js", () => ({
  pool: {
    query: vi.fn(),
    connect: vi.fn(),
  },
}));

const mockedPool = pool as unknown as { query: ReturnType<typeof vi.fn> };

const SESSION_ID = "11111111-1111-4111-8111-111111111111";

/**
 * server.ts と同じ順序(全体の JSON 解析 → 認証 → memos ルーター)の最小アプリを生成する。
 * @returns ボディ上限の挙動を検証するための Express アプリ
 */
function createApp() {
  const app = express();
  app.use(defaultJsonBody);
  app.use(cookieParser());
  app.use("/api", authenticate);
  app.use("/api/memos", memosRouter);
  app.use(errorHandler);
  return app;
}

/**
 * テスト用 JWT を生成する。
 * @returns 署名済み JWT 文字列
 */
async function signToken(): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject("99")
    .setIssuedAt()
    .setExpirationTime("1h")
    .setJti(SESSION_ID)
    .sign(new TextEncoder().encode("test-auth-secret-for-body-limit-tests"));
}

/** 100KB を超え 512KB 以下になる本文。50,000 文字 × 3 バイトで約 150KB。 */
const LARGE_CONTENT = "あ".repeat(50000);

describe("memos API のボディ上限", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each(["/api/memos", "/API/memos"])(
    "未認証で 100KB 超のボディを送ると 413 ではなく 401 になる (%s)",
    async (path) => {
      const res = await request(createApp())
        .post(path)
        .send({ title: "t", content: LARGE_CONTENT });

      expect(res.status).toBe(401);
      expect(mockedPool.query).not.toHaveBeenCalled();
    },
  );

  it("認証済みなら 100KB 超・512KB 以下のメモを保存できる", async () => {
    const token = await signToken();
    const memo = {
      id: 1,
      user_id: 99,
      title: "t",
      content: LARGE_CONTENT,
      revision: 1,
      shared: false,
      shared_permission: "view",
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    };
    mockedPool.query
      .mockResolvedValueOnce({ rows: [{ "?column?": 1 }] })
      .mockResolvedValueOnce({ rows: [memo] })
      .mockResolvedValueOnce({
        rows: [{ ...memo, owner_username: "alice", tasks: [] }],
      });

    const res = await request(createApp())
      .post("/api/memos")
      .set("Authorization", `Bearer ${token}`)
      .send({ title: "t", content: LARGE_CONTENT });

    expect(res.status).toBe(201);
  });

  it("認証済みでも 512KB を超えるボディは 413 になる", async () => {
    const token = await signToken();
    mockedPool.query.mockResolvedValueOnce({ rows: [{ "?column?": 1 }] });

    const res = await request(createApp())
      .post("/api/memos")
      .set("Authorization", `Bearer ${token}`)
      .send({ title: "t", content: "x".repeat(600 * 1024) });

    expect(res.status).toBe(413);
  });

  it("メモ・タスク作成/一括保存以外の API は 100KB 超のボディを 413 にする", async () => {
    const app = express();
    app.use(defaultJsonBody);
    app.post("/api/columns", (_req, res) => {
      res.json({ ok: true });
    });
    app.use(errorHandler);

    const res = await request(app)
      .post("/api/columns")
      .send({ content: "x".repeat(150 * 1024) });

    expect(res.status).toBe(413);
  });

  it("タスクの一括保存は 100KB 超のボディを認証後に受け付け、未認証は 401 になる", async () => {
    const make = () => {
      const app = express();
      app.use(defaultJsonBody);
      app.use(cookieParser());
      app.use("/api", authenticate);
      app.use("/api/tasks", tasksRouter);
      app.use(errorHandler);
      return app;
    };
    const body = {
      content: "t",
      checklists: [],
      subtasks: [],
      comments: Array.from({ length: 40 }, () => ({
        content: "あ".repeat(2000),
      })),
      revision: 1,
    };

    const unauth = await request(make())
      .put("/api/tasks/1/snapshot")
      .send(body);
    expect(unauth.status).toBe(401);

    const token = await signToken();
    mockedPool.query.mockResolvedValueOnce({ rows: [{ "?column?": 1 }] });
    const res = await request(make())
      .put("/api/tasks/1/snapshot")
      .set("Authorization", `Bearer ${token}`)
      .send(body);
    expect(res.status).not.toBe(413);
    expect(res.status).not.toBe(401);
  });
});
