import { pool } from "../db.js";
import { hashPassword, verifyPassword } from "../password.js";
import {
  ConflictError,
  ForbiddenError,
  HttpError,
  NotFoundError,
} from "../errors.js";
import { withTransaction } from "../transaction.js";
import { closeUserSubscribers } from "../changeEvents.js";
import type { Queryable } from "../repositories/rowsRepository.js";
import type { AdminUser, CurrentUser, UserRef } from "../types.js";
import {
  deleteAllExpiredSessions,
  deleteUserSessions,
  fetchAdminUsers,
  fetchCurrentUser,
  fetchPasswordHash,
  fetchUserRefs,
  insertUser,
  insertUserSession,
  isUniqueViolation,
  lockUserForSession,
  trimUserSessions,
  updatePasswordHash,
} from "../repositories/usersRepository.js";

/**
 * 全ユーザーの期限切れセッションを削除する。
 * @returns 削除した件数
 */
export async function purgeExpiredSessions(): Promise<number> {
  return deleteAllExpiredSessions(pool);
}

/**
 * ユーザーのセッションを 1 件作る。
 * ユーザー行をロックしたうえで「追加 → 上限超過削除」を
 * 1 トランザクションで行い、同じユーザーの同時ログインでも上限を保つ。
 * @param userId - ユーザー ID
 * @param sessionId - セッション ID (JWT の jti)
 * @param expiryMs - 有効期間 (ミリ秒)
 * @param maxSessions - 1 ユーザーあたりのセッション数の上限
 */
export async function createSession(
  userId: number,
  sessionId: string,
  expiryMs: number,
  maxSessions: number,
): Promise<void> {
  await withTransaction(async (client) => {
    await lockUserForSession(client, userId);
    await insertUserSession(client, userId, sessionId, expiryMs);
    await trimUserSessions(client, userId, maxSessions);
  });
}

/**
 * ログイン中のユーザーを取得する。
 * @param userId - ユーザー ID
 * @returns ユーザー
 * @throws NotFoundError ユーザーが削除済みの場合
 */
export async function getCurrentUser(userId: number): Promise<CurrentUser> {
  const user = await fetchCurrentUser(pool, userId);
  if (!user) throw new NotFoundError("User not found");
  return user;
}

/**
 * ユーザーが管理者かを返す。毎回 DB を見るので、権限を外した直後から効く。
 * @param userId - ユーザー ID
 * @returns 管理者なら `true`
 */
export async function isAdmin(userId: number): Promise<boolean> {
  const user = await fetchCurrentUser(pool, userId);
  return user?.is_admin === true;
}

/**
 * 共有相手の選択に使う、全ユーザーの ID とユーザー名を返す。
 * @returns ユーザー一覧 (ユーザー名順)
 */
export function listUserRefs(): Promise<UserRef[]> {
  return fetchUserRefs(pool);
}

/**
 * 自分のパスワードを変える。ほかの端末のセッションは失効させ、今の端末は残す。
 * @param userId - ユーザー ID
 * @param sessionId - 今の端末のセッション ID
 * @param currentPassword - 現在のパスワード
 * @param newPassword - 新しいパスワード
 * @throws HttpError 400 現在のパスワードが違う場合
 */
export async function changeOwnPassword(
  userId: number,
  sessionId: string,
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  const currentHash = await fetchPasswordHash(pool, userId);
  if (!currentHash || !(await verifyPassword(currentPassword, currentHash))) {
    throw new HttpError(400, "現在のパスワードが正しくありません");
  }
  const newHash = await hashPassword(newPassword);
  await withTransaction(async (client) => {
    await updatePasswordHash(client, userId, newHash);
    await deleteUserSessions(client, userId, sessionId);
  });
  closeUserSubscribers(userId, sessionId);
}

/**
 * 管理画面用に全ユーザーを返す。
 * @returns ユーザー一覧 (作成順)
 */
export function listAdminUsers(): Promise<AdminUser[]> {
  return fetchAdminUsers(pool);
}

/**
 * ユーザーを作成する。
 * @param username - ユーザー名 (前後の空白は除く)
 * @param password - 初期パスワード
 * @param isAdminUser - 管理者にするか
 * @returns 作成したユーザー
 * @throws ConflictError ユーザー名が使われている場合
 */
export async function createUser(
  username: string,
  password: string,
  isAdminUser: boolean,
): Promise<AdminUser> {
  const passwordHash = await hashPassword(password);
  try {
    return await insertUser(pool, username.trim(), passwordHash, isAdminUser);
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new ConflictError("このユーザー名は既に使用されています");
    }
    throw err;
  }
}

/**
 * ユーザーのパスワードを再設定し、そのユーザーのセッションを失効させる。
 * 管理者が自分を再設定した場合は、今の端末のセッションだけ残す。
 * @param targetId - 対象ユーザー ID
 * @param password - 新しいパスワード
 * @param actorId - 操作した管理者の ID
 * @param actorSessionId - 操作した管理者のセッション ID
 * @throws NotFoundError ユーザーがいない場合
 */
export async function resetPassword(
  targetId: number,
  password: string,
  actorId: number,
  actorSessionId: string,
): Promise<void> {
  const passwordHash = await hashPassword(password);
  await withTransaction(async (client) => {
    if (!(await updatePasswordHash(client, targetId, passwordHash))) {
      throw new NotFoundError("User not found");
    }
    await deleteUserSessions(
      client,
      targetId,
      targetId === actorId ? actorSessionId : undefined,
    );
  });
  closeUserSubscribers(
    targetId,
    targetId === actorId ? actorSessionId : undefined,
  );
}

/**
 * 管理者の行を id 順にすべてロックし、その ID を返す。
 * 管理者の増減を伴う操作 (権限の変更・ユーザーの削除) は、必ず最初にこれを呼んで直列化する。
 * 順序を固定するのは、同時に実行した操作どうしのデッドロックを防ぐため。
 * @param client - トランザクション内のクライアント
 * @returns 管理者のユーザー ID (昇順)
 */
async function lockAdmins(client: Queryable): Promise<number[]> {
  const result = await client.query<{ id: number }>(
    "SELECT id FROM users WHERE is_admin ORDER BY id FOR UPDATE",
  );
  return result.rows.map((row) => row.id);
}

/**
 * 管理者権限を付与・解除する。最後の管理者からは外せない。
 * 権限の確認 (`requireAdmin`) はトランザクションの外で行われるため、確認後に権限を外された
 * 実行者が操作を続けられないよう、トランザクション内でも実行者が管理者であることを確かめる。
 * @param targetId - 対象ユーザー ID
 * @param isAdminUser - 管理者にするか
 * @param actorId - 操作した管理者の ID
 * @returns 更新後のユーザー
 * @throws ForbiddenError 実行者がすでに管理者でない場合
 * @throws NotFoundError ユーザーがいない場合
 * @throws ConflictError 最後の管理者から外そうとした場合
 */
export async function setUserAdmin(
  targetId: number,
  isAdminUser: boolean,
  actorId: number,
): Promise<AdminUser> {
  return withTransaction(async (client) => {
    const admins = await lockAdmins(client);
    if (!admins.includes(actorId)) {
      throw new ForbiddenError("管理者だけが利用できます");
    }
    const result = await client.query<AdminUser>(
      `UPDATE users SET is_admin = $1 WHERE id = $2
       RETURNING id, username, is_admin, created_at`,
      [isAdminUser, targetId],
    );
    const user = result.rows[0];
    if (!user) throw new NotFoundError("User not found");
    const remaining = admins.filter(
      (id) => id !== targetId || isAdminUser,
    ).length;
    if (remaining === 0) {
      throw new ConflictError("最後の管理者の権限は外せません");
    }
    return user;
  });
}

/**
 * ユーザーを削除する。削除するユーザーが所有する行は、操作した管理者の所有に移す
 * (共有メンバーのデータを消さないため)。メモ・セッション・共有メンバーとしての参加は削除される。
 * 管理者の行をロックしたうえで、実行者がまだ管理者であることを確かめる。実行者は削除対象と
 * 別のユーザーなので、確認が通れば削除後も管理者が 1 人以上残る。
 * @param targetId - 削除するユーザー ID
 * @param actorId - 操作した管理者の ID
 * @throws HttpError 400 自分自身を削除しようとした場合
 * @throws ForbiddenError 実行者がすでに管理者でない場合
 * @throws NotFoundError ユーザーがいない場合
 */
export async function deleteUser(
  targetId: number,
  actorId: number,
): Promise<void> {
  if (targetId === actorId) {
    throw new HttpError(400, "自分自身は削除できません");
  }
  await withTransaction(async (client) => {
    const admins = await lockAdmins(client);
    if (!admins.includes(actorId)) {
      throw new ForbiddenError("管理者だけが利用できます");
    }
    const target = await client.query(
      "SELECT id FROM users WHERE id = $1 FOR UPDATE",
      [targetId],
    );
    if (target.rows.length === 0) throw new NotFoundError("User not found");

    // 移す行で管理者がメンバーになっていれば、所有者になるのでメンバーからは外す
    await client.query(
      `DELETE FROM row_members
       WHERE user_id = $1 AND row_id IN (SELECT id FROM rows WHERE user_id = $2)`,
      [actorId, targetId],
    );
    await client.query("UPDATE rows SET user_id = $1 WHERE user_id = $2", [
      actorId,
      targetId,
    ]);
    await client.query("DELETE FROM users WHERE id = $1", [targetId]);
  });
  closeUserSubscribers(targetId);
}
