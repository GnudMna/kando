import { Request, Response, NextFunction } from "express";
import { pool } from "../db.js";
import {
  authCookieOptions,
  isAuthConfigured,
  SESSION_MAX_LIFETIME_MS,
  signAuthToken,
  TOKEN_EXPIRY_MS,
  TOKEN_RENEW_THRESHOLD_MS,
  verifyAuthToken,
} from "../authToken.js";

/**
 * JWT 認証ミドルウェア。
 *
 * 1. `token` HttpOnly Cookie を優先して検証する。
 * 2. Cookie がない場合は Authorization: Bearer ヘッダーにフォールバックする。
 *
 * 有効なトークンが見つかった場合は、トークンのセッション ID が DB 上で有効
 * (該当ユーザーのもので、期限内)であることを確認してから
 * `req.userId` にユーザー ID、`req.sessionId` にセッション ID を設定して `next()` を呼ぶ。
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

  const expiresAt = await findSessionExpiry(userId, sessionId);
  if (!expiresAt) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  // Cookie で認証した端末は、残り期限が短いときだけ延長する(Bearer は新しいトークンを渡せないため対象外)
  if (
    req.cookies?.token &&
    expiresAt.getTime() - Date.now() < TOKEN_RENEW_THRESHOLD_MS
  ) {
    await renewSession(res, userId, sessionId);
  }

  req.userId = userId;
  req.sessionId = sessionId;
  next();
}

/**
 * セッションが DB 上で有効 (該当ユーザーのもので、期限内) かを返す。
 * 長く開いたままの SSE 接続で、ログアウト・期限切れを検出するためにも使う。
 * @param userId - ユーザー ID
 * @param sessionId - セッション ID (JWT の jti)
 * @returns 有効なら `true`
 */
export async function isSessionActive(
  userId: number,
  sessionId: string,
): Promise<boolean> {
  return (await findSessionExpiry(userId, sessionId)) !== null;
}

/**
 * 有効なセッションの期限を返す。
 * @param userId - ユーザー ID
 * @param sessionId - セッション ID (JWT の jti)
 * @returns 期限。セッションがない・期限切れなら `null`
 */
async function findSessionExpiry(
  userId: number,
  sessionId: string,
): Promise<Date | null> {
  const result = await pool.query<{ expires_at: Date }>(
    `SELECT expires_at FROM user_sessions
     WHERE id = $1 AND user_id = $2 AND expires_at > NOW()`,
    [sessionId, userId],
  );
  if (result.rows.length === 0) return null;
  return new Date(result.rows[0].expires_at);
}

/**
 * セッションの期限を延ばし、新しい JWT を Cookie に設定する。
 * 並行リクエストが同時に延長しても結果は同じになる。
 * @param res - Cookie を設定する Express レスポンス
 * @param userId - ユーザー ID
 * @param sessionId - 延長するセッション ID
 */
async function renewSession(
  res: Response,
  userId: number,
  sessionId: string,
): Promise<void> {
  const result = await pool.query(
    `UPDATE user_sessions
     SET expires_at = LEAST(
       NOW() + ($3 * INTERVAL '1 millisecond'),
       created_at + ($4 * INTERVAL '1 millisecond')
     )
     WHERE id = $1 AND user_id = $2 AND expires_at > NOW()
       AND expires_at < LEAST(
         NOW() + ($3 * INTERVAL '1 millisecond'),
         created_at + ($4 * INTERVAL '1 millisecond')
       )`,
    [sessionId, userId, TOKEN_EXPIRY_MS, SESSION_MAX_LIFETIME_MS],
  );
  if (result.rowCount === 0) return;
  const token = await signAuthToken(userId, sessionId);
  res.cookie("token", token, authCookieOptions(TOKEN_EXPIRY_MS));
}
