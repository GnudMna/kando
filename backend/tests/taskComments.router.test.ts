import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import taskCommentsRouter from "../src/routes/taskComments.js";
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
type MockedPool = {
  query: MockFn;
  connect: MockFn;
};
const mockedPool = pool as unknown as MockedPool;

/**
 * task-comments ルーターテスト用の Express アプリを生成する。
 * @returns task-comments API をマウントした Express アプリ
 */
function createApp() {
  const app = express();
  app.use(express.json());
  // テスト用: 認証済みユーザー。id=99をシミュレートする
  app.use((_req, _res, next) => {
    (_req as express.Request & { userId?: number }).userId = 99;
    next();
  });
  app.use("/api/task-comments", taskCommentsRouter);
  app.use(errorHandler);
  return app;
}

/** 自分 (id=99) が投稿したコメントに対する権限確認の結果。 */
const OWN_COMMENT = {
  rows: [{ author_id: 99, permission: "edit", is_row_owner: false }],
};

describe("task-comments router", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("POST /api/task-comments は task_id 未指定なら 400 を返す", async () => {
    const res = await request(createApp())
      .post("/api/task-comments")
      .send({ content: "コメント" });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "'task_id' is required" });
    expect(mockedPool.query).not.toHaveBeenCalled();
    expect(mockedPool.connect).not.toHaveBeenCalled();
  });

  it("POST /api/task-comments は有効入力なら作成して親タスクの revision を進める", async () => {
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.includes("FOR UPDATE")) return { rows: [{ id: 10 }] };
      if (sql.includes("MAX(position)")) {
        return { rows: [{ next_position: 1000 }] };
      }
      if (sql.includes("INSERT INTO task_comments")) {
        return {
          rows: [
            {
              id: 1,
              task_id: 10,
              content: "最初のコメント",
              created_at: "2026-04-18T00:00:00.000Z",
              position: 1000,
            },
          ],
        };
      }
    });

    const res = await request(createApp())
      .post("/api/task-comments")
      .send({ task_id: 10, content: "最初のコメント" });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: 1,
      task_id: 10,
      content: "最初のコメント",
      created_at: "2026-04-18T00:00:00.000Z",
      position: 1000,
    });

    const statements = issuedStatements(client);
    expect(statements[0][0]).toContain("FOR UPDATE");
    expect(statements[0][0]).toContain(
      "r.id IN (SELECT row_id FROM row_access WHERE user_id = $2 AND permission IN ('comment', 'edit'))",
    );
    expect(statements[0][1]).toEqual([10, 99]);
    expect(statements[1]).toEqual([
      "SELECT COALESCE(MAX(position), 0) + 1000 AS next_position FROM task_comments WHERE task_id = $1",
      [10],
    ]);
    expect(statements[2][0]).toContain("INSERT INTO task_comments");
    expect(statements[2][1]).toEqual([10, "最初のコメント", 1000, 99]);
    expect(statements[3]).toEqual([BUMP_REVISION_SQL, [10]]);
    expect(transactionControls(client)).toEqual(["BEGIN", "COMMIT"]);
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it("POST /api/task-comments は本文の前後の空白を除いて保存する", async () => {
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.includes("FOR UPDATE")) return { rows: [{ id: 10 }] };
      if (sql.includes("MAX(position)")) {
        return { rows: [{ next_position: 1000 }] };
      }
      if (sql.includes("INSERT INTO task_comments")) {
        return { rows: [{ id: 1, task_id: 10, content: "本文" }] };
      }
    });

    const res = await request(createApp())
      .post("/api/task-comments")
      .send({ task_id: 10, content: "  本文\n" });

    expect(res.status).toBe(200);
    expect(issuedStatements(client)[2][1]).toEqual([10, "本文", 1000, 99]);
  });

  it("PUT /api/task-comments/:id は本文の前後の空白を除いて更新する", async () => {
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.includes("FOR UPDATE OF t")) return { rows: [{ id: 10 }] };
      if (sql.startsWith("SELECT tc.user_id")) return OWN_COMMENT;
      if (sql.includes("UPDATE task_comments SET")) {
        return { rows: [{ id: 3, task_id: 10, content: "本文" }] };
      }
    });

    const res = await request(createApp())
      .put("/api/task-comments/3")
      .send({ content: "  本文  " });

    expect(res.status).toBe(200);
    expect(issuedStatements(client)[2][1]).toEqual(["本文", 3, 99]);
  });

  it("PUT /api/task-comments/:id は更新対象が存在しない場合 404 で revision を進めない", async () => {
    const client = setupTransactionClient(mockedPool.connect, () => undefined);

    const res = await request(createApp())
      .put("/api/task-comments/99")
      .send({ content: "更新" });

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "Comment not found" });
    // ロックと、403 にするかを決める権限の確認
    expect(issuedStatements(client)).toHaveLength(2);
    expect(transactionControls(client)).toEqual(["BEGIN", "ROLLBACK"]);
  });

  it("PUT /api/task-comments/:id は有効入力なら更新して親タスクの revision を進める", async () => {
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.includes("FOR UPDATE OF t")) return { rows: [{ id: 10 }] };
      if (sql.startsWith("SELECT tc.user_id")) return OWN_COMMENT;
      if (sql.includes("UPDATE task_comments SET")) {
        return {
          rows: [
            {
              id: 3,
              task_id: 10,
              content: "更新後コメント",
              created_at: "2026-04-18T00:00:00.000Z",
              position: 1000,
            },
          ],
        };
      }
    });

    const res = await request(createApp())
      .put("/api/task-comments/3")
      .send({ content: "更新後コメント" });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: 3,
      task_id: 10,
      content: "更新後コメント",
      created_at: "2026-04-18T00:00:00.000Z",
      position: 1000,
    });

    const statements = issuedStatements(client);
    expect(statements[0][1]).toEqual([3, 99]);
    expect(statements[2][0]).toContain("UPDATE task_comments SET content = $1");
    expect(statements[2][1]).toEqual(["更新後コメント", 3, 99]);
    expect(statements[3]).toEqual([BUMP_REVISION_SQL, [10]]);
    expect(transactionControls(client)).toEqual(["BEGIN", "COMMIT"]);
  });

  it("PUT /api/task-comments/:id は position のみ更新できる", async () => {
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.includes("FOR UPDATE OF t")) return { rows: [{ id: 10 }] };
      if (sql.startsWith("SELECT tc.user_id")) return OWN_COMMENT;
      if (sql.includes("UPDATE task_comments SET")) {
        return {
          rows: [
            {
              id: 3,
              task_id: 10,
              content: "更新後コメント",
              created_at: "2026-04-18T00:00:00.000Z",
              position: 2500,
            },
          ],
        };
      }
    });

    const res = await request(createApp())
      .put("/api/task-comments/3")
      .send({ position: 2500 });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: 3,
      task_id: 10,
      content: "更新後コメント",
      created_at: "2026-04-18T00:00:00.000Z",
      position: 2500,
    });

    const statements = issuedStatements(client);
    expect(statements[2][0]).toContain(
      "UPDATE task_comments SET position = $1",
    );
    expect(statements[2][1]).toEqual([2500, 3, 99]);
    expect(statements[3]).toEqual([BUMP_REVISION_SQL, [10]]);
  });

  it("PUT /api/task-comments/:id は更新対象が空なら 400 を返す", async () => {
    const res = await request(createApp()).put("/api/task-comments/3").send({});

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "No fields to update" });
    expect(mockedPool.query).not.toHaveBeenCalled();
  });

  it("DELETE /api/task-comments/:id は削除して親タスクの revision を進める", async () => {
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.includes("FOR UPDATE OF t")) return { rows: [{ id: 10 }] };
      if (sql.startsWith("SELECT tc.user_id")) return OWN_COMMENT;
      if (sql.includes("DELETE FROM task_comments")) return { rowCount: 1 };
    });

    const res = await request(createApp()).delete("/api/task-comments/3");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true });
    const statements = issuedStatements(client);
    expect(statements[0][0]).toContain("permission IN ('comment', 'edit')");
    expect(statements[0][1]).toEqual([3, 99]);
    expect(statements[2][0]).toContain(
      "DELETE FROM task_comments WHERE id = $1",
    );
    expect(statements[2][0]).toContain(
      "r.id IN (SELECT row_id FROM row_access WHERE user_id = $2)",
    );
    expect(statements[2][1]).toEqual([3, 99]);
    expect(statements[3]).toEqual([BUMP_REVISION_SQL, [10]]);
    expect(transactionControls(client)).toEqual(["BEGIN", "COMMIT"]);
  });

  it("DELETE /api/task-comments/:id は対象が存在しない場合 404 で revision を進めない", async () => {
    const client = setupTransactionClient(mockedPool.connect, () => undefined);

    const res = await request(createApp()).delete("/api/task-comments/999");

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "Comment not found" });
    const statements = issuedStatements(client);
    // ロックと、403 にするかを決める権限の確認
    expect(statements).toHaveLength(2);
    expect(statements[0][1]).toEqual([999, 99]);
    expect(transactionControls(client)).toEqual(["BEGIN", "ROLLBACK"]);
  });

  it("POST /api/task-comments は閲覧のみの権限なら 403 を返す", async () => {
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.startsWith("SELECT ra.permission")) {
        return { rows: [{ permission: "view" }] };
      }
    });

    const res = await request(createApp())
      .post("/api/task-comments")
      .send({ task_id: 10, content: "c" });

    expect(res.status).toBe(403);
    expect(transactionControls(client)).toEqual(["BEGIN", "ROLLBACK"]);
  });

  /**
   * 他人 (id=1) が投稿したコメントを返すトランザクションのモックを用意する。
   * @param access - 自分の権限と、行の所有者かどうか
   */
  const mockOthersComment = (access: {
    permission: "comment" | "edit";
    is_row_owner: boolean;
  }) =>
    setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.includes("FOR UPDATE OF t")) return { rows: [{ id: 10 }] };
      if (sql.startsWith("SELECT tc.user_id")) {
        return { rows: [{ author_id: 1, ...access }] };
      }
      if (sql.includes("DELETE FROM task_comments")) return { rowCount: 1 };
    });

  it.each(["comment", "edit"] as const)(
    "DELETE /api/task-comments/:id は %s 権限でも他人のコメントなら 403 を返す",
    async (permission) => {
      const client = mockOthersComment({ permission, is_row_owner: false });

      const res = await request(createApp()).delete("/api/task-comments/3");

      expect(res.status).toBe(403);
      expect(transactionControls(client)).toEqual(["BEGIN", "ROLLBACK"]);
    },
  );

  it("DELETE /api/task-comments/:id は行の所有者なら他人のコメントを削除できる", async () => {
    mockOthersComment({ permission: "edit", is_row_owner: true });

    const res = await request(createApp()).delete("/api/task-comments/3");

    expect(res.status).toBe(200);
  });

  it("PUT /api/task-comments/:id は行の所有者でも他人の本文は 403 を返す", async () => {
    mockOthersComment({ permission: "edit", is_row_owner: true });

    const res = await request(createApp())
      .put("/api/task-comments/3")
      .send({ content: "書き換え" });

    expect(res.status).toBe(403);
  });

  it.each([
    ["put", "/api/task-comments/abc"],
    ["delete", "/api/task-comments/abc"],
  ] as const)("%s %s は不正な ID を 400 で拒否する", async (method, url) => {
    const res = await request(createApp())[method](url).send({ content: "x" });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "Invalid ID" });
    expect(mockedPool.connect).not.toHaveBeenCalled();
  });

  it.each(["content", "position"])(
    "PUT /api/task-comments/:id は %s に null を指定すると 400 にする",
    async (field) => {
      const res = await request(createApp())
        .put("/api/task-comments/1")
        .send({ [field]: null });

      expect(res.status).toBe(400);
      expect(res.body.error).toContain(field);
      expect(mockedPool.connect).not.toHaveBeenCalled();
    },
  );
});
