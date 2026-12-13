import express from "express";
import type { Server } from "http";
import type { AddressInfo } from "net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import eventsRouter, { HEARTBEAT_INTERVAL_MS } from "../src/routes/events.js";
import {
  closeAllSubscribers,
  countSubscribers,
  MAX_SUBSCRIBERS_PER_USER,
  publishChange,
} from "../src/changeEvents.js";
import { pool } from "../src/db.js";

vi.mock("../src/db.js", () => ({
  pool: { query: vi.fn() },
}));

const mockedQuery = pool.query as unknown as ReturnType<typeof vi.fn>;

let server: Server;
let baseUrl: string;
const controllers: AbortController[] = [];

/**
 * SSE ルートを、認証済み (userId=1) の体でマウントしたサーバーを起動する。
 * @returns 起動完了時に解決される Promise
 */
async function startServer(): Promise<void> {
  const app = express();
  app.use((req, _res, next) => {
    req.userId = 1;
    req.sessionId = "00000000-0000-4000-8000-000000000000";
    next();
  });
  app.use("/api/events", eventsRouter);
  await new Promise<void>((resolve) => {
    server = app.listen(0, resolve);
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

/**
 * SSE に接続し、受け取ったテキストを読むための関数を返す。
 * @returns レスポンスと、指定の文字列を受け取るまで待つ関数
 */
async function openStream() {
  const controller = new AbortController();
  controllers.push(controller);
  const res = await fetch(`${baseUrl}/api/events`, {
    signal: controller.signal,
  });
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let text = "";
  const readUntil = async (needle: string): Promise<string> => {
    while (!text.includes(needle)) {
      const { value, done } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
    }
    return text;
  };
  const readToEnd = async (): Promise<string> => {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return text;
      text += decoder.decode(value, { stream: true });
    }
  };
  return { res, readUntil, readToEnd };
}

describe("events router", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await startServer();
  });

  afterEach(async () => {
    for (const controller of controllers.splice(0)) controller.abort();
    closeAllSubscribers();
    vi.useRealTimers();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("SSE のヘッダーを返し、同じユーザーの変更を change イベントで送る", async () => {
    const { res, readUntil } = await openStream();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    expect(res.headers.get("x-accel-buffering")).toBe("no");
    await readUntil("retry:");

    publishChange(2, { scope: "memos", origin: null });
    publishChange(1, { scope: "board", origin: "tab-a" });

    const text = await readUntil("event: change");
    expect(text).toContain(
      `event: change\ndata: ${JSON.stringify({ scope: "board", origin: "tab-a" })}\n\n`,
    );
    expect(text).not.toContain('"memos"');
  });

  it("切断すると購読を解除する", async () => {
    const { readUntil } = await openStream();
    await readUntil("retry:");
    expect(countSubscribers(1)).toBe(1);

    controllers[0].abort();

    await vi.waitFor(() => expect(countSubscribers(1)).toBe(0));
  });

  it("同時接続数の上限を超えると 429 を返す", async () => {
    for (let i = 0; i < MAX_SUBSCRIBERS_PER_USER; i += 1) {
      const { readUntil } = await openStream();
      await readUntil("retry:");
    }

    const res = await fetch(`${baseUrl}/api/events`);

    expect(res.status).toBe(429);
  });

  it("接続確認でセッションが無効になっていれば接続を閉じる", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const { readUntil, readToEnd } = await openStream();
    await readUntil("retry:");

    mockedQuery.mockResolvedValueOnce({ rows: [{ "?column?": 1 }] });
    await vi.advanceTimersByTimeAsync(HEARTBEAT_INTERVAL_MS);
    await readUntil(": ping");

    mockedQuery.mockResolvedValueOnce({ rows: [] });
    await vi.advanceTimersByTimeAsync(HEARTBEAT_INTERVAL_MS);

    await readToEnd();
    expect(countSubscribers(1)).toBe(0);
  });
});
