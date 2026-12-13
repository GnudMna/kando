import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/db.js", () => ({
  pool: {
    connect: vi.fn(),
  },
}));

import { pool } from "../src/db.js";
import { withTransaction } from "../src/transaction.js";

type MockFn = ReturnType<typeof vi.fn>;

const connect = (pool as unknown as { connect: MockFn }).connect;

function setupClient(failOn?: string): { query: MockFn; release: MockFn } {
  const client = {
    query: vi.fn(async (sql: string) => {
      if (sql === failOn) throw new Error(`${sql} failed`);
      return { rows: [] };
    }),
    release: vi.fn(),
  };
  connect.mockResolvedValueOnce(client);
  return client;
}

describe("withTransaction", () => {
  beforeEach(() => {
    connect.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("成功時は COMMIT して接続をそのまま返却する", async () => {
    const client = setupClient();

    await expect(withTransaction(async () => "ok")).resolves.toBe("ok");

    expect(client.query).toHaveBeenLastCalledWith("COMMIT");
    expect(client.release).toHaveBeenCalledWith(undefined);
  });

  it("処理が失敗して ROLLBACK に成功した場合は接続を再利用可能な状態で返却する", async () => {
    const client = setupClient();

    await expect(
      withTransaction(async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");

    expect(client.query).toHaveBeenLastCalledWith("ROLLBACK");
    expect(client.release).toHaveBeenCalledWith(undefined);
  });

  it("ROLLBACK に失敗した場合は元のエラーを投げ、接続を破棄する", async () => {
    const client = setupClient("ROLLBACK");

    await expect(
      withTransaction(async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");

    expect(client.release).toHaveBeenCalledTimes(1);
    expect(client.release.mock.calls[0]?.[0]).toBeInstanceOf(Error);
  });
});
