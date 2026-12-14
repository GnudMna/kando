import type { AdminUser, CurrentUser, UserRef } from "../types.js";
import type { Queryable } from "./rowsRepository.js";

/**
 * ユーザー名の一意制約違反 (PostgreSQL の 23505) かを判定する。
 * @param err - 捕捉したエラー
 * @returns 一意制約違反なら `true`
 */
export function isUniqueViolation(err: unknown): boolean {
  return (
    err != null &&
    typeof err === "object" &&
    "code" in err &&
    (err as { code: unknown }).code === "23505"
  );
}

/**
 * ユーザーを 1 件取得する。
 * @param client - クエリ実行クライアント
 * @param userId - ユーザー ID
 * @returns ユーザー。存在しなければ `null`
 */
export async function fetchCurrentUser(
  client: Queryable,
  userId: number,
): Promise<CurrentUser | null> {
  const result = await client.query<CurrentUser>(
    "SELECT id, username, is_admin FROM users WHERE id = $1",
    [userId],
  );
  return result.rows[0] ?? null;
}

/**
 * ユーザー名からユーザーを取得する。大文字小文字は区別しない。
 * @param client - クエリ実行クライアント
 * @param username - ユーザー名 (前後の空白は除いておく)
 * @returns ユーザー。存在しなければ `null`
 */
export async function fetchUserByUsername(
  client: Queryable,
  username: string,
): Promise<UserRef | null> {
  const result = await client.query<UserRef>(
    "SELECT id, username FROM users WHERE lower(username) = lower($1)",
    [username],
  );
  return result.rows[0] ?? null;
}

/**
 * 全ユーザーの ID とユーザー名をユーザー名順で取得する。共有相手の選択に使う。
 * @param client - クエリ実行クライアント
 * @returns ユーザー一覧
 */
export async function fetchUserRefs(client: Queryable): Promise<UserRef[]> {
  const result = await client.query<UserRef>(
    "SELECT id, username FROM users ORDER BY username ASC, id ASC",
  );
  return result.rows;
}

/**
 * 管理画面用に全ユーザーを作成順で取得する。
 * @param client - クエリ実行クライアント
 * @returns ユーザー一覧
 */
export async function fetchAdminUsers(client: Queryable): Promise<AdminUser[]> {
  const result = await client.query<AdminUser>(
    "SELECT id, username, is_admin, created_at FROM users ORDER BY id ASC",
  );
  return result.rows;
}

/**
 * ユーザーを作成する。
 * @param client - クエリ実行クライアント
 * @param username - ユーザー名 (前後の空白は除いておく)
 * @param passwordHash - bcrypt ハッシュ
 * @param isAdmin - 管理者にするか
 * @returns 作成したユーザー
 * @throws pg のエラー。ユーザー名の重複は {@link isUniqueViolation} で判定できる
 */
export async function insertUser(
  client: Queryable,
  username: string,
  passwordHash: string,
  isAdmin: boolean,
): Promise<AdminUser> {
  const result = await client.query<AdminUser>(
    `INSERT INTO users (username, password_hash, is_admin) VALUES ($1, $2, $3)
     RETURNING id, username, is_admin, created_at`,
    [username, passwordHash, isAdmin],
  );
  return result.rows[0];
}

/**
 * パスワードハッシュを取得する。
 * @param client - クエリ実行クライアント
 * @param userId - ユーザー ID
 * @returns ハッシュ。ユーザーが存在しなければ `null`
 */
export async function fetchPasswordHash(
  client: Queryable,
  userId: number,
): Promise<string | null> {
  const result = await client.query<{ password_hash: string }>(
    "SELECT password_hash FROM users WHERE id = $1",
    [userId],
  );
  return result.rows[0]?.password_hash ?? null;
}

/**
 * パスワードハッシュを更新する。
 * @param client - クエリ実行クライアント
 * @param userId - ユーザー ID
 * @param passwordHash - 新しい bcrypt ハッシュ
 * @returns 更新した場合は `true`、ユーザーが存在しない場合は `false`
 */
export async function updatePasswordHash(
  client: Queryable,
  userId: number,
  passwordHash: string,
): Promise<boolean> {
  const result = await client.query(
    "UPDATE users SET password_hash = $1 WHERE id = $2",
    [passwordHash, userId],
  );
  return (result.rowCount ?? 0) > 0;
}

/**
 * ユーザーのセッション作成を直列化するため、ユーザー行をロックする。
 * 同じユーザーの同時ログインが、上限の判定を同じ状態から行わないようにする。
 * @param client - トランザクション内のクライアント
 * @param userId - ユーザー ID
 */
export async function lockUserForSession(
  client: Queryable,
  userId: number,
): Promise<void> {
  await client.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [userId]);
}

/**
 * 全ユーザーの期限切れセッションを削除する (定期処理用)。
 * @param client - クエリ実行クライアント
 * @returns 削除した件数
 */
export async function deleteAllExpiredSessions(
  client: Queryable,
): Promise<number> {
  const result = await client.query(
    "DELETE FROM user_sessions WHERE expires_at <= NOW()",
  );
  return result.rowCount ?? 0;
}

/**
 * セッションを 1 件追加する。
 * @param client - クエリ実行クライアント
 * @param userId - ユーザー ID
 * @param sessionId - セッション ID (JWT の jti)
 * @param expiryMs - 有効期間 (ミリ秒)
 */
export async function insertUserSession(
  client: Queryable,
  userId: number,
  sessionId: string,
  expiryMs: number,
): Promise<void> {
  await client.query(
    `INSERT INTO user_sessions (id, user_id, expires_at)
     VALUES ($1, $2, NOW() + ($3 * INTERVAL '1 millisecond'))`,
    [sessionId, userId, expiryMs],
  );
}

/**
 * 上限を超えた分のセッションを、期限の近い(古い)ものから削除する。
 * @param client - クエリ実行クライアント
 * @param userId - ユーザー ID
 * @param maxSessions - 残すセッション数の上限
 */
export async function trimUserSessions(
  client: Queryable,
  userId: number,
  maxSessions: number,
): Promise<void> {
  await client.query(
    `DELETE FROM user_sessions
     WHERE user_id = $1 AND id NOT IN (
       SELECT id FROM user_sessions WHERE user_id = $1
       ORDER BY expires_at DESC, created_at DESC LIMIT $2
     )`,
    [userId, maxSessions],
  );
}

/**
 * ユーザーのセッションを削除する (ログイン中の端末を強制的にログアウトさせる)。
 * @param client - クエリ実行クライアント
 * @param userId - ユーザー ID
 * @param exceptSessionId - 残すセッションの ID。省略時はすべて削除する
 */
export async function deleteUserSessions(
  client: Queryable,
  userId: number,
  exceptSessionId?: string,
): Promise<void> {
  if (exceptSessionId === undefined) {
    await client.query("DELETE FROM user_sessions WHERE user_id = $1", [
      userId,
    ]);
    return;
  }
  await client.query(
    "DELETE FROM user_sessions WHERE user_id = $1 AND id <> $2",
    [userId, exceptSessionId],
  );
}
