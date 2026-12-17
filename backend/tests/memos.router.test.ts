import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import memosRouter from "../src/routes/memos.js";
import { errorHandler } from "../src/middleware/errorHandler.js";
import { pool } from "../src/db.js";
import {
  issuedStatements,
  setupTransactionClient,
  transactionControls,
} from "./helpers/transactionClient.js";

vi.mock("../src/db.js", () => ({
  pool: {
    query: vi.fn(),
    connect: vi.fn(),
  },
}));

type MockFn = ReturnType<typeof vi.fn>;
type MockedPool = {
  query: MockFn;
  connect: MockFn;
};

const mockedPool = pool as unknown as MockedPool;

const sampleMemo = {
  id: 1,
  user_id: 99,
  title: "メモA",
  content: "内容A",
  revision: 1,
  shared: false,
  shared_permission: "view",
  owner_username: "alice",
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
  tasks: [],
};

/**
 * memos ルーターテスト用の Express アプリを生成する。
 * @returns memos API をマウントした Express アプリ
 */
function createApp() {
  const app = express();
  app.use(express.json());
  app.use((_req, _res, next) => {
    (_req as express.Request & { userId?: number }).userId = 99;
    next();
  });
  app.use("/api/memos", memosRouter);
  app.use(errorHandler);
  return app;
}

/** 権限の条件が付かない、閲覧できるかの確認クエリかを判定する */
function isViewCheck(sql: string): boolean {
  return (
    sql.startsWith("SELECT m.id FROM memos m") &&
    !sql.includes("m.shared_permission")
  );
}

describe("memos router", () => {
  beforeEach(() => {
    // mockResolvedValue / mockImplementation を次のテストへ持ち越さない
    vi.resetAllMocks();
  });

  it("GET /api/memos はユーザーのメモ一覧を本文なしで取得する", async () => {
    const { content: _content, ...summary } = sampleMemo;
    mockedPool.query.mockResolvedValueOnce({ rows: [summary] });

    const res = await request(createApp()).get("/api/memos");

    expect(res.status).toBe(200);
    expect(res.body).toEqual([summary]);
    const [sql, params] = mockedPool.query.mock.calls[0] as [string, unknown[]];
    // 自分のメモと、共有されたメモ(紐付いたタスクの行にアクセスできるもの)を返す
    expect(sql).toContain("m.user_id = $1 OR (m.shared");
    expect(sql).toContain("FROM row_access WHERE user_id = $1");
    expect(sql).not.toContain("m.*");
    expect(sql).not.toMatch(/m\.content/);
    expect(params).toEqual([99]);
  });

  it("GET /api/memos/:id はメモを本文付きで返す", async () => {
    mockedPool.query.mockResolvedValueOnce({ rows: [sampleMemo] });

    const res = await request(createApp()).get("/api/memos/1");

    expect(res.status).toBe(200);
    expect(res.body).toEqual(sampleMemo);
    const [sql, params] = mockedPool.query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain("WHERE m.id = $1 AND (m.user_id = $2 OR (m.shared");
    expect(params).toEqual([1, 99]);
  });

  it("GET /api/memos/:id は不正 ID を 400 で拒否する", async () => {
    const res = await request(createApp()).get("/api/memos/abc");

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "Invalid memo id" });
    expect(mockedPool.query).not.toHaveBeenCalled();
  });

  it("GET /api/memos/:id は存在しないメモを 404 で返す", async () => {
    mockedPool.query.mockResolvedValueOnce({ rows: [] });

    const res = await request(createApp()).get("/api/memos/999");

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "Memo not found" });
  });

  it("POST /api/memos はメモを作成する", async () => {
    mockedPool.query.mockResolvedValueOnce({
      rows: [
        {
          id: 2,
          user_id: 99,
          title: "新規",
          content: "本文",
          revision: 1,
          shared: false,
          shared_permission: "view",
          created_at: "2026-01-02T00:00:00.000Z",
          updated_at: "2026-01-02T00:00:00.000Z",
        },
      ],
    });
    mockedPool.query.mockResolvedValueOnce({
      rows: [
        {
          id: 2,
          user_id: 99,
          title: "新規",
          content: "本文",
          revision: 1,
          shared: false,
          shared_permission: "view",
          owner_username: "alice",
          created_at: "2026-01-02T00:00:00.000Z",
          updated_at: "2026-01-02T00:00:00.000Z",
          tasks: [],
        },
      ],
    });

    const res = await request(createApp())
      .post("/api/memos")
      .send({ title: "新規", content: "本文" });

    expect(res.status).toBe(201);
    expect(res.body.title).toBe("新規");
    expect(res.body.tasks).toEqual([]);
    expect(res.body.owner_username).toBe("alice");
    const [sql, params] = mockedPool.query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain("INSERT INTO memos");
    expect(params).toEqual([99, "新規", "本文"]);
  });

  it("PUT /api/memos/:id はメモを更新する", async () => {
    const updatedMemo = {
      ...sampleMemo,
      title: "更新後",
      content: "更新本文",
      revision: 2,
    };
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.includes("UPDATE memos")) return { rowCount: 1, rows: [] };
      return { rows: [updatedMemo] };
    });

    const res = await request(createApp())
      .put("/api/memos/1")
      .send({ title: "更新後", content: "更新本文", revision: 1 });

    expect(res.status).toBe(200);
    expect(res.body).toEqual(updatedMemo);
    const [updateSql, updateParams] = issuedStatements(client)[0];
    // 共有されたメモはメンバーも更新できる
    expect(updateSql).toContain(
      "WHERE m.id = $3 AND m.revision = $5 AND (m.user_id = $4 OR (m.shared",
    );
    expect(updateSql).toContain("revision = revision + 1");
    expect(updateParams).toEqual(["更新後", "更新本文", 1, 99, 1]);
    // 更新と取得は同一トランザクションで行う
    expect(issuedStatements(client)[1][0]).toContain("WHERE m.id = $1");
    expect(transactionControls(client)).toEqual(["BEGIN", "COMMIT"]);
    expect(mockedPool.query).not.toHaveBeenCalled();
  });

  it("PUT /api/memos/:id は不正 ID を 400 で拒否する", async () => {
    const res = await request(createApp())
      .put("/api/memos/abc")
      .send({ title: "更新後", revision: 1 });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "Invalid memo id" });
    expect(mockedPool.query).not.toHaveBeenCalled();
  });

  it("PUT /api/memos/:id は存在しないメモを 404 で返す", async () => {
    const client = setupTransactionClient(mockedPool.connect, () => ({
      rowCount: 0,
      rows: [],
    }));

    const res = await request(createApp())
      .put("/api/memos/999")
      .send({ title: "更新後", revision: 1 });

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "Memo not found" });
    expect(transactionControls(client)).toEqual(["BEGIN", "ROLLBACK"]);
  });

  it("PUT /api/memos/:id は revision が古いと 409 で拒否する", async () => {
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.includes("UPDATE memos")) return { rowCount: 0, rows: [] };
      if (sql.includes("SELECT m.id FROM memos m")) {
        return { rowCount: 1, rows: [{ id: 1 }] };
      }
    });

    const res = await request(createApp())
      .put("/api/memos/1")
      .send({ title: "更新後", revision: 1 });

    expect(res.status).toBe(409);
    expect(transactionControls(client)).toEqual(["BEGIN", "ROLLBACK"]);
  });

  it("PUT /api/memos/:id は revision がないと 400 で拒否する", async () => {
    const res = await request(createApp())
      .put("/api/memos/1")
      .send({ title: "更新後" });

    expect(res.status).toBe(400);
    expect(mockedPool.query).not.toHaveBeenCalled();
  });

  it("DELETE /api/memos/:id はメモを削除する", async () => {
    mockedPool.query.mockResolvedValueOnce({ rowCount: 1, rows: [] });

    const res = await request(createApp()).delete("/api/memos/1");

    expect(res.status).toBe(204);
    const [sql, params] = mockedPool.query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain(
      "DELETE FROM memos m WHERE m.id = $1 AND (m.user_id = $2",
    );
    expect(sql).toContain("m.shared AND m.shared_permission = 'manage'");
    expect(params).toEqual([1, 99]);
  });

  it("DELETE /api/memos/:id は存在しないメモを 404 で返す", async () => {
    mockedPool.query.mockResolvedValue({ rowCount: 0, rows: [] });

    const res = await request(createApp()).delete("/api/memos/999");

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "Memo not found" });
  });

  it("DELETE /api/memos/:id は共有されたメモで管理権限がなければ 403 を返す", async () => {
    mockedPool.query.mockImplementation(async (sql: string) => {
      if (isViewCheck(sql)) {
        return { rowCount: 1, rows: [{ id: 1 }] };
      }
      return { rowCount: 0, rows: [] };
    });

    const res = await request(createApp()).delete("/api/memos/1");

    expect(res.status).toBe(403);
    expect(res.body).toEqual({
      error: "この操作はメモの作成者と、管理権限を持つユーザーだけが行えます",
    });
  });

  it("PUT /api/memos/:id/shared は共有設定と権限を変える", async () => {
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.includes("UPDATE memos")) return { rowCount: 1, rows: [] };
      return { rowCount: 1, rows: [sampleMemo] };
    });

    const res = await request(createApp())
      .put("/api/memos/1/shared")
      .send({ shared: true, shared_permission: "edit" });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      ...sampleMemo,
      shared: true,
      shared_permission: "edit",
    });
    const statements = issuedStatements(client);
    // 権限の確認はメモの行をロックする
    expect(statements[0][0]).toContain("FOR UPDATE");
    const [sql, params] = statements[2];
    expect(sql).toContain(
      "shared_permission = COALESCE($2, shared_permission)",
    );
    // 共有設定は本文の編集と競合させないため revision を進めない
    expect(sql).not.toContain("revision");
    expect(params).toEqual([true, "edit", 1, 99]);
    expect(transactionControls(client)).toEqual(["BEGIN", "COMMIT"]);
  });

  it("PUT /api/memos/:id/shared は管理権限がなければ 403 を返す", async () => {
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (isViewCheck(sql)) return { rowCount: 1, rows: [{ id: 1 }] };
      return { rowCount: 0, rows: [] };
    });

    const res = await request(createApp())
      .put("/api/memos/1/shared")
      .send({ shared: false });

    expect(res.status).toBe(403);
    expect(transactionControls(client)).toEqual(["BEGIN", "ROLLBACK"]);
  });

  it("PUT /api/memos/:id/shared は未定義の権限を 400 で拒否する", async () => {
    const res = await request(createApp())
      .put("/api/memos/1/shared")
      .send({ shared: true, shared_permission: "owner" });

    expect(res.status).toBe(400);
    expect(mockedPool.connect).not.toHaveBeenCalled();
  });

  it("PUT /api/memos/:id は閲覧のみの権限なら 403 を返す", async () => {
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (isViewCheck(sql)) return { rowCount: 1, rows: [{ id: 1 }] };
      return { rowCount: 0, rows: [] };
    });

    const res = await request(createApp())
      .put("/api/memos/1")
      .send({ title: "更新後", revision: 1 });

    expect(res.status).toBe(403);
    expect(transactionControls(client)).toEqual(["BEGIN", "ROLLBACK"]);
  });

  it("PUT /api/memos/:id/shared は boolean 以外を 400 で拒否する", async () => {
    const res = await request(createApp())
      .put("/api/memos/1/shared")
      .send({ shared: "yes" });

    expect(res.status).toBe(400);
    expect(mockedPool.connect).not.toHaveBeenCalled();
  });

  it("POST /api/memos/:id/tasks はタスクを関連付ける", async () => {
    const linkedMemo = {
      ...sampleMemo,
      tasks: [{ id: 10, content: "タスク" }],
    };
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.startsWith("SELECT m.id FROM memos m")) {
        return { rowCount: 1, rows: [{ id: 1 }] };
      }
      if (sql.includes("FROM tasks t")) {
        return { rowCount: 1, rows: [{ id: 10 }] };
      }
      if (sql.includes("INSERT INTO task_memo_links")) return { rows: [] };
      return { rows: [linkedMemo] };
    });

    const res = await request(createApp())
      .post("/api/memos/1/tasks")
      .send({ task_id: 10 });

    expect(res.status).toBe(200);
    expect(res.body.tasks).toHaveLength(1);
    const statements = issuedStatements(client);
    expect(statements[0][0]).toContain("FROM memos m");
    expect(statements[0][0]).toContain("FOR UPDATE");
    // カラム・ロウの行までロックしない(moveTask とのデッドロック回避)
    expect(statements[1][0]).toContain("FOR UPDATE OF t");
    expect(statements[2][0]).toContain("INSERT INTO task_memo_links");
    expect(transactionControls(client)).toEqual(["BEGIN", "COMMIT"]);
    expect(client.release).toHaveBeenCalledTimes(1);
    expect(mockedPool.query).not.toHaveBeenCalled();
  });

  it("POST /api/memos/:id/tasks は所有権のないメモを 404 で返す", async () => {
    const client = setupTransactionClient(mockedPool.connect, () => ({
      rowCount: 0,
      rows: [],
    }));

    const res = await request(createApp())
      .post("/api/memos/1/tasks")
      .send({ task_id: 10 });

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "Memo not found" });
    expect(transactionControls(client)).toEqual(["BEGIN", "ROLLBACK"]);
  });

  it("POST /api/memos/:id/tasks は所有権のないタスクを 404 で返す", async () => {
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.startsWith("SELECT m.id FROM memos m")) {
        return { rowCount: 1, rows: [{ id: 1 }] };
      }
      return { rowCount: 0, rows: [] };
    });

    const res = await request(createApp())
      .post("/api/memos/1/tasks")
      .send({ task_id: 10 });

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "Task not found" });
    expect(transactionControls(client)).toEqual(["BEGIN", "ROLLBACK"]);
  });

  it("DELETE /api/memos/:id/tasks/:taskId は関連付けを解除する", async () => {
    const ownMemo = { ...sampleMemo, user_id: 99 };
    const client = setupTransactionClient(mockedPool.connect, () => ({
      rowCount: 1,
      rows: [ownMemo],
    }));

    const res = await request(createApp()).delete("/api/memos/1/tasks/10");

    expect(res.status).toBe(200);
    expect(res.body).toEqual(ownMemo);
    expect(issuedStatements(client)[0][0]).toContain("FOR UPDATE");
    expect(issuedStatements(client)[1][0]).toContain(
      "DELETE FROM task_memo_links WHERE task_id = $1 AND memo_id = $2",
    );
    expect(transactionControls(client)).toEqual(["BEGIN", "COMMIT"]);
    expect(client.release).toHaveBeenCalledTimes(1);
    expect(mockedPool.query).not.toHaveBeenCalled();
  });

  it("DELETE /api/memos/:id/tasks/:taskId は所有権のないメモを 404 で返す", async () => {
    const client = setupTransactionClient(mockedPool.connect, () => ({
      rowCount: 0,
      rows: [],
    }));

    const res = await request(createApp()).delete("/api/memos/1/tasks/10");

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "Memo not found" });
    expect(transactionControls(client)).toEqual(["BEGIN", "ROLLBACK"]);
  });

  it.each([
    ["POST", "/api/memos/1/tasks"],
    ["DELETE", "/api/memos/1/tasks/10"],
  ])("%s %s は作成者以外を 403 で拒否する", async (method, url) => {
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      // 作成者の確認は該当なし、閲覧できるかの確認は該当あり
      if (sql.includes("m.user_id = $2 FOR UPDATE")) {
        return { rowCount: 0, rows: [] };
      }
      return { rowCount: 1, rows: [{ id: 1 }] };
    });

    const app = createApp();
    const res =
      method === "POST"
        ? await request(app).post(url).send({ task_id: 10 })
        : await request(app).delete(url);

    expect(res.status).toBe(403);
    expect(transactionControls(client)).toEqual(["BEGIN", "ROLLBACK"]);
  });

  it("DELETE /api/memos/:id/tasks/:taskId は不正 ID を 400 で拒否する", async () => {
    const res = await request(createApp()).delete("/api/memos/1/tasks/abc");

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "Invalid id" });
    expect(mockedPool.query).not.toHaveBeenCalled();
  });
});
