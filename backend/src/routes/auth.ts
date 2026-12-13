import { randomUUID } from "node:crypto";
import { Router } from "express";
import { pool } from "../db.js";
import { withTransaction } from "../transaction.js";
import { HttpError, ConflictError } from "../errors.js";
import { validateBody } from "../middleware/validate.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import {
  changePasswordBodySchema,
  loginBodySchema,
  registerBodySchema,
} from "@kando/types/validation";
import { authenticate } from "../middleware/authenticate.js";
import {
  authCookieOptions,
  isAuthConfigured,
  MAX_SESSIONS_PER_USER,
  signAuthToken,
  TOKEN_EXPIRY_MS,
  verifyAuthToken,
} from "../authToken.js";
import { isUniqueViolation } from "../repositories/usersRepository.js";
import { changeOwnPassword, getCurrentUser } from "../services/usersService.js";
import { DUMMY_HASH, hashPassword, verifyPassword } from "../password.js";

const router = Router();
/**
 * この端末用のセッションを作り、JWT を署名して HttpOnly Cookie としてレスポンスにセットする。
 * 期限切れのセッション行は、ここでまとめて削除する。
 * @param res - Cookie を設定する Express レスポンス
 * @param userId - JWT の subject となるユーザー ID
 * @returns Cookie 設定完了時に解決される Promise
 */
async function startSession(
  res: import("express").Response,
  userId: number,
): Promise<void> {
  const sessionId = randomUUID();
  await pool.query("DELETE FROM user_sessions WHERE expires_at <= NOW()");
  await pool.query(
    `INSERT INTO user_sessions (id, user_id, expires_at)
     VALUES ($1, $2, NOW() + ($3 * INTERVAL '1 millisecond'))`,
    [sessionId, userId, TOKEN_EXPIRY_MS],
  );
  // 上限を超えた分は、期限の近い(古い)ものから削除する
  await pool.query(
    `DELETE FROM user_sessions
     WHERE user_id = $1 AND id NOT IN (
       SELECT id FROM user_sessions WHERE user_id = $1
       ORDER BY expires_at DESC, created_at DESC LIMIT $2
     )`,
    [userId, MAX_SESSIONS_PER_USER],
  );
  const token = await signAuthToken(userId, sessionId);
  res.cookie("token", token, authCookieOptions(TOKEN_EXPIRY_MS));
}

/**
 * 認証 Cookie を削除する。
 * @param res - Cookie を消す Express レスポンス
 */
function clearAuthCookie(res: import("express").Response): void {
  res.clearCookie("token", authCookieOptions());
}

/**
 * GET /api/auth/status
 * ユーザーが1人以上登録されているかを返す(認証不要)。
 * フロントエンドが初期セットアップ画面かログイン画面かを判定するために使用する。
 */
router.get(
  "/status",
  asyncHandler(async (_req, res) => {
    const result = await pool.query<{ count: string }>(
      "SELECT COUNT(*) FROM users",
    );
    const hasUsers = parseInt(result.rows[0].count, 10) > 0;
    res.json({ hasUsers });
  }),
);

/**
 * POST /api/auth/register
 * ユーザーが未登録のときだけアカウントを作り、JWT を返す。初回のユーザーは管理者になる。
 * 2 人目以降は管理者が `POST /api/admin/users` で作る。
 * セットアップ前から残っている所有者なしの行は、この初回登録だけに割り当てる。
 */
router.post(
  "/register",
  validateBody(registerBodySchema),
  asyncHandler(async (req, res) => {
    if (!isAuthConfigured()) {
      res.status(503).json({ error: "Authentication not configured" });
      return;
    }

    const { username: rawUsername, password } = req.body as {
      username: string;
      password: string;
    };
    // 自動入力などで混入する前後の空白でログインできなくならないよう除く
    const username = rawUsername.trim();

    const passwordHash = await hashPassword(password);
    const userId = await withTransaction(async (client) => {
      // 同時の初回登録を直列化し、二人目が孤立行を受け取らないようにする
      await client.query("LOCK TABLE users IN EXCLUSIVE MODE");

      const countResult = await client.query<{ count: string }>(
        "SELECT COUNT(*) FROM users",
      );
      if (parseInt(countResult.rows[0].count, 10) > 0) {
        throw new HttpError(
          403,
          "ユーザー登録は初回セットアップ時のみ可能です",
        );
      }

      let createdUserId: number;
      try {
        const userResult = await client.query<{ id: number }>(
          "INSERT INTO users (username, password_hash, is_admin) VALUES ($1, $2, true) RETURNING id",
          [username, passwordHash],
        );
        createdUserId = userResult.rows[0].id;
      } catch (err: unknown) {
        // ユニーク制約違反(重複ユーザー名)
        if (isUniqueViolation(err)) {
          throw new ConflictError("このユーザー名は既に使用されています");
        }
        throw err;
      }

      // 初回ユーザーにだけ、セットアップ前の所有者なし行を渡す
      await client.query("UPDATE rows SET user_id = $1 WHERE user_id IS NULL", [
        createdUserId,
      ]);
      return createdUserId;
    });

    await startSession(res, userId);
    res.status(201).json({ ok: true });
  }),
);

/**
 * POST /api/auth/login
 * ユーザー名とパスワードを検証し、有効な場合は JWT を返す。
 */
router.post(
  "/login",
  validateBody(loginBodySchema),
  asyncHandler(async (req, res) => {
    if (!isAuthConfigured()) {
      res.status(503).json({ error: "Authentication not configured" });
      return;
    }

    const { username: rawUsername, password } = req.body as {
      username: string;
      password: string;
    };
    // 自動入力などで混入する前後の空白でログインできなくならないよう除く
    const username = rawUsername.trim();

    const result = await pool.query<{
      id: number;
      password_hash: string;
    }>("SELECT id, password_hash FROM users WHERE username = $1", [username]);

    const user = result.rows[0];
    // ユーザーが存在しない場合もダミーハッシュで比較し、タイミング攻撃を防ぐ
    const hashToCheck = user?.password_hash ?? (await DUMMY_HASH);
    const valid = await verifyPassword(password, hashToCheck);

    if (!user || !valid) {
      res
        .status(401)
        .json({ error: "ユーザー名またはパスワードが正しくありません" });
      return;
    }

    await startSession(res, user.id);
    res.json({ ok: true });
  }),
);

/**
 * POST /api/auth/logout
 * 提示された JWT のセッションだけを削除し、Cookie を削除する。
 * 削除したセッションのトークンは期限前でも以降の API で拒否される。
 * 同じユーザーのほかの端末のセッションは維持される。
 */
router.post(
  "/logout",
  asyncHandler(async (req, res) => {
    const verified = await verifyAuthToken(req);
    if (verified) {
      await pool.query(
        "DELETE FROM user_sessions WHERE id = $1 AND user_id = $2",
        [verified.sessionId, verified.userId],
      );
    }

    clearAuthCookie(res);
    res.json({ ok: true });
  }),
);

/**
 * GET /api/auth/verify
 * Cookie の JWT を検証し、認証済みなら 200 を返す。
 * フロントエンドの初期表示時に認証状態を確認するために使用する。
 */
router.get("/verify", authenticate, (_req, res) => {
  res.json({ ok: true });
});

/**
 * GET /api/auth/me
 * ログイン中のユーザー (ID・ユーザー名・管理者か) を返す。
 */
router.get(
  "/me",
  authenticate,
  asyncHandler(async (req, res) => {
    res.json(await getCurrentUser(req.userId!));
  }),
);

/**
 * PUT /api/auth/password
 * 現在のパスワードを確かめてから自分のパスワードを変える。
 * ほかの端末のセッションは失効し、今の端末はログインしたまま残る。
 */
router.put(
  "/password",
  authenticate,
  validateBody(changePasswordBodySchema),
  asyncHandler(async (req, res) => {
    const { current_password, new_password } = req.body as {
      current_password: string;
      new_password: string;
    };
    await changeOwnPassword(
      req.userId!,
      req.sessionId!,
      current_password,
      new_password,
    );
    res.json({ ok: true });
  }),
);

/** 認証 API(登録・ログイン・ステータス確認・パスワード変更)の Express ルーター。 */
export default router;
