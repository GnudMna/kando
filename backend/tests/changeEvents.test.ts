import { afterEach, describe, expect, it, vi } from "vitest";
import {
  closeAllSubscribers,
  countSubscribers,
  publishChange,
  subscribeChanges,
} from "../src/changeEvents.js";

describe("changeEvents", () => {
  afterEach(() => {
    closeAllSubscribers();
  });

  it("同じユーザーの購読者だけに通知する", () => {
    const mine = { userId: 1, send: vi.fn(), close: vi.fn() };
    const other = { userId: 2, send: vi.fn(), close: vi.fn() };
    subscribeChanges(mine);
    subscribeChanges(other);

    publishChange(1, { scope: "board", origin: "tab-a" });

    expect(mine.send).toHaveBeenCalledWith({ scope: "board", origin: "tab-a" });
    expect(other.send).not.toHaveBeenCalled();
  });

  it("購読を解除すると通知しない・数えない", () => {
    const subscriber = { userId: 1, send: vi.fn(), close: vi.fn() };
    const unsubscribe = subscribeChanges(subscriber);
    expect(countSubscribers(1)).toBe(1);

    unsubscribe();
    publishChange(1, { scope: "memos", origin: null });

    expect(countSubscribers(1)).toBe(0);
    expect(subscriber.send).not.toHaveBeenCalled();
  });

  it("送信に失敗した購読者があってもほかの購読者へ通知する", () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const broken = {
      userId: 1,
      send: vi.fn(() => {
        throw new Error("write after end");
      }),
      close: vi.fn(),
    };
    const healthy = { userId: 1, send: vi.fn(), close: vi.fn() };
    subscribeChanges(broken);
    subscribeChanges(healthy);

    publishChange(1, { scope: "board", origin: null });

    expect(healthy.send).toHaveBeenCalledTimes(1);
    consoleErrorSpy.mockRestore();
  });

  it("closeAllSubscribers は全購読者を閉じて登録を外す", () => {
    const a = { userId: 1, send: vi.fn(), close: vi.fn() };
    const b = { userId: 2, send: vi.fn(), close: vi.fn() };
    subscribeChanges(a);
    subscribeChanges(b);

    closeAllSubscribers();

    expect(a.close).toHaveBeenCalledTimes(1);
    expect(b.close).toHaveBeenCalledTimes(1);
    expect(countSubscribers(1)).toBe(0);
    expect(countSubscribers(2)).toBe(0);
  });
});
