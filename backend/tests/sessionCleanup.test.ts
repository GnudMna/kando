import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startSessionCleanup } from "../src/sessionCleanup.js";
import { purgeExpiredSessions } from "../src/services/usersService.js";

vi.mock("../src/services/usersService.js", () => ({
  purgeExpiredSessions: vi.fn(),
}));

const mockedPurge = vi.mocked(purgeExpiredSessions);

describe("startSessionCleanup", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    mockedPurge.mockResolvedValue(0);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("起動直後に 1 回実行し、以降は間隔ごとに実行する", async () => {
    const stop = startSessionCleanup(1000);
    expect(mockedPurge).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(2000);
    expect(mockedPurge).toHaveBeenCalledTimes(3);
    stop();
  });

  it("停止関数を呼ぶと以降は実行しない", async () => {
    const stop = startSessionCleanup(1000);
    stop();

    await vi.advanceTimersByTimeAsync(5000);
    expect(mockedPurge).toHaveBeenCalledTimes(1);
  });

  it("削除に失敗してもログだけ出して次回も実行する", async () => {
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    mockedPurge.mockRejectedValueOnce(new Error("db down"));

    const stop = startSessionCleanup(1000);
    await vi.advanceTimersByTimeAsync(1000);

    expect(errorLog).toHaveBeenCalledWith(
      "Failed to purge expired sessions:",
      expect.any(Error),
    );
    expect(mockedPurge).toHaveBeenCalledTimes(2);
    stop();
  });
});
