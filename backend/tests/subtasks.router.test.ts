import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import subtasksRouter from "../src/routes/subtasks.js";
import { errorHandler } from "../src/middleware/errorHandler.js";
import { pool } from "../src/db.js";
import {
  BUMP_REVISION_SQL,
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
type MockedPool = { query: MockFn; connect: MockFn };

const mockedPool = pool as unknown as MockedPool;

/**
 * subtasks ルーターテスト用の Express アプリを生成する。
 * @returns subtasks API をマウントした Express アプリ
 */
function createApp() {
  const app = express();
  app.use(express.json());
  app.use((_req, _res, next) => {
    (_req as express.Request & { userId?: number }).userId = 99;
    next();
  });
  app.use("/api/subtasks", subtasksRouter);
  app.use(errorHandler);
  return app;
}

describe("subtasks router", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("POST /api/subtasks は task_id 未指定なら 400 を返す", async () => {
    const res = await request(createApp())
      .post("/api/subtasks")
      .send({ content: "サブタスク" });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "'task_id' is required" });
    expect(mockedPool.query).not.toHaveBeenCalled();
  });

  it("POST /api/subtasks は有効入力なら作成して親タスクの revision を進める", async () => {
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.includes("FOR UPDATE")) return { rows: [{ id: 1 }] };
      if (sql.includes("INSERT INTO subtasks")) {
        return { rows: [{ id: 10, task_id: 1, content: "サブタスク" }] };
      }
    });

    const res = await request(createApp())
      .post("/api/subtasks")
      .send({ task_id: 1, content: "サブタスク" });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: 10,
      task_id: 1,
      content: "サブタスク",
      checklists: [],
    });
    const statements = issuedStatements(client);
    expect(statements[0][0]).toContain("FOR UPDATE");
    expect(statements[0][1]).toEqual([1, 99]);
    expect(statements[1][0]).toContain("INSERT INTO subtasks");
    expect(statements[2]).toEqual([BUMP_REVISION_SQL, [1]]);
    expect(transactionControls(client)).toEqual(["BEGIN", "COMMIT"]);
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it("POST /api/subtasks は本文の前後の空白を除いて保存する", async () => {
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.includes("FOR UPDATE")) return { rows: [{ id: 1 }] };
      if (sql.includes("INSERT INTO subtasks")) {
        return { rows: [{ id: 10, task_id: 1, content: "サブタスク" }] };
      }
    });

    const res = await request(createApp())
      .post("/api/subtasks")
      .send({ task_id: 1, content: "  サブタスク  " });

    expect(res.status).toBe(200);
    const insert = issuedStatements(client).find(([sql]) =>
      sql.includes("INSERT INTO subtasks"),
    );
    expect(insert?.[1]).toContain("サブタスク");
  });

  it("PUT /api/subtasks/:id は本文の前後の空白を除いて更新する", async () => {
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.includes("UPDATE subtasks SET content = $1")) {
        return { rows: [{ id: 10, task_id: 1, content: "更新後" }] };
      }
      if (sql.includes("FOR UPDATE")) return { rows: [{ id: 1 }] };
    });

    const res = await request(createApp())
      .put("/api/subtasks/10")
      .send({ content: "  更新後  " });

    expect(res.status).toBe(200);
    const update = issuedStatements(client).find(([sql]) =>
      sql.includes("UPDATE subtasks SET content = $1"),
    );
    expect(update?.[1][0]).toBe("更新後");
  });

  it("POST /api/subtasks は親タスクが無い場合 404 で revision を進めない", async () => {
    const client = setupTransactionClient(mockedPool.connect, () => undefined);

    const res = await request(createApp())
      .post("/api/subtasks")
      .send({ task_id: 999, content: "サブタスク" });

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "Task not found" });
    // ロックと、403 にするかを決める権限の確認
    expect(issuedStatements(client)).toHaveLength(2);
    expect(transactionControls(client)).toEqual(["BEGIN", "ROLLBACK"]);
  });

  it("PUT /api/subtasks/:id は不正 ID なら 400 を返す", async () => {
    const res = await request(createApp())
      .put("/api/subtasks/abc")
      .send({ content: "更新" });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "Invalid ID" });
    expect(mockedPool.query).not.toHaveBeenCalled();
  });

  it("PUT /api/subtasks/:id は有効入力なら更新して親タスクの revision を進める", async () => {
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.includes("FOR UPDATE OF t")) return { rows: [{ id: 1 }] };
      if (sql.includes("UPDATE subtasks SET content = $1")) {
        return { rows: [{ id: 10, task_id: 1, content: "更新後" }] };
      }
    });

    const res = await request(createApp())
      .put("/api/subtasks/10")
      .send({ content: "更新後" });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: 10, task_id: 1, content: "更新後" });
    const statements = issuedStatements(client);
    expect(statements[0][1]).toEqual([10, 99]);
    expect(statements[1][0]).toContain("UPDATE subtasks SET content = $1");
    expect(statements[1][1]).toEqual(["更新後", 10, 99]);
    expect(statements[2]).toEqual([BUMP_REVISION_SQL, [1]]);
    expect(transactionControls(client)).toEqual(["BEGIN", "COMMIT"]);
  });

  it("PUT /api/subtasks/:id は対象が無い場合 404 で revision を進めない", async () => {
    const client = setupTransactionClient(mockedPool.connect, () => undefined);

    const res = await request(createApp())
      .put("/api/subtasks/10")
      .send({ content: "更新後" });

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "Subtask not found" });
    // ロックと、403 にするかを決める権限の確認
    expect(issuedStatements(client)).toHaveLength(2);
    expect(transactionControls(client)).toEqual(["BEGIN", "ROLLBACK"]);
  });

  it("DELETE /api/subtasks/:id は不正 ID なら 400 を返す", async () => {
    const res = await request(createApp()).delete("/api/subtasks/0");

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "Invalid ID" });
    expect(mockedPool.query).not.toHaveBeenCalled();
  });

  it("DELETE /api/subtasks/:id は削除成功時に親タスクの revision を進める", async () => {
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.includes("FOR UPDATE OF t")) return { rows: [{ id: 1 }] };
      if (sql.includes("DELETE FROM subtasks")) return { rowCount: 1 };
    });

    const res = await request(createApp()).delete("/api/subtasks/10");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true });
    const statements = issuedStatements(client);
    expect(statements[1][0]).toContain("DELETE FROM subtasks WHERE id = $1");
    expect(statements[2]).toEqual([BUMP_REVISION_SQL, [1]]);
    expect(transactionControls(client)).toEqual(["BEGIN", "COMMIT"]);
  });

  it("DELETE /api/subtasks/:id は対象が無い場合 404 で revision を進めない", async () => {
    const client = setupTransactionClient(mockedPool.connect, () => undefined);

    const res = await request(createApp()).delete("/api/subtasks/10");

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "Subtask not found" });
    // ロックと、403 にするかを決める権限の確認
    expect(issuedStatements(client)).toHaveLength(2);
    expect(transactionControls(client)).toEqual(["BEGIN", "ROLLBACK"]);
  });

  it("POST /api/subtasks は期限を保存する", async () => {
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.includes("FOR UPDATE")) return { rows: [{ id: 1 }] };
      if (sql.includes("INSERT INTO subtasks")) {
        return {
          rows: [
            { id: 10, task_id: 1, content: "サブ", due_date: "2026-12-31" },
          ],
        };
      }
    });

    const res = await request(createApp())
      .post("/api/subtasks")
      .send({ task_id: 1, content: "サブ", due_date: "2026-12-31" });

    expect(res.status).toBe(200);
    expect(res.body.due_date).toBe("2026-12-31");
    const statements = issuedStatements(client);
    expect(statements[1][0]).toContain("due_date::text AS due_date");
    expect(statements[1][1]).toEqual([1, "サブ", null, "2026-12-31", false]);
  });

  it("POST /api/subtasks は期限省略時に null で保存する", async () => {
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.includes("FOR UPDATE")) return { rows: [{ id: 1 }] };
      if (sql.includes("INSERT INTO subtasks")) {
        return {
          rows: [{ id: 10, task_id: 1, content: "サブ", due_date: null }],
        };
      }
    });

    await request(createApp())
      .post("/api/subtasks")
      .send({ task_id: 1, content: "サブ" });

    expect(issuedStatements(client)[1][1]).toEqual([
      1,
      "サブ",
      null,
      null,
      false,
    ]);
  });

  it("PUT /api/subtasks/:id は期限だけを更新できる", async () => {
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.includes("FOR UPDATE OF t")) return { rows: [{ id: 1 }] };
      if (sql.includes("UPDATE subtasks SET due_date = $1")) {
        return {
          rows: [
            { id: 10, task_id: 1, content: "サブ", due_date: "2026-01-15" },
          ],
        };
      }
    });

    const res = await request(createApp())
      .put("/api/subtasks/10")
      .send({ due_date: "2026-01-15" });

    expect(res.status).toBe(200);
    expect(res.body.due_date).toBe("2026-01-15");
    const statements = issuedStatements(client);
    expect(statements[1][0]).toContain("UPDATE subtasks SET due_date = $1");
    expect(statements[1][0]).toContain("WHERE id = $2");
    expect(statements[1][1]).toEqual(["2026-01-15", 10, 99]);
    expect(statements[2]).toEqual([BUMP_REVISION_SQL, [1]]);
  });

  it("PUT /api/subtasks/:id は due_date: null で期限を解除し、本文と同時に更新できる", async () => {
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.includes("FOR UPDATE OF t")) return { rows: [{ id: 1 }] };
      if (sql.includes("UPDATE subtasks")) {
        return {
          rows: [{ id: 10, task_id: 1, content: "更新後", due_date: null }],
        };
      }
    });

    const res = await request(createApp())
      .put("/api/subtasks/10")
      .send({ content: "更新後", due_date: null });

    expect(res.status).toBe(200);
    const statements = issuedStatements(client);
    expect(statements[1][0]).toContain(
      "UPDATE subtasks SET content = $1, due_date = $2",
    );
    expect(statements[1][1]).toEqual(["更新後", null, 10, 99]);
  });

  it("PUT /api/subtasks/:id は不正な期限なら 400 を返す", async () => {
    const res = await request(createApp())
      .put("/api/subtasks/10")
      .send({ due_date: "2026-02-30" });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: "'due_date' must be in YYYY-MM-DD format",
    });
    expect(mockedPool.connect).not.toHaveBeenCalled();
  });

  it("PUT /api/subtasks/:id は更新項目が無ければ 400 を返す", async () => {
    const res = await request(createApp()).put("/api/subtasks/10").send({});

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error:
        "At least one of 'content', 'start_date', 'due_date', 'completed', or 'position' is required",
    });
    expect(mockedPool.connect).not.toHaveBeenCalled();
  });

  it("POST /api/subtasks は親タスク配下の末尾へ position を採番する", async () => {
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.includes("FOR UPDATE")) return { rows: [{ id: 1 }] };
      if (sql.includes("INSERT INTO subtasks")) {
        return {
          rows: [{ id: 10, task_id: 1, content: "サブ", position: 3000 }],
        };
      }
    });

    const res = await request(createApp())
      .post("/api/subtasks")
      .send({ task_id: 1, content: "サブ" });

    expect(res.status).toBe(200);
    const insert = issuedStatements(client).find(([sql]) =>
      sql.includes("INSERT INTO subtasks"),
    );
    expect(insert?.[0]).toContain("COALESCE(MAX(position), 0) + 1000");
    expect(insert?.[1]).toEqual([1, "サブ", null, null, false]);
  });

  it("PUT /api/subtasks/:id は position だけを更新できる", async () => {
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.includes("FOR UPDATE OF t")) return { rows: [{ id: 1 }] };
      if (sql.includes("UPDATE subtasks SET position = $1")) {
        return {
          rows: [{ id: 10, task_id: 1, content: "サブ", position: 500 }],
        };
      }
    });

    const res = await request(createApp())
      .put("/api/subtasks/10")
      .send({ position: 500 });

    expect(res.status).toBe(200);
    expect(res.body.position).toBe(500);
    expect(issuedStatements(client)[1][1]).toEqual([500, 10, 99]);
  });

  it("PUT /api/subtasks/:id は完了状態だけを更新できる", async () => {
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.includes("FOR UPDATE OF t")) return { rows: [{ id: 1 }] };
      if (sql.includes("UPDATE subtasks SET completed = $1")) {
        return {
          rows: [
            {
              id: 10,
              task_id: 1,
              content: "サブ",
              due_date: null,
              completed: true,
            },
          ],
        };
      }
    });

    const res = await request(createApp())
      .put("/api/subtasks/10")
      .send({ completed: true });

    expect(res.status).toBe(200);
    expect(res.body.completed).toBe(true);
    const statements = issuedStatements(client);
    expect(statements[1][0]).toContain(
      "RETURNING id, task_id, content, start_date::text AS start_date, due_date::text AS due_date, completed",
    );
    expect(statements[1][1]).toEqual([true, 10, 99]);
    expect(statements[2]).toEqual([BUMP_REVISION_SQL, [1]]);
  });

  it("POST /api/subtasks は完了状態を指定して作成できる", async () => {
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.includes("FOR UPDATE")) return { rows: [{ id: 1 }] };
      if (sql.includes("INSERT INTO subtasks")) {
        return {
          rows: [
            {
              id: 10,
              task_id: 1,
              content: "サブ",
              due_date: null,
              completed: true,
            },
          ],
        };
      }
    });

    await request(createApp())
      .post("/api/subtasks")
      .send({ task_id: 1, content: "サブ", completed: true });

    expect(issuedStatements(client)[1][1]).toEqual([
      1,
      "サブ",
      null,
      null,
      true,
    ]);
  });

  it("POST /api/subtasks は開始日を保存する", async () => {
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.includes("FOR UPDATE")) return { rows: [{ id: 1 }] };
      if (sql.includes("INSERT INTO subtasks")) {
        return {
          rows: [
            {
              id: 10,
              task_id: 1,
              content: "サブ",
              start_date: "2026-12-01",
              due_date: "2026-12-31",
              completed: false,
            },
          ],
        };
      }
    });

    const res = await request(createApp()).post("/api/subtasks").send({
      task_id: 1,
      content: "サブ",
      start_date: "2026-12-01",
      due_date: "2026-12-31",
    });

    expect(res.status).toBe(200);
    expect(res.body.start_date).toBe("2026-12-01");
    expect(issuedStatements(client)[1][1]).toEqual([
      1,
      "サブ",
      "2026-12-01",
      "2026-12-31",
      false,
    ]);
  });

  it("POST /api/subtasks は開始日が期限日より後なら 400 を返す", async () => {
    const res = await request(createApp()).post("/api/subtasks").send({
      task_id: 1,
      content: "サブ",
      start_date: "2026-12-31",
      due_date: "2026-12-01",
    });

    expect(res.status).toBe(400);
    expect(mockedPool.connect).not.toHaveBeenCalled();
  });

  it("PUT /api/subtasks/:id は開始日だけを更新できる", async () => {
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.includes("FOR UPDATE OF t")) return { rows: [{ id: 1 }] };
      if (sql.includes("UPDATE subtasks SET start_date = $1")) {
        return {
          rows: [
            {
              id: 10,
              task_id: 1,
              content: "サブ",
              start_date: "2026-12-01",
              due_date: null,
              completed: false,
            },
          ],
        };
      }
    });

    const res = await request(createApp())
      .put("/api/subtasks/10")
      .send({ start_date: "2026-12-01" });

    expect(res.status).toBe(200);
    const statements = issuedStatements(client);
    expect(statements[1][0]).toContain("SET start_date = $1");
    expect(statements[1][1]).toEqual(["2026-12-01", 10, 99]);
  });
});
