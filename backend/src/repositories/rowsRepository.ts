import type { Pool, PoolClient } from "pg";
import type { RowPermission } from "@kando/types";
import type { RowMembers, RowRecord, UserRef } from "../types.js";
import type { PositionSlot } from "../utils/positionSlot.js";

/** Pool または PoolClient の両方を受け付けるユニオン型。トランザクション外・内の両方で利用できる。 */
export type Queryable = Pool | PoolClient;

/**
 * ユーザーから見た行の表示順を返す SQL の式。並べ替えていない行は `rows.position` を使う。
 * 行の別名 `r` を前提とする。
 * @param userParam - 見る人のユーザー ID のプレースホルダー
 * @returns SQL の式
 */
export function rowPositionSql(userParam: string): string {
  return `COALESCE((SELECT rp.position FROM row_positions rp WHERE rp.row_id = r.id AND rp.user_id = ${userParam}), r.position)`;
}

/**
 * 行の所有者と共有の状態を返す SELECT 列。行の別名 `r` を前提とする。
 * `RowRecord` の `user_id`・`owner_username`・`member_count`・`permission` に対応する。
 * @param permissionSql - 取得するユーザーの権限を返す SQL の式
 * @returns SELECT 列
 */
function sharingColumns(permissionSql: string): string {
  return `r.user_id,
  (SELECT u.username FROM users u WHERE u.id = r.user_id) AS owner_username,
  (SELECT COUNT(*)::int FROM row_members rm WHERE rm.row_id = r.id) AS member_count,
  ${permissionSql} AS permission`;
}

/**
 * ユーザーが閲覧する行の共有の状態を返す SELECT 列。
 * @param userParam - 見る人のユーザー ID のプレースホルダー
 * @returns SELECT 列
 */
export function rowSharingColumns(userParam: string): string {
  return sharingColumns(
    `(SELECT ra.permission FROM row_access ra WHERE ra.row_id = r.id AND ra.user_id = ${userParam})`,
  );
}

/** 所有者だけが行う作成・更新の結果に使う列。作成直後の行は `row_access` にまだ見えないため固定値にする */
const OWNER_SHARING_COLUMNS = sharingColumns("'edit'");

/**
 * 行を DB に挿入して新規レコードを返す。
 * @param client - クエリ実行クライアント
 * @param title - 行タイトル
 * @param position - 表示順
 * @param userId - 所有者ユーザー ID
 * @returns 挿入された行レコード
 */
export async function insertRow(
  client: Queryable,
  title: string,
  position: number,
  userId: number,
): Promise<RowRecord> {
  const result = await client.query<RowRecord>(
    `WITH r AS (
       INSERT INTO rows (title, position, user_id) VALUES ($1, $2, $3) RETURNING *
     )
     SELECT r.id, r.title, r.position, ${OWNER_SHARING_COLUMNS} FROM r`,
    [title, position, userId],
  );
  return result.rows[0];
}

/**
 * 行タイトルを更新して更新後レコードを返す。所有者だけが更新できる。
 * @param client - クエリ実行クライアント
 * @param id - 行 ID
 * @param title - 新しいタイトル
 * @param userId - 所有者ユーザー ID。権限確認に使用
 * @returns 更新後の行レコード。対象が見つからない・所有者でない場合は `null`
 */
export async function updateRowTitle(
  client: Queryable,
  id: number,
  title: string,
  userId: number,
): Promise<RowRecord | null> {
  const result = await client.query<RowRecord>(
    `WITH r AS (
       UPDATE rows SET title = $1 WHERE id = $2 AND user_id = $3 RETURNING *
     )
     SELECT r.id, r.title, ${rowPositionSql("$3")} AS position, ${OWNER_SHARING_COLUMNS} FROM r`,
    [title, id, userId],
  );
  return result.rows[0] ?? null;
}

/**
 * 行を DB から削除する。配下カラム・タスクも CASCADE で削除される。所有者だけが削除できる。
 * @param client - クエリ実行クライアント
 * @param id - 行 ID
 * @param userId - 所有者ユーザー ID。権限確認に使用
 * @returns 削除に成功した場合は `true`、対象が見つからない・所有者でない場合は `false`
 */
export async function deleteRow(
  client: Queryable,
  id: number,
  userId: number,
): Promise<boolean> {
  const result = await client.query(
    "DELETE FROM rows WHERE id = $1 AND user_id = $2",
    [id, userId],
  );
  return (result.rowCount ?? 0) > 0;
}

/**
 * 行に対するユーザーの立場を返す。
 * @param client - クエリ実行クライアント
 * @param rowId - 行 ID
 * @param userId - ユーザー ID
 * @param options.forUpdate - `true` のとき行を `FOR UPDATE` でロックする
 * @returns 所有者なら `"owner"`、共有メンバーなら `"member"`、アクセスできない・行がない場合は `null`
 */
export async function fetchRowRole(
  client: Queryable,
  rowId: number,
  userId: number,
  options?: { forUpdate?: boolean },
): Promise<"owner" | "member" | null> {
  const lock = options?.forUpdate ? " FOR UPDATE OF r" : "";
  const result = await client.query<{ is_owner: boolean }>(
    `SELECT r.user_id = $2 AS is_owner FROM rows r
     WHERE r.id = $1
       AND r.id IN (SELECT row_id FROM row_access WHERE user_id = $2)${lock}`,
    [rowId, userId],
  );
  const row = result.rows[0];
  if (!row) return null;
  return row.is_owner ? "owner" : "member";
}

/**
 * 行の所有者と共有メンバーを取得する。
 * @param client - クエリ実行クライアント
 * @param rowId - 行 ID
 * @returns 所有者とメンバー (ユーザー名順)
 */
export async function fetchRowMembers(
  client: Queryable,
  rowId: number,
): Promise<RowMembers> {
  const ownerResult = await client.query<UserRef>(
    `SELECT u.id, u.username FROM rows r
     JOIN users u ON u.id = r.user_id
     WHERE r.id = $1`,
    [rowId],
  );
  const membersResult = await client.query<RowMembers["members"][number]>(
    `SELECT u.id, u.username, rm.permission FROM row_members rm
     JOIN users u ON u.id = rm.user_id
     WHERE rm.row_id = $1
     ORDER BY u.username ASC, u.id ASC`,
    [rowId],
  );
  return { owner: ownerResult.rows[0] ?? null, members: membersResult.rows };
}

/**
 * 行に共有メンバーを追加する。すでにメンバーなら何もしない。
 * @param client - クエリ実行クライアント
 * @param rowId - 行 ID
 * @param userId - 追加するユーザー ID
 */
export async function insertRowMember(
  client: Queryable,
  rowId: number,
  userId: number,
): Promise<void> {
  await client.query(
    `INSERT INTO row_members (row_id, user_id) VALUES ($1, $2)
     ON CONFLICT DO NOTHING`,
    [rowId, userId],
  );
}

/**
 * 共有メンバーの権限を変える。
 * @param client - クエリ実行クライアント
 * @param rowId - 行 ID
 * @param userId - 対象のメンバーのユーザー ID
 * @param permission - 新しい権限
 * @returns 変えた場合は `true`、メンバーでなかった場合は `false`
 */
export async function updateRowMemberPermission(
  client: Queryable,
  rowId: number,
  userId: number,
  permission: RowPermission,
): Promise<boolean> {
  const result = await client.query(
    "UPDATE row_members SET permission = $1 WHERE row_id = $2 AND user_id = $3",
    [permission, rowId, userId],
  );
  return (result.rowCount ?? 0) > 0;
}

/**
 * 行から共有メンバーを外す。
 * @param client - クエリ実行クライアント
 * @param rowId - 行 ID
 * @param userId - 外すユーザー ID
 * @returns 外した場合は `true`、メンバーでなかった場合は `false`
 */
export async function deleteRowMember(
  client: Queryable,
  rowId: number,
  userId: number,
): Promise<boolean> {
  const result = await client.query(
    "DELETE FROM row_members WHERE row_id = $1 AND user_id = $2",
    [rowId, userId],
  );
  return (result.rowCount ?? 0) > 0;
}

/**
 * ユーザーの並べ替えを直列化するため、ユーザーをロックする。
 * 参照元の行を追加する処理 (外部キーの `KEY SHARE` ロック) は妨げない。
 * @param client - トランザクション内のクライアント
 * @param userId - ユーザー ID
 */
export async function lockUserRowOrder(
  client: Queryable,
  userId: number,
): Promise<void> {
  await client.query("SELECT id FROM users WHERE id = $1 FOR NO KEY UPDATE", [
    userId,
  ]);
}

/**
 * ユーザーが閲覧できる全行の表示順を取得し、行が削除されないようにロックする。
 * @param client - トランザクション内のクライアント
 * @param userId - ユーザー ID
 * @returns 行 ID と、ユーザーから見た表示順
 */
export async function fetchRowPositionsForUpdate(
  client: Queryable,
  userId: number,
): Promise<PositionSlot[]> {
  const result = await client.query<PositionSlot>(
    `SELECT r.id, ${rowPositionSql("$1")} AS position FROM rows r
     WHERE r.id IN (SELECT row_id FROM row_access WHERE user_id = $1)
     ORDER BY r.id
     FOR KEY SHARE OF r`,
    [userId],
  );
  return result.rows;
}

/**
 * ユーザーごとの行の表示順を保存する。
 * @param client - トランザクション内のクライアント
 * @param userId - ユーザー ID
 * @param slots - 行 ID と表示順
 */
export async function upsertRowPositions(
  client: Queryable,
  userId: number,
  slots: PositionSlot[],
): Promise<void> {
  await client.query(
    `INSERT INTO row_positions (user_id, row_id, position)
     SELECT $1, data.id, data.position
     FROM unnest($2::int[], $3::float8[]) AS data(id, position)
     ON CONFLICT (user_id, row_id) DO UPDATE SET position = EXCLUDED.position`,
    [userId, slots.map((slot) => slot.id), slots.map((slot) => slot.position)],
  );
}
