import express from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  changeScopeForPath,
  publishChanges,
} from "../src/middleware/publishChanges.js";
import {
  closeAllSubscribers,
  subscribeChanges,
  type ChangeEvent,
} from "../src/changeEvents.js";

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
    ["/api/auth/logout", null],
    ["/api/memosx", null],
  ])("%s → %s", (path, scope) => {
    expect(changeScopeForPath(path)).toBe(scope);
  });
});

describe("publishChanges middleware", () => {
  const received: ChangeEvent[] = [];

  beforeEach(() => {
    received.length = 0;
    subscribeChanges({
      userId: 1,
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
});
