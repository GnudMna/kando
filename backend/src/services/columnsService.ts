import { assertNotForbidden } from "./rowPermission.js";
import { pool } from "../db.js";
import { withTransaction } from "../transaction.js";
import type { DbColumn } from "../types.js";
import type { PositionSlot } from "../utils/positionSlot.js";
import {
  createColumn as createColumnQuery,
  deleteColumn as deleteColumnQuery,
  moveColumn as moveColumnQuery,
  updateColumnTitle as updateColumnTitleQuery,
} from "../repositories/columnsRepository.js";

/**
 * カラムを作成する。親行の所有権を確認し、同一行のカラムをロックして position を採番する。
 * @param title - カラムタイトル
 * @param position - 表示順
 * @param row_id - 所属行 ID
 * @param userId - リクエストユーザー ID(所有権確認に使用)
 * @returns 作成されたカラムレコードと振り直された他カラムの position。所有者の行が見つからない場合は `null`
 */
export async function createColumn(
  title: string,
  position: number,
  row_id: number,
  userId: number,
): Promise<{ column: DbColumn; rebalanced: PositionSlot[] } | null> {
  return withTransaction(async (client) => {
    const created = await createColumnQuery(
      client,
      title.trim(),
      position,
      row_id,
      userId,
    );
    if (!created) await assertNotForbidden(client, "row", row_id, userId);
    return created;
  });
}

/**
 * カラムタイトルを更新する。
 * @param id - カラム ID
 * @param title - 新しいタイトル
 * @param userId - リクエストユーザー ID(所有権確認に使用)
 * @returns 更新後のカラムレコード。対象が見つからない場合は `null`
 */
export async function updateColumnTitle(
  id: number,
  title: string,
  userId: number,
): Promise<DbColumn | null> {
  const column = await updateColumnTitleQuery(pool, id, title.trim(), userId);
  if (!column) await assertNotForbidden(pool, "column", id, userId);
  return column;
}

/**
 * カラムの表示順を更新する。
 * @param id - カラム ID
 * @param position - 新しい表示順
 * @param userId - リクエストユーザー ID(所有権確認に使用)
 * @returns 更新後のカラムレコードと振り直された他カラムの position。対象が見つからない場合は `null`
 */
export async function moveColumn(
  id: number,
  position: number,
  userId: number,
): Promise<{ column: DbColumn; rebalanced: PositionSlot[] } | null> {
  return withTransaction(async (client) => {
    const moved = await moveColumnQuery(client, id, position, userId);
    if (!moved) await assertNotForbidden(client, "column", id, userId);
    return moved;
  });
}

/**
 * カラムを削除する(配下タスクも CASCADE で削除される)。
 * @param id - カラム ID
 * @param userId - リクエストユーザー ID(所有権確認に使用)
 * @returns 削除に成功した場合は `true`、対象が見つからない場合は `false`
 */
export async function deleteColumn(
  id: number,
  userId: number,
): Promise<boolean> {
  const deleted = await deleteColumnQuery(pool, id, userId);
  if (!deleted) await assertNotForbidden(pool, "column", id, userId);
  return deleted;
}
