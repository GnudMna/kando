import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import rowsRouter from "../src/routes/rows.js";
import columnsRouter from "../src/routes/columns.js";
import tasksRouter from "../src/routes/tasks.js";
import subtasksRouter from "../src/routes/subtasks.js";
import checklistItemsRouter from "../src/routes/checklistItems.js";
import taskCommentsRouter from "../src/routes/taskComments.js";
import { errorHandler } from "../src/middleware/errorHandler.js";
import { pool } from "../src/db.js";
import { setupTransactionClient } from "./helpers/transactionClient.js";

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
 * DELETE 系 API のルーターテスト用 Express アプリを生成する。
 * @returns 主要ルーターをマウントした Express アプリ
 */
function createApp() {
  const app = express();
  app.use(express.json());
  // テスト用: 認証済みユーザー。id=99をシミュレートする
  app.use((_req, _res, next) => {
    (_req as express.Request & { userId?: number }).userId = 99;
    next();
  });
  app.use("/api/rows", rowsRouter);
  app.use("/api/columns", columnsRouter);
  app.use("/api/tasks", tasksRouter);
  app.use("/api/subtasks", subtasksRouter);
  app.use("/api/checklist-items", checklistItemsRouter);
  app.use("/api/task-comments", taskCommentsRouter);
  app.use(errorHandler);
  return app;
}

type DeleteCase = {
  path: string;
  notFoundMessage: string;
  /** 親タスクの revision を進めるため、トランザクション内で削除する API */
  transactional?: boolean;
};

const cases: DeleteCase[] = [
  {
    path: "/api/rows/1",
    notFoundMessage: "Row not found",
  },
  {
    path: "/api/columns/1",
    notFoundMessage: "Column not found",
  },
  {
    path: "/api/tasks/1",
    notFoundMessage: "Task not found",
  },
  {
    path: "/api/subtasks/1",
    transactional: true,
    notFoundMessage: "Subtask not found",
  },
  {
    path: "/api/checklist-items/1",
    transactional: true,
    notFoundMessage: "Checklist item not found",
  },
  {
    path: "/api/task-comments/1",
    transactional: true,
    notFoundMessage: "Comment not found",
  },
];

describe("DELETE API response consistency", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  /**
   * 削除 API が参照するモックを用意する。
   * トランザクション API は親タスクのロック結果と削除件数を、それ以外は削除件数だけを返す。
   * @param testCase - 検証対象の DELETE API
   * @param found - 削除対象が存在するか
   */
  function mockDelete(testCase: DeleteCase, found: boolean) {
    if (testCase.transactional) {
      setupTransactionClient(mockedPool.connect, (sql) => {
        if (sql.includes("FOR UPDATE OF t")) {
          return { rows: found ? [{ id: 1 }] : [] };
        }
        if (found && sql.startsWith("SELECT tc.user_id")) {
          return {
            rows: [{ author_id: 99, permission: "edit", is_row_owner: false }],
          };
        }
        return { rowCount: found ? 1 : 0, rows: [] };
      });
      return;
    }
    if (testCase.path.startsWith("/api/rows/")) {
      // 行の削除は、通知先にするメンバーを先に取得してから削除する
      if (!found) {
        mockedPool.query.mockResolvedValueOnce({ rowCount: 0, rows: [] });
        return;
      }
      mockedPool.query
        .mockResolvedValueOnce({ rows: [{ is_owner: true }] })
        .mockResolvedValueOnce({ rows: [{ id: 99, username: "alice" }] })
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rowCount: 1, rows: [] });
      return;
    }
    mockedPool.query.mockResolvedValueOnce({
      rowCount: found ? 1 : 0,
      rows: [],
    });
    // 削除できなかったときは、403 にするかを決める権限の確認が続く
    if (!found) mockedPool.query.mockResolvedValueOnce({ rows: [] });
  }

  for (const testCase of cases) {
    it(`${testCase.path} は削除対象がある場合 success を返す`, async () => {
      mockDelete(testCase, true);

      const res = await request(createApp()).delete(testCase.path);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ success: true });
    });

    it(`${testCase.path} は削除対象がない場合 404 を返す`, async () => {
      mockDelete(testCase, false);

      const res = await request(createApp()).delete(testCase.path);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: testCase.notFoundMessage });
    });
  }
});
