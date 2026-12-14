import { afterEach, describe, expect, it, vi } from "vitest";
import {
  closeAllSubscribers,
  closeSessionSubscribers,
  closeUserSubscribers,
  countSubscribers,
  publishChange,
  subscribeChanges,
} from "../src/changeEvents.js";

describe("changeEvents", () => {
  afterEach(() => {
    closeAllSubscribers();
  });

  it("同じユーザーの購読者だけに通知する", () => {
    const mine = { userId: 1, sessionId: "s1", send: vi.fn(), close: vi.fn() };
    const other = { userId: 2, sessionId: "s2", send: vi.fn(), close: vi.fn() };
    subscribeChanges(mine);
    subscribeChanges(other);

    publishChange(1, { scope: "board", origin: "tab-a" });

    expect(mine.send).toHaveBeenCalledWith({ scope: "board", origin: "tab-a" });
    expect(other.send).not.toHaveBeenCalled();
  });

  it("購読を解除すると通知しない・数えない", () => {
    const subscriber = {
      userId: 1,
      sessionId: "s1",
      send: vi.fn(),
      close: vi.fn(),
    };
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
      sessionId: "s1",
      send: vi.fn(() => {
        throw new Error("write after end");
      }),
      close: vi.fn(),
    };
    const healthy = {
      userId: 1,
      sessionId: "s1",
      send: vi.fn(),
      close: vi.fn(),
    };
    subscribeChanges(broken);
    subscribeChanges(healthy);

    publishChange(1, { scope: "board", origin: null });

    expect(healthy.send).toHaveBeenCalledTimes(1);
    consoleErrorSpy.mockRestore();
  });

  it("closeAllSubscribers は全購読者を閉じて登録を外す", () => {
    const a = { userId: 1, sessionId: "s1", send: vi.fn(), close: vi.fn() };
    const b = { userId: 2, sessionId: "s2", send: vi.fn(), close: vi.fn() };
    subscribeChanges(a);
    subscribeChanges(b);

    closeAllSubscribers();

    expect(a.close).toHaveBeenCalledTimes(1);
    expect(b.close).toHaveBeenCalledTimes(1);
    expect(countSubscribers(1)).toBe(0);
    expect(countSubscribers(2)).toBe(0);
  });

  it("closeSessionSubscribers は指定セッションの購読者だけを閉じる", () => {
    const target = { userId: 1, sessionId: "a", send: vi.fn(), close: vi.fn() };
    const sameUser = {
      userId: 1,
      sessionId: "b",
      send: vi.fn(),
      close: vi.fn(),
    };
    const otherUser = {
      userId: 2,
      sessionId: "a",
      send: vi.fn(),
      close: vi.fn(),
    };
    subscribeChanges(target);
    subscribeChanges(sameUser);
    subscribeChanges(otherUser);

    closeSessionSubscribers(1, "a");

    expect(target.close).toHaveBeenCalledTimes(1);
    expect(sameUser.close).not.toHaveBeenCalled();
    expect(otherUser.close).not.toHaveBeenCalled();
    expect(countSubscribers(1)).toBe(1);
  });

  it("closeUserSubscribers はユーザーの購読者を閉じ、残すセッションを除く", () => {
    const keep = { userId: 1, sessionId: "a", send: vi.fn(), close: vi.fn() };
    const drop = { userId: 1, sessionId: "b", send: vi.fn(), close: vi.fn() };
    const other = { userId: 2, sessionId: "c", send: vi.fn(), close: vi.fn() };
    subscribeChanges(keep);
    subscribeChanges(drop);
    subscribeChanges(other);

    closeUserSubscribers(1, "a");

    expect(keep.close).not.toHaveBeenCalled();
    expect(drop.close).toHaveBeenCalledTimes(1);
    expect(other.close).not.toHaveBeenCalled();

    closeUserSubscribers(1);

    expect(keep.close).toHaveBeenCalledTimes(1);
    expect(countSubscribers(1)).toBe(0);
    expect(countSubscribers(2)).toBe(1);
  });
});
