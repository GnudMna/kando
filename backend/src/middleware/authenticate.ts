import { Request, Response, NextFunction } from "express";
import { pool } from "../db.js";
import { isAuthConfigured, verifyAuthToken } from "../authToken.js";

/**
 * JWT 認証ミドルウェア。
 *
 * 1. `token` HttpOnly Cookie を優先して検証する。
 * 2. Cookie がない場合は Authorization: Bearer ヘッダーにフォールバックする。
 *
 * 有効なトークンが見つかった場合は、トークンのセッション ID が DB 上で有効
 * (該当ユーザーのもので、期限内)であることを確認してから
 * `req.userId` にユーザー ID を設定して `next()` を呼ぶ。
 * 署名が無効、セッションが失効済み、または未設定の場合は 401 を返す。
 *
 * @param req - Express リクエスト(検証成功時に `userId` が付与される)
 * @param res - Express レスポンス
 * @param next - 次のミドルウェアへ進むコールバック
 */
export async function authenticate(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  if (!isAuthConfigured()) {
    res.status(503).json({ error: "Authentication not configured" });
    return;
  }

  const verified = await verifyAuthToken(req);
  if (!verified) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const { userId, sessionId } = verified;

  const result = await pool.query(
    `SELECT 1 FROM user_sessions
     WHERE id = $1 AND user_id = $2 AND expires_at > NOW()`,
    [sessionId, userId],
  );
  if (result.rows.length === 0) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  req.userId = userId;
  next();
}
