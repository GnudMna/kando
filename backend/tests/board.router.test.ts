import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import boardRouter from "../src/routes/board.js";
import { errorHandler } from "../src/middleware/errorHandler.js";
import { pool } from "../src/db.js";
import { MAX_SEARCH_RESULTS } from "../src/repositories/boardRepository.js";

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
 * board ルーターテスト用の Express アプリを生成する。
 * @returns board API をマウントした Express アプリ
 */
function createApp() {
  const app = express();
  app.use(express.json());
  // テスト用: 認証済みユーザー。id=99をシミュレートする
  app.use((_req, _res, next) => {
    (_req as express.Request & { userId?: number }).userId = 99;
    next();
  });
  app.use("/api/board", boardRouter);
  app.use(errorHandler);
  return app;
}

describe("board router", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("GET /api/board は不正な limit を 400 で拒否する", async () => {
    const res = await request(createApp()).get("/api/board?limit=101");

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: "'limit' must be an integer between 1 and 100",
    });
    expect(mockedPool.query).not.toHaveBeenCalled();
  });

  it("GET /api/board は不正な row_id を 400 で拒否する", async () => {
    const res = await request(createApp()).get("/api/board?row_id=abc");

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "'row_id' must be an integer" });
    expect(mockedPool.query).not.toHaveBeenCalled();
  });

  it("GET /api/board は対象行配下のみを取得して階層を返す", async () => {
    const expectedRow = {
      id: 2,
      title: "行2",
      position: 2000,
      columns: [
        {
          id: 10,
          title: "Todo",
          position: 1000,
          row_id: 2,
          tasks: [
            {
              id: 100,
              column_id: 10,
              content: "Task",
              due_date: null,
              position: 1000,
              completed: false,
              subtasks: [],
              checklists: [],
              comments: [],
            },
          ],
        },
      ],
    };

    mockedPool.query
      .mockResolvedValueOnce({
        rows: [{ id: 2, title: "行2", position: 2000 }],
      })
      .mockResolvedValueOnce({ rows: [expectedRow] });

    const res = await request(createApp()).get(
      "/api/board?row_id=2&limit=1&offset=0",
    );

    expect(res.status).toBe(200);
    expect(res.body).toEqual([expectedRow]);

    expect(mockedPool.query).toHaveBeenCalledTimes(2);

    const [rowsSql, rowsParams] = mockedPool.query.mock.calls[0] as [
      string,
      unknown[],
    ];
    expect(rowsSql).toContain("SELECT r.* FROM rows r");
    // 所有する行と共有された行を返す
    expect(rowsSql).toContain(
      "WHERE id IN (SELECT row_id FROM row_access WHERE user_id = $1)",
    );
    expect(rowsSql).toContain("AND id = $2");
    expect(rowsSql).toContain("LIMIT $3");
    expect(rowsSql).toContain("OFFSET $4");
    expect(rowsParams).toEqual([99, 2, 1, 0]);

    const [cteSql, cteParams] = mockedPool.query.mock.calls[1] as [
      string,
      unknown[],
    ];
    expect(cteSql).toContain("WITH");
    expect(cteSql).toContain("agg_cols");
    expect(cteSql).toContain("ANY($1::int[])");
    expect(cteParams).toEqual([[2], 99]);
  });

  it("GET /api/board?row_ids は指定した行だけをユーザーで絞って取得する", async () => {
    mockedPool.query
      .mockResolvedValueOnce({
        rows: [
          { id: 3, title: "行3", position: 3000 },
          { id: 5, title: "行5", position: 5000 },
        ],
      })
      .mockResolvedValueOnce({ rows: [] });

    const res = await request(createApp()).get("/api/board?row_ids=5,3,5");

    expect(res.status).toBe(200);
    const [rowsSql, rowsParams] = mockedPool.query.mock.calls[0] as [
      string,
      unknown[],
    ];
    // 所有する行と共有された行を返す
    expect(rowsSql).toContain(
      "WHERE id IN (SELECT row_id FROM row_access WHERE user_id = $1)",
    );
    expect(rowsSql).toContain("AND id = ANY($2::int[])");
    expect(rowsParams).toEqual([99, [5, 3]]);
    const [, cteParams] = mockedPool.query.mock.calls[1] as [string, unknown[]];
    expect(cteParams).toEqual([[3, 5], 99]);
  });

  it("GET /api/board は不正な row_ids を 400 で拒否する", async () => {
    const res = await request(createApp()).get("/api/board?row_ids=1,x");

    expect(res.status).toBe(400);
    expect(mockedPool.query).not.toHaveBeenCalled();
  });

  it("GET /api/board/rows はユーザーの行の目次を件数付きで返す", async () => {
    const summaries = [
      { id: 1, title: "行1", position: 1000, column_count: 3, task_count: 4 },
      { id: 2, title: "行2", position: 2000, column_count: 0, task_count: 0 },
    ];
    mockedPool.query.mockResolvedValueOnce({ rows: summaries });

    const res = await request(createApp()).get("/api/board/rows");

    expect(res.status).toBe(200);
    expect(res.body).toEqual(summaries);
    const [sql, params] = mockedPool.query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain(
      "WHERE r.id IN (SELECT row_id FROM row_access WHERE user_id = $1)",
    );
    // 所有者名と共有メンバー数を返す
    expect(sql).toContain("AS owner_username");
    expect(sql).toContain("AS member_count");
    expect(sql).toContain("ORDER BY position ASC, r.id ASC");
    expect(params).toEqual([99]);
  });

  it("GET /api/board?q は一致タスクの取得件数に上限を設ける", async () => {
    mockedPool.query.mockResolvedValueOnce({ rows: [] });

    const res = await request(createApp()).get("/api/board?q=a");

    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);

    const [sql, params] = mockedPool.query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain("ORDER BY t.id DESC");
    expect(sql).toContain("LIMIT $3");
    expect(params).toEqual([99, "%a%", MAX_SEARCH_RESULTS + 1]);
    expect(res.headers["x-search-truncated"]).toBeUndefined();
  });

  /**
   * 検索の一致 ID を ID 降順で返すよう DB モックを設定し、渡された ID 配列を返す。
   * @param matchCount - DB が返す一致件数
   * @returns リクエスト結果と、行取得に渡されたタスク ID 配列
   */
  async function searchWithMatches(matchCount: number) {
    const ids = Array.from({ length: matchCount }, (_, i) => ({
      id: matchCount - i,
    }));
    mockedPool.query
      .mockResolvedValueOnce({ rows: ids })
      .mockResolvedValueOnce({ rows: [{ id: 2, title: "行2", position: 1 }] })
      .mockResolvedValueOnce({ rows: [] });

    const res = await request(createApp()).get("/api/board?q=a");
    const taskIds = (
      mockedPool.query.mock.calls[1][1] as unknown[]
    )[1] as number[];
    return { res, taskIds };
  }

  it("GET /api/board?q は一致が上限を超えたとき、新しい順に上限件数だけ渡して打ち切りを通知する", async () => {
    const { res, taskIds } = await searchWithMatches(MAX_SEARCH_RESULTS + 1);

    expect(res.status).toBe(200);
    expect(res.headers["x-search-truncated"]).toBe("true");
    expect(taskIds).toHaveLength(MAX_SEARCH_RESULTS);
    // ID の大きい順に取得するため、超過分は最も古い ID (1) が落ちる
    expect(taskIds).not.toContain(1);
    expect(taskIds).toContain(MAX_SEARCH_RESULTS + 1);
  });

  it("GET /api/board?q は一致がちょうど上限なら打ち切りを通知しない", async () => {
    const { res, taskIds } = await searchWithMatches(MAX_SEARCH_RESULTS);

    expect(res.status).toBe(200);
    expect(res.headers["x-search-truncated"]).toBeUndefined();
    expect(taskIds).toHaveLength(MAX_SEARCH_RESULTS);
    expect(taskIds).toContain(1);
  });

  it("GET /api/board は tasks が空なら下位テーブル取得を省略する", async () => {
    const expectedRow = {
      id: 2,
      title: "行2",
      position: 2000,
      columns: [
        {
          id: 10,
          title: "Todo",
          position: 1000,
          row_id: 2,
          tasks: [],
        },
      ],
    };

    mockedPool.query
      .mockResolvedValueOnce({
        rows: [{ id: 2, title: "行2", position: 2000 }],
      })
      .mockResolvedValueOnce({ rows: [expectedRow] });

    const res = await request(createApp()).get("/api/board?row_id=2");

    expect(res.status).toBe(200);
    expect(res.body).toEqual([expectedRow]);
    expect(mockedPool.query).toHaveBeenCalledTimes(2);
  });
});
