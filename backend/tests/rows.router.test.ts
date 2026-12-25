import express from "express";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import rowsRouter from "../src/routes/rows.js";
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
 * rows ルーターテスト用の Express アプリを生成する。
 * @returns rows API をマウントした Express アプリ
 */
function createApp() {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.userId = 99;
    next();
  });
  app.use("/api/rows", rowsRouter);
  app.use(errorHandler);
  return app;
}

describe("rows router", () => {
  const consoleErrorSpy = vi
    .spyOn(console, "error")
    .mockImplementation(() => undefined);

  beforeEach(() => {
    vi.clearAllMocks();
    mockedPool.query.mockReset();
  });

  afterAll(() => {
    consoleErrorSpy.mockRestore();
  });

  it("POST /api/rows/with-default-columns は行と3カラムをトランザクションで作成する", async () => {
    const client: MockedClient = {
      query: vi.fn(),
      release: vi.fn(),
    };

    mockedPool.connect.mockResolvedValue(client);

    let insertedColumnCount = 0;
    client.query.mockImplementation(
      async (sql: unknown, params?: unknown[]) => {
        const statement = String(sql);
        if (statement === "BEGIN" || statement === "COMMIT") {
          return { rows: [] };
        }
        if (statement.includes("INSERT INTO rows")) {
          return {
            rows: [{ id: 50, title: "新しい行", position: 3000 }],
          };
        }
        if (statement.includes("INSERT INTO columns")) {
          insertedColumnCount += 1;
          return {
            rows: [
              {
                id: 100 + insertedColumnCount,
                title: params?.[0],
                position: params?.[1],
                row_id: params?.[2],
              },
            ],
          };
        }
        throw new Error(`Unexpected SQL: ${statement}`);
      },
    );

    const res = await request(createApp())
      .post("/api/rows/with-default-columns")
      .send({ title: "新しい行", position: 3000 });

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(50);
    expect(res.body.title).toBe("新しい行");
    expect(res.body.columns).toHaveLength(3);
    expect(res.body.columns.map((c: { title: string }) => c.title)).toEqual([
      "未着手",
      "進行中",
      "完了",
    ]);
    expect(
      res.body.columns.every(
        (c: { tasks: unknown[] }) =>
          Array.isArray(c.tasks) && c.tasks.length === 0,
      ),
    ).toBe(true);

    expect(client.query).toHaveBeenCalledWith("BEGIN");
    expect(client.query).toHaveBeenCalledWith("COMMIT");
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it("POST /api/rows/with-default-columns は途中失敗時にロールバックして 500 を返す", async () => {
    const client: MockedClient = {
      query: vi.fn(),
      release: vi.fn(),
    };

    mockedPool.connect.mockResolvedValue(client);

    let columnInsertCount = 0;
    client.query.mockImplementation(
      async (sql: unknown, params?: unknown[]) => {
        const statement = String(sql);
        if (statement === "BEGIN") return { rows: [] };
        if (statement.includes("INSERT INTO rows")) {
          return { rows: [{ id: 99, title: "失敗行", position: 4000 }] };
        }
        if (statement.includes("INSERT INTO columns")) {
          columnInsertCount += 1;
          if (columnInsertCount === 2) {
            throw new Error("column insert failed");
          }
          return {
            rows: [
              {
                id: 200,
                title: params?.[0],
                position: params?.[1],
                row_id: params?.[2],
              },
            ],
          };
        }
        if (statement === "ROLLBACK") return { rows: [] };
        throw new Error(`Unexpected SQL: ${statement}`);
      },
    );

    const res = await request(createApp())
      .post("/api/rows/with-default-columns")
      .send({ title: "失敗行", position: 4000 });

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "column insert failed" });
    expect(client.query).toHaveBeenCalledWith("ROLLBACK");
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it("PUT /api/rows/:id は共有メンバーなら 403 を返す", async () => {
    mockedPool.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ is_owner: false }] });

    const res = await request(createApp())
      .put("/api/rows/1")
      .send({ title: "変更" });

    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "この操作は行の所有者だけが行えます" });
  });

  it("GET /api/rows/:id/members は所有者とメンバーを返す", async () => {
    mockedPool.query
      .mockResolvedValueOnce({ rows: [{ is_owner: false }] })
      .mockResolvedValueOnce({ rows: [{ id: 1, username: "owner" }] })
      .mockResolvedValueOnce({ rows: [{ id: 99, username: "alice" }] });

    const res = await request(createApp()).get("/api/rows/1/members");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      owner: { id: 1, username: "owner" },
      members: [{ id: 99, username: "alice" }],
    });
    const [roleSql, roleParams] = mockedPool.query.mock.calls[0] as [
      string,
      unknown[],
    ];
    expect(roleSql).toContain("FROM row_access WHERE user_id = $2");
    expect(roleParams).toEqual([1, 99]);
  });

  it("GET /api/rows/:id/members はアクセスできない行を 404 で返す", async () => {
    mockedPool.query.mockResolvedValueOnce({ rows: [] });

    const res = await request(createApp()).get("/api/rows/1/members");

    expect(res.status).toBe(404);
  });

  it("POST /api/rows/:id/members はユーザー名を必須にする", async () => {
    const res = await request(createApp())
      .post("/api/rows/1/members")
      .send({ username: "  " });

    expect(res.status).toBe(400);
    expect(mockedPool.connect).not.toHaveBeenCalled();
  });

  it("POST /api/rows/:id/members は所有者ならメンバーを追加する", async () => {
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.includes("AS is_owner")) return { rows: [{ is_owner: true }] };
      if (sql.includes("WHERE lower(username) = lower($1)")) {
        return { rows: [{ id: 5, username: "bob" }] };
      }
      if (sql.includes("JOIN users u ON u.id = r.user_id")) {
        return { rows: [{ id: 99, username: "alice" }] };
      }
      if (sql.includes("FROM row_members rm")) {
        return { rows: [{ id: 5, username: "bob" }] };
      }
    });

    const res = await request(createApp())
      .post("/api/rows/1/members")
      .send({ username: "bob" });

    expect(res.status).toBe(200);
    expect(res.body.members).toEqual([{ id: 5, username: "bob" }]);
    const statements = issuedStatements(client);
    // 所有者の確認では行をロックする
    expect(statements[0][0]).toContain("FOR UPDATE OF r");
    const insert = statements.find(([sql]) =>
      sql.includes("INSERT INTO row_members"),
    );
    expect(insert?.[1]).toEqual([1, 5]);
    expect(transactionControls(client)).toEqual(["BEGIN", "COMMIT"]);
  });

  it("DELETE /api/rows/:id/members/:userId はメンバーが自分を外せる", async () => {
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.includes("AS is_owner")) return { rows: [{ is_owner: false }] };
      if (sql.includes("DELETE FROM row_members")) {
        return { rowCount: 1, rows: [] };
      }
    });

    const res = await request(createApp()).delete("/api/rows/1/members/99");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true });
    expect(transactionControls(client)).toEqual(["BEGIN", "COMMIT"]);
  });

  it("DELETE /api/rows/:id/members/:userId はメンバーがほかの人を外すと 403", async () => {
    setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.includes("AS is_owner")) return { rows: [{ is_owner: false }] };
    });

    const res = await request(createApp()).delete("/api/rows/1/members/5");

    expect(res.status).toBe(403);
  });

  it("PUT /api/rows/:id/move は自分の並び順を保存する", async () => {
    const client = setupTransactionClient(mockedPool.connect, (statement) => ({
      rows: statement.includes("FOR KEY SHARE")
        ? [
            { id: 1, position: 1000 },
            { id: 2, position: 2000 },
          ]
        : [],
    }));

    const res = await request(createApp())
      .put("/api/rows/2/move")
      .send({ position: 500 });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: 2, position: 500 });
    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO row_positions"),
      [99, [2], [500]],
    );
  });

  it.each([
    [null, { id: 3, position: 1000 }, [1, 2], [2000, 3000]],
    [1, { id: 3, position: 2000 }, [1, 2], [1000, 3000]],
  ])(
    "PUT /api/rows/:id/move は after_row_id が %s ならその直後に置く",
    async (afterRowId, moved, otherIds, otherPositions) => {
      const client = setupTransactionClient(
        mockedPool.connect,
        (statement) => ({
          rows: statement.includes("FOR KEY SHARE")
            ? [
                { id: 1, position: 1000 },
                { id: 2, position: 1000 },
                { id: 3, position: 2000 },
              ]
            : [],
        }),
      );

      const res = await request(createApp())
        .put("/api/rows/3/move")
        .send({ position: 1000, after_row_id: afterRowId });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject(moved);
      expect(client.query).toHaveBeenCalledWith(
        expect.stringContaining("INSERT INTO row_positions"),
        [99, [3, ...otherIds], [moved.position, ...otherPositions]],
      );
    },
  );

  it("PUT /api/rows/:id/move は閲覧できない行なら 404", async () => {
    setupTransactionClient(mockedPool.connect, () => ({ rows: [] }));

    const res = await request(createApp())
      .put("/api/rows/2/move")
      .send({ position: 500 });

    expect(res.status).toBe(404);
  });

  it("PUT /api/rows/:id/move は position が正でなければ 400", async () => {
    const res = await request(createApp())
      .put("/api/rows/2/move")
      .send({ position: 0 });

    expect(res.status).toBe(400);
  });

  it("PUT /api/rows/:id は所有者なら前後の空白を除いて更新する", async () => {
    mockedPool.query.mockResolvedValueOnce({
      rows: [{ id: 1, title: "変更", position: 1000 }],
    });

    const res = await request(createApp())
      .put("/api/rows/1")
      .send({ title: " 変更 " });

    expect(res.status).toBe(200);
    expect(res.body.title).toBe("変更");
    expect(mockedPool.query.mock.calls[0][1]).toContain("変更");
  });

  it("DELETE /api/rows/:id は共有メンバーなら 403 を返す", async () => {
    // クエリの順や回数に依存しないよう、SQL で返す値を切り替える
    mockedPool.query.mockImplementation(async (sql: string) => {
      if (sql.includes("AS is_owner")) return { rows: [{ is_owner: false }] };
      return { rows: [], rowCount: 0 };
    });

    const res = await request(createApp()).delete("/api/rows/1");

    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "この操作は行の所有者だけが行えます" });
    expect(mockedPool.query).toHaveBeenCalledWith(
      expect.stringContaining("DELETE FROM rows"),
      [1, 99],
    );
  });

  it("DELETE /api/rows/:id はアクセスできない行を 404 で返し、削除しない", async () => {
    mockedPool.query.mockResolvedValueOnce({ rows: [] });

    const res = await request(createApp()).delete("/api/rows/1");

    expect(res.status).toBe(404);
    expect(mockedPool.query).toHaveBeenCalledTimes(1);
  });

  it("PUT /api/rows/:id/members/:userId は対象がメンバーでなければ 404", async () => {
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.includes("AS is_owner")) return { rows: [{ is_owner: true }] };
    });

    const res = await request(createApp())
      .put("/api/rows/1/members/5")
      .send({ permission: "edit" });

    expect(res.status).toBe(404);
    expect(transactionControls(client)).toEqual(["BEGIN", "ROLLBACK"]);
  });

  it.each([
    ["put", "/api/rows/abc", { title: "t" }],
    ["put", "/api/rows/abc/move", { position: 1 }],
    ["delete", "/api/rows/abc", undefined],
    ["get", "/api/rows/abc/members", undefined],
    ["post", "/api/rows/abc/members", { username: "bob" }],
    ["put", "/api/rows/1/members/abc", { permission: "edit" }],
    ["delete", "/api/rows/1/members/abc", undefined],
  ] as const)(
    "%s %s は不正な ID を 400 で拒否する",
    async (method, url, body) => {
      const res = await request(createApp())[method](url).send(body);

      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: "Invalid ID" });
      expect(mockedPool.query).not.toHaveBeenCalled();
      expect(mockedPool.connect).not.toHaveBeenCalled();
    },
  );
});
