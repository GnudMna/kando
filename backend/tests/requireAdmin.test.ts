// requireAdmin ミドルウェアの単体テスト
import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { requireAdmin } from "../src/middleware/requireAdmin.js";
import { isAdmin } from "../src/services/usersService.js";

vi.mock("../src/services/usersService.js", () => ({ isAdmin: vi.fn() }));

/**
 * ミドルウェアを 1 回実行し、応答と `next` の呼ばれ方を返す。
 * @param userId - 認証済みユーザー ID。未認証は `undefined`
 */
async function run(userId: number | undefined) {
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  const next = vi.fn();
  await requireAdmin({ userId } as Request, res as unknown as Response, next);
  return { res, next };
}

describe("requireAdmin", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("管理者は次の処理へ進む", async () => {
    vi.mocked(isAdmin).mockResolvedValue(true);

    const { res, next } = await run(1);

    expect(isAdmin).toHaveBeenCalledWith(1);
    expect(next).toHaveBeenCalledExactlyOnceWith();
    expect(res.status).not.toHaveBeenCalled();
  });

  it("管理者でなければ 403 で止める", async () => {
    vi.mocked(isAdmin).mockResolvedValue(false);

    const { res, next } = await run(2);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it("未認証は DB を見ずに 401 で止める", async () => {
    const { res, next } = await run(undefined);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(isAdmin).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
  });

  it("権限の確認に失敗したら通さずにエラーを渡す", async () => {
    const error = new Error("db down");
    vi.mocked(isAdmin).mockRejectedValue(error);

    const { res, next } = await run(1);

    expect(next).toHaveBeenCalledExactlyOnceWith(error);
    expect(res.status).not.toHaveBeenCalled();
  });
});
