import express from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addChangeRecipients,
  changeScopeForPath,
  changeTargetsForRequest,
  publishChanges,
} from "../src/middleware/publishChanges.js";
import { pool } from "../src/db.js";
import {
  closeAllSubscribers,
  subscribeChanges,
  type ChangeEvent,
} from "../src/changeEvents.js";

vi.mock("../src/db.js", () => ({
  pool: { query: vi.fn() },
}));

const mockedQuery = (pool as unknown as { query: ReturnType<typeof vi.fn> })
  .query;

/**
 * 認証済みの体で publishChanges を通すテスト用アプリを生成する。
 * @param status - ハンドラーが返すステータス
 * @returns Express アプリ
 */
function createApp(status = 200) {
  const app = express();
  app.use((req, _res, next) => {
    req.userId = 1;
    next();
  });
  app.use("/api", publishChanges);
  app.all("/api/{*path}", (_req, res) => {
    res.status(status).json({ ok: status < 400 });
  });
  return app;
}

describe("changeScopeForPath", () => {
  it.each([
    ["/api/tasks/1", "board"],
    ["/api/rows", "board"],
    ["/api/columns/3/move", "board"],
    ["/api/subtasks/2", "board"],
    ["/api/checklist-items/2", "board"],
    ["/api/task-comments/2?x=1", "board"],
    ["/api/memos/1", "memos"],
    ["/api/memos", "memos"],
    ["/api/rows/1/members", "board"],
    ["/api/admin/users/2", "board"],
    ["/api/auth/logout", null],
    ["/api/memosx", null],
    ["/api/Tasks/1", "board"],
    ["/API/Task-Comments/2", "board"],
    ["/api/Admin/Users/2", "board"],
    ["/api/Memos/1", "memos"],
  ])("%s → %s", (path, scope) => {
    expect(changeScopeForPath(path)).toBe(scope);
  });
});

describe("changeTargetsForRequest", () => {
  it.each([
    ["/api/rows/3", undefined, [{ kind: "row", id: 3 }]],
    ["/api/rows/3/members/2", undefined, [{ kind: "row", id: 3 }]],
    ["/api/tasks/4/snapshot", undefined, [{ kind: "task", id: 4 }]],
    [
      "/api/tasks/4/move",
      { column_id: 7 },
      [
        { kind: "task", id: 4 },
        { kind: "column", id: 7 },
      ],
    ],
    ["/api/tasks", { column_id: 7 }, [{ kind: "column", id: 7 }]],
    ["/api/columns", { row_id: 2 }, [{ kind: "row", id: 2 }]],
    ["/api/subtasks", { task_id: 5 }, [{ kind: "task", id: 5 }]],
    [
      "/api/checklist-items",
      { task_id: 5, subtask_id: null },
      [{ kind: "task", id: 5 }],
    ],
    ["/api/task-comments/9", undefined, [{ kind: "comment", id: 9 }]],
    ["/api/memos/6", undefined, [{ kind: "memo", id: 6 }]],
    [
      "/api/memos/6/tasks/8",
      undefined,
      [
        { kind: "memo", id: 6 },
        { kind: "task", id: 8 },
      ],
    ],
    ["/api/Tasks/4/snapshot", undefined, [{ kind: "task", id: 4 }]],
    [
      "/API/Memos/6/Tasks/8",
      undefined,
      [
        { kind: "memo", id: 6 },
        { kind: "task", id: 8 },
      ],
    ],
    ["/api/memos", { title: "a" }, []],
    ["/api/rows/abc", undefined, []],
    ["/api/admin/users/2", undefined, null],
  ])("%s", (path, body, targets) => {
    expect(changeTargetsForRequest(path, body)).toEqual(targets);
  });
});

describe("publishChanges middleware", () => {
  const received: ChangeEvent[] = [];

  beforeEach(() => {
    received.length = 0;
    subscribeChanges({
      userId: 1,
      sessionId: "s1",
      send: (event) => received.push(event),
      close: () => undefined,
    });
  });

  afterEach(() => {
    closeAllSubscribers();
  });

  it("更新が成功したら変更範囲と送信元を通知する", async () => {
    await request(createApp())
      .put("/api/tasks/1")
      .set("X-Client-Id", "tab-a")
      .expect(200);

    await vi.waitFor(() => expect(received).toHaveLength(1));
    expect(received[0]).toEqual({ scope: "board", origin: "tab-a" });
  });

  it("不正な X-Client-Id は送信元なしとして通知する", async () => {
    await request(createApp())
      .post("/api/memos")
      .set("X-Client-Id", "<script>")
      .expect(200);

    await vi.waitFor(() => expect(received).toHaveLength(1));
    expect(received[0]).toEqual({ scope: "memos", origin: null });
  });

  it("GET では通知しない", async () => {
    await request(createApp()).get("/api/board").expect(200);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(received).toHaveLength(0);
  });

  it("失敗したリクエストでは通知しない", async () => {
    await request(createApp(409)).put("/api/tasks/1").expect(409);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(received).toHaveLength(0);
  });

  it("ほかのユーザーの購読者がいなければ共有相手を DB に問い合わせない", async () => {
    await request(createApp()).put("/api/tasks/1").expect(200);

    await vi.waitFor(() => expect(received).toHaveLength(1));
    expect(mockedQuery).not.toHaveBeenCalled();
  });
});

describe("publishChanges middleware (共有相手への通知)", () => {
  const receivedBy = new Map<number, ChangeEvent[]>();

  /**
   * ユーザーの購読者を登録する。
   * @param userId - 購読するユーザー ID
   */
  function subscribe(userId: number) {
    receivedBy.set(userId, []);
    subscribeChanges({
      userId,
      sessionId: `s${userId}`,
      send: (event) => receivedBy.get(userId)!.push(event),
      close: () => undefined,
    });
  }

  beforeEach(() => {
    receivedBy.clear();
    mockedQuery.mockReset();
    subscribe(1);
    subscribe(2);
    subscribe(3);
  });

  afterEach(() => {
    closeAllSubscribers();
  });

  it("変更された行のメンバーにだけ通知し、共有していないユーザーには通知しない", async () => {
    mockedQuery.mockResolvedValue({ rows: [{ user_id: 2 }] });

    await request(createApp()).put("/api/tasks/1").expect(200);

    await vi.waitFor(() => expect(receivedBy.get(2)).toHaveLength(1));
    expect(receivedBy.get(1)).toHaveLength(1);
    expect(receivedBy.get(3)).toHaveLength(0);
    const [sql, params] = mockedQuery.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain("FROM tasks t");
    expect(sql).toContain("row_access");
    expect(params).toEqual([[1]]);
  });

  it("処理前のメンバーにも通知する (行の削除・メンバー解除で共有が消える場合)", async () => {
    mockedQuery
      .mockResolvedValueOnce({ rows: [{ user_id: 2 }] })
      .mockResolvedValueOnce({ rows: [] });

    await request(createApp()).delete("/api/rows/1").expect(200);

    await vi.waitFor(() => expect(receivedBy.get(2)).toHaveLength(1));
    expect(receivedBy.get(3)).toHaveLength(0);
  });

  it("作成先・移動先などボディの ID から求めた行のメンバーには処理後に通知する", async () => {
    mockedQuery.mockResolvedValue({ rows: [{ user_id: 3 }] });
    const app = express();
    app.use((req, _res, next) => {
      req.userId = 1;
      next();
    });
    app.use(express.json());
    app.use("/api", publishChanges);
    app.post("/api/tasks", (_req, res) => {
      res.json({ id: 10 });
    });

    await request(app).post("/api/tasks").send({ column_id: 7 }).expect(200);

    await vi.waitFor(() => expect(receivedBy.get(3)).toHaveLength(1));
    expect(receivedBy.get(2)).toHaveLength(0);
    const [sql, params] = mockedQuery.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain("FROM columns c");
    expect(params).toEqual([[7]]);
  });

  it("行を特定できないパスは、行を共有している全員に通知する", async () => {
    mockedQuery.mockResolvedValue({ rows: [{ user_id: 2 }, { user_id: 3 }] });

    await request(createApp()).put("/api/admin/users/2").expect(200);

    await vi.waitFor(() => expect(receivedBy.get(3)).toHaveLength(1));
    expect(receivedBy.get(2)).toHaveLength(1);
    const [sql] = mockedQuery.mock.calls[0] as [string];
    expect(sql).toContain("FROM row_access ra");
  });

  it("addChangeRecipients で加えたユーザーにも通知する", async () => {
    mockedQuery.mockResolvedValue({ rows: [] });
    const app = express();
    app.use((req, _res, next) => {
      req.userId = 1;
      next();
    });
    app.use("/api", publishChanges);
    app.delete("/api/rows/:id/members/:userId", (_req, res) => {
      addChangeRecipients(res, [3]);
      res.json({ success: true });
    });

    await request(app).delete("/api/rows/1/members/3").expect(200);

    await vi.waitFor(() => expect(receivedBy.get(3)).toHaveLength(1));
    expect(receivedBy.get(2)).toHaveLength(0);
  });

  it("共有相手の取得に失敗しても操作したユーザーへの通知は届ける", async () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    mockedQuery.mockRejectedValue(new Error("db down"));

    await request(createApp()).put("/api/tasks/1").expect(200);

    await vi.waitFor(() => expect(consoleErrorSpy).toHaveBeenCalled());
    expect(receivedBy.get(1)).toHaveLength(1);
    expect(receivedBy.get(2)).toHaveLength(0);
    consoleErrorSpy.mockRestore();
  });
});
