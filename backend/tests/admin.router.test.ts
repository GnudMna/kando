import express from "express";
import request from "supertest";
import { verify } from "@node-rs/bcrypt";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import adminRouter from "../src/routes/admin.js";
import usersRouter from "../src/routes/users.js";
import { errorHandler } from "../src/middleware/errorHandler.js";
import { pool } from "../src/db.js";
import { closeAllSubscribers, subscribeChanges } from "../src/changeEvents.js";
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

/** テストで操作する管理者の ID とセッション ID。 */
const ADMIN_ID = 1;
const ADMIN_SESSION_ID = "11111111-1111-4111-8111-111111111111";

/**
 * 認証済みの体で admin / users API をマウントしたテスト用アプリを生成する。
 * @returns Express アプリ
 */
function createApp() {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.userId = ADMIN_ID;
    req.sessionId = ADMIN_SESSION_ID;
    next();
  });
  app.use("/api/admin", adminRouter);
  app.use("/api/users", usersRouter);
  app.use(errorHandler);
  return app;
}

/**
 * `requireAdmin` が読む操作ユーザーの管理者フラグを 1 回分返す。
 * @param isAdmin - 管理者か
 */
function mockActor(isAdmin: boolean) {
  mockedPool.query.mockResolvedValueOnce({
    rows: [{ id: ADMIN_ID, username: "admin", is_admin: isAdmin }],
  });
}

describe("admin router", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    closeAllSubscribers();
  });

  it("管理者でなければ 403 を返す", async () => {
    mockActor(false);

    const res = await request(createApp()).get("/api/admin/users");

    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "管理者だけが利用できます" });
    expect(mockedPool.query).toHaveBeenCalledTimes(1);
  });

  it("GET /api/admin/users は全ユーザーを作成順で返す", async () => {
    const users = [
      {
        id: 1,
        username: "admin",
        is_admin: true,
        created_at: "2026-01-01T00:00:00.000Z",
      },
      {
        id: 2,
        username: "bob",
        is_admin: false,
        created_at: "2026-01-02T00:00:00.000Z",
      },
    ];
    mockActor(true);
    mockedPool.query.mockResolvedValueOnce({ rows: users });

    const res = await request(createApp()).get("/api/admin/users");

    expect(res.status).toBe(200);
    expect(res.body).toEqual(users);
    expect(mockedPool.query.mock.calls[1][0]).toContain("ORDER BY id ASC");
  });

  it("POST /api/admin/users はユーザーを作成する", async () => {
    mockActor(true);
    mockedPool.query.mockResolvedValueOnce({
      rows: [
        {
          id: 3,
          username: "carol",
          is_admin: false,
          created_at: "2026-01-03T00:00:00.000Z",
        },
      ],
    });

    const res = await request(createApp())
      .post("/api/admin/users")
      .send({ username: " carol ", password: "validpassword12" });

    expect(res.status).toBe(201);
    expect(res.body.username).toBe("carol");
    const [sql, params] = mockedPool.query.mock.calls[1] as [string, unknown[]];
    expect(sql).toContain("INSERT INTO users");
    expect(params[0]).toBe("carol");
    expect(await verify("validpassword12", params[1] as string)).toBe(true);
    expect(params[2]).toBe(false);
  });

  it("POST /api/admin/users は重複ユーザー名を 409 で拒否する", async () => {
    mockActor(true);
    mockedPool.query.mockRejectedValueOnce(
      Object.assign(new Error("duplicate"), { code: "23505" }),
    );

    const res = await request(createApp())
      .post("/api/admin/users")
      .send({ username: "bob", password: "validpassword12" });

    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: "このユーザー名は既に使用されています" });
  });

  it("POST /api/admin/users は短いパスワードを 400 で拒否する", async () => {
    mockActor(true);

    const res = await request(createApp())
      .post("/api/admin/users")
      .send({ username: "bob", password: "short" });

    expect(res.status).toBe(400);
    expect(mockedPool.query).toHaveBeenCalledTimes(1);
  });

  it("PUT /api/admin/users/:id/password は再設定して対象ユーザーの全セッションを失効させる", async () => {
    mockActor(true);
    const target = {
      userId: 2,
      sessionId: "t1",
      send: vi.fn(),
      close: vi.fn(),
    };
    subscribeChanges(target);
    const actorStream = {
      userId: ADMIN_ID,
      sessionId: ADMIN_SESSION_ID,
      send: vi.fn(),
      close: vi.fn(),
    };
    subscribeChanges(actorStream);
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.includes("UPDATE users SET password_hash")) {
        return { rowCount: 1, rows: [] };
      }
    });

    const res = await request(createApp())
      .put("/api/admin/users/2/password")
      .send({ password: "validpassword12" });

    expect(res.status).toBe(200);
    const statements = issuedStatements(client);
    expect(statements[1]).toEqual([
      "DELETE FROM user_sessions WHERE user_id = $1",
      [2],
    ]);
    expect(target.close).toHaveBeenCalledTimes(1);
    expect(actorStream.close).not.toHaveBeenCalled();
    expect(transactionControls(client)).toEqual(["BEGIN", "COMMIT"]);
  });

  it("PUT /api/admin/users/:id/password は自分を再設定しても今の端末を残す", async () => {
    mockActor(true);
    const current = {
      userId: ADMIN_ID,
      sessionId: ADMIN_SESSION_ID,
      send: vi.fn(),
      close: vi.fn(),
    };
    subscribeChanges(current);
    const otherDevice = {
      userId: ADMIN_ID,
      sessionId: "other-device",
      send: vi.fn(),
      close: vi.fn(),
    };
    subscribeChanges(otherDevice);
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.includes("UPDATE users SET password_hash")) {
        return { rowCount: 1, rows: [] };
      }
    });

    const res = await request(createApp())
      .put(`/api/admin/users/${ADMIN_ID}/password`)
      .send({ password: "validpassword12" });

    expect(res.status).toBe(200);
    expect(issuedStatements(client)[1][1]).toEqual([
      ADMIN_ID,
      ADMIN_SESSION_ID,
    ]);
    expect(current.close).not.toHaveBeenCalled();
    expect(otherDevice.close).toHaveBeenCalledTimes(1);
  });

  it("PUT /api/admin/users/:id/password は存在しないユーザーを 404 で返す", async () => {
    mockActor(true);
    const client = setupTransactionClient(mockedPool.connect, () => ({
      rowCount: 0,
      rows: [],
    }));

    const res = await request(createApp())
      .put("/api/admin/users/99/password")
      .send({ password: "validpassword12" });

    expect(res.status).toBe(404);
    expect(transactionControls(client)).toEqual(["BEGIN", "ROLLBACK"]);
  });

  it("PUT /api/admin/users/:id/admin は管理者権限を付与する", async () => {
    mockActor(true);
    const updated = {
      id: 2,
      username: "bob",
      is_admin: true,
      created_at: "2026-01-02T00:00:00.000Z",
    };
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.includes("WHERE is_admin ORDER BY id FOR UPDATE")) {
        return { rows: [{ id: 1 }] };
      }
      if (sql.includes("UPDATE users SET is_admin")) {
        return { rows: [updated] };
      }
    });

    const res = await request(createApp())
      .put("/api/admin/users/2/admin")
      .send({ is_admin: true });

    expect(res.status).toBe(200);
    expect(res.body).toEqual(updated);
    expect(transactionControls(client)).toEqual(["BEGIN", "COMMIT"]);
  });

  it("PUT /api/admin/users/:id/admin は最後の管理者から外すと 409 で取り消す", async () => {
    mockActor(true);
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.includes("WHERE is_admin ORDER BY id FOR UPDATE")) {
        return { rows: [{ id: ADMIN_ID }] };
      }
      if (sql.includes("UPDATE users SET is_admin")) {
        return {
          rows: [
            {
              id: ADMIN_ID,
              username: "admin",
              is_admin: false,
              created_at: "2026-01-01T00:00:00.000Z",
            },
          ],
        };
      }
    });

    const res = await request(createApp())
      .put(`/api/admin/users/${ADMIN_ID}/admin`)
      .send({ is_admin: false });

    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: "最後の管理者の権限は外せません" });
    expect(transactionControls(client)).toEqual(["BEGIN", "ROLLBACK"]);
  });

  it("DELETE /api/admin/users/:id は所有する行を管理者へ移してから削除する", async () => {
    mockActor(true);
    const target = {
      userId: 2,
      sessionId: "t1",
      send: vi.fn(),
      close: vi.fn(),
    };
    subscribeChanges(target);
    const actorStream = {
      userId: ADMIN_ID,
      sessionId: ADMIN_SESSION_ID,
      send: vi.fn(),
      close: vi.fn(),
    };
    subscribeChanges(actorStream);
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.includes("WHERE is_admin ORDER BY id FOR UPDATE")) {
        return { rows: [{ id: ADMIN_ID }] };
      }
      if (sql.includes("SELECT id FROM users WHERE id = $1 FOR UPDATE")) {
        return { rows: [{ id: 2 }] };
      }
    });

    const res = await request(createApp()).delete("/api/admin/users/2");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true });
    const statements = issuedStatements(client);
    // 管理者の行を先にロックして、管理者の増減を直列化する
    expect(statements[0][0]).toContain("WHERE is_admin ORDER BY id FOR UPDATE");
    expect(statements[2][0]).toContain("DELETE FROM row_members");
    expect(statements[2][1]).toEqual([ADMIN_ID, 2]);
    expect(statements[3]).toEqual([
      "UPDATE rows SET user_id = $1 WHERE user_id = $2",
      [ADMIN_ID, 2],
    ]);
    expect(statements[4]).toEqual(["DELETE FROM users WHERE id = $1", [2]]);
    expect(transactionControls(client)).toEqual(["BEGIN", "COMMIT"]);
    expect(target.close).toHaveBeenCalledTimes(1);
    expect(actorStream.close).not.toHaveBeenCalled();
  });

  it("DELETE /api/admin/users/:id は自分自身を 400 で拒否する", async () => {
    mockActor(true);

    const res = await request(createApp()).delete(
      `/api/admin/users/${ADMIN_ID}`,
    );

    expect(res.status).toBe(400);
    expect(mockedPool.connect).not.toHaveBeenCalled();
  });

  it("DELETE /api/admin/users/:id は存在しないユーザーを 404 で返す", async () => {
    mockActor(true);
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.includes("WHERE is_admin ORDER BY id FOR UPDATE")) {
        return { rows: [{ id: ADMIN_ID }] };
      }
    });

    const res = await request(createApp()).delete("/api/admin/users/99");

    expect(res.status).toBe(404);
    expect(transactionControls(client)).toEqual(["BEGIN", "ROLLBACK"]);
  });

  it("DELETE /api/admin/users/:id は権限確認後に管理者から外された実行者を 403 で拒否する", async () => {
    // requireAdmin は通過したが、トランザクション内では管理者でなくなっている
    mockActor(true);
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.includes("WHERE is_admin ORDER BY id FOR UPDATE")) {
        return { rows: [{ id: 3 }] };
      }
    });

    const res = await request(createApp()).delete("/api/admin/users/2");

    expect(res.status).toBe(403);
    const statements = issuedStatements(client);
    expect(statements.some(([sql]) => sql.includes("DELETE FROM users"))).toBe(
      false,
    );
    expect(transactionControls(client)).toEqual(["BEGIN", "ROLLBACK"]);
  });

  it("PUT /api/admin/users/:id/admin は権限確認後に管理者から外された実行者を 403 で拒否する", async () => {
    mockActor(true);
    const client = setupTransactionClient(mockedPool.connect, (sql) => {
      if (sql.includes("WHERE is_admin ORDER BY id FOR UPDATE")) {
        return { rows: [{ id: 3 }] };
      }
    });

    const res = await request(createApp())
      .put("/api/admin/users/2/admin")
      .send({ is_admin: true });

    expect(res.status).toBe(403);
    expect(
      issuedStatements(client).some(([sql]) =>
        sql.includes("UPDATE users SET is_admin"),
      ),
    ).toBe(false);
    expect(transactionControls(client)).toEqual(["BEGIN", "ROLLBACK"]);
  });

  it("GET /api/users は管理者でなくても ID とユーザー名だけを返す", async () => {
    const users = [
      { id: 1, username: "admin" },
      { id: 2, username: "bob" },
    ];
    mockedPool.query.mockResolvedValueOnce({ rows: users });

    const res = await request(createApp()).get("/api/users");

    expect(res.status).toBe(200);
    expect(res.body).toEqual(users);
    expect(mockedPool.query.mock.calls[0][0]).toBe(
      "SELECT id, username FROM users ORDER BY username ASC, id ASC",
    );
  });
});
