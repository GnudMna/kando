import type { NextFunction, Request, Response } from "express";
import { isAdmin } from "../services/usersService.js";

/**
 * 管理者だけを通すミドルウェア。`authenticate` のあとに登録する。
 * 権限は毎回 DB で確かめるので、管理者から外された直後から拒否される。
 * @param req - Express リクエスト
 * @param res - Express レスポンス
 * @param next - 次のミドルウェアへ進むコールバック
 */
export async function requireAdmin(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const userId = req.userId;
  if (userId === undefined) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  try {
    if (!(await isAdmin(userId))) {
      res.status(403).json({ error: "管理者だけが利用できます" });
      return;
    }
  } catch (err) {
    next(err);
    return;
  }
  next();
}
