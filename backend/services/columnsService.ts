import { pool } from "../db.js";
import type { DbColumn } from "../types.js";
import type { PositionSlot } from "../positionSlot.js";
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
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const created = await createColumnQuery(
      client,
      title,
      position,
      row_id,
      userId,
    );
    await client.query("COMMIT");
    return created;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackErr) {
      console.error("Rollback failed:", rollbackErr);
    }
    throw err;
  } finally {
    client.release();
  }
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
  return updateColumnTitleQuery(pool, id, title, userId);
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
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const moved = await moveColumnQuery(client, id, position, userId);
    await client.query("COMMIT");
    return moved;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackErr) {
      console.error("Rollback failed:", rollbackErr);
    }
    throw err;
  } finally {
    client.release();
  }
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
  return deleteColumnQuery(pool, id, userId);
}
