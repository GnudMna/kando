import { pool } from "../db.js";
import { withTransaction } from "../transaction.js";
import { ConflictError, ForbiddenError, NotFoundError } from "../errors.js";
import type { RowPermission } from "@kando/types";
import type { DbColumn, Row, RowMembers, RowRecord } from "../types.js";
import {
  deleteRow as deleteRowQuery,
  deleteRowMember,
  fetchRowMembers,
  fetchRowPositionsForUpdate,
  fetchRowRole,
  insertRow,
  insertRowMember,
  lockUserRowOrder,
  updateRowMemberPermission,
  updateRowTitle as updateRowTitleQuery,
  upsertRowPositions,
  type Queryable,
} from "../repositories/rowsRepository.js";
import { insertColumn } from "../repositories/columnsRepository.js";
import { fetchUserByUsername } from "../repositories/usersRepository.js";
import {
  assignPosition,
  assignPositionAfter,
  type PositionSlot,
} from "../utils/positionSlot.js";

const DEFAULT_COLUMN_TITLES = ["未着手", "進行中", "完了"];
const DEFAULT_COLUMN_POSITION_GAP = 1000;

/**
 * 行を作成する。
 * @param title - 行タイトル
 * @param position - 表示順
 * @param userId - 所有者ユーザー ID
 * @returns 作成された行レコード
 */
export async function createRow(
  title: string,
  position: number,
  userId: number,
): Promise<RowRecord> {
  return insertRow(pool, title.trim(), position, userId);
}

/**
 * 行とデフォルト3カラムを単一トランザクションで作成する。
 * @param title - 行タイトル
 * @param position - 行の表示順
 * @param userId - 所有者ユーザー ID
 * @returns 作成された行(デフォルトカラムを含む)
 * @throws Error トランザクションが失敗した場合
 */
export async function createRowWithDefaultColumns(
  title: string,
  position: number,
  userId: number,
): Promise<Row> {
  return withTransaction(async (client) => {
    const row = await insertRow(client, title.trim(), position, userId);
    const columns: DbColumn[] = [];

    for (const [index, columnTitle] of DEFAULT_COLUMN_TITLES.entries()) {
      const columnPosition = (index + 1) * DEFAULT_COLUMN_POSITION_GAP;
      columns.push(
        await insertColumn(client, columnTitle, columnPosition, row.id),
      );
    }

    return {
      ...row,
      columns: columns.map((column) => ({ ...column, tasks: [] })),
    };
  });
}

/**
 * 所有者だけができる操作の前に、行の存在と権限を確かめる。
 * @param client - クエリ実行クライアント
 * @param rowId - 行 ID
 * @param userId - リクエストユーザー ID
 * @param options.forUpdate - `true` のとき行をロックする
 * @throws NotFoundError 行がない、またはアクセスできない場合
 * @throws ForbiddenError 共有メンバーだが所有者ではない場合
 */
async function assertRowOwner(
  client: Queryable,
  rowId: number,
  userId: number,
  options?: { forUpdate?: boolean },
): Promise<void> {
  const role = await fetchRowRole(client, rowId, userId, options);
  if (role === null) throw new NotFoundError("Row not found");
  if (role !== "owner") {
    throw new ForbiddenError("この操作は行の所有者だけが行えます");
  }
}

/**
 * 行タイトルを更新する。所有者だけが更新できる。
 * @param id - 行 ID
 * @param title - 新しいタイトル
 * @param userId - リクエストユーザー ID(所有権確認に使用)
 * @returns 更新後の行レコード
 * @throws NotFoundError 行が見つからない場合
 * @throws ForbiddenError 所有者でない場合
 */
export async function updateRowTitle(
  id: number,
  title: string,
  userId: number,
): Promise<RowRecord> {
  const row = await updateRowTitleQuery(pool, id, title.trim(), userId);
  if (row) return row;
  await assertRowOwner(pool, id, userId);
  // 確認の間に所有者になった・行が消えたなどの競合は、見つからない扱いにする
  throw new NotFoundError("Row not found");
}

/**
 * ユーザーから見た行の表示順を更新する。ほかのユーザーの表示順は変わらない。
 * 閲覧できる行なら、権限や所有者かどうかを問わず並べ替えられる。
 * @param id - 行 ID
 * @param position - 新しい表示順
 * @param userId - リクエストユーザー ID
 * @param afterRowId - 直前に来る行 ID。先頭は `null`、省略すると position だけで決める
 * @returns 移動した行の position と、振り直された他の行の position
 * @throws NotFoundError 行が見つからない、またはアクセスできない場合
 */
export async function moveRow(
  id: number,
  position: number,
  userId: number,
  afterRowId?: number | null,
): Promise<{ row: PositionSlot; rebalanced: PositionSlot[] }> {
  return withTransaction(async (client) => {
    await lockUserRowOrder(client, userId);
    const slots = await fetchRowPositionsForUpdate(client, userId);
    if (!slots.some((slot) => slot.id === id)) {
      throw new NotFoundError("Row not found");
    }
    const placed =
      afterRowId === undefined
        ? assignPosition(slots, id, position)
        : assignPositionAfter(slots, id, afterRowId, position);
    const row = { id, position: placed.position };
    await upsertRowPositions(client, userId, [row, ...placed.rebalance]);
    return { row, rebalanced: placed.rebalance };
  });
}

/**
 * 行を削除する(配下カラム・タスクも CASCADE で削除される)。所有者だけが削除できる。
 * @param id - 行 ID
 * @param userId - リクエストユーザー ID(所有権確認に使用)
 * @throws NotFoundError 行が見つからない場合
 * @throws ForbiddenError 所有者でない場合
 */
export async function deleteRow(id: number, userId: number): Promise<void> {
  if (await deleteRowQuery(pool, id, userId)) return;
  await assertRowOwner(pool, id, userId);
  throw new NotFoundError("Row not found");
}

/**
 * 行の所有者と共有メンバーを取得する。所有者・メンバーのどちらでも見られる。
 * @param rowId - 行 ID
 * @param userId - リクエストユーザー ID
 * @returns 所有者とメンバー
 * @throws NotFoundError 行が見つからない、またはアクセスできない場合
 */
export async function getRowMembers(
  rowId: number,
  userId: number,
): Promise<RowMembers> {
  if ((await fetchRowRole(pool, rowId, userId)) === null) {
    throw new NotFoundError("Row not found");
  }
  return fetchRowMembers(pool, rowId);
}

/**
 * 行に共有メンバーを追加する。所有者だけが追加できる。
 * @param rowId - 行 ID
 * @param username - 追加するユーザーのユーザー名
 * @param userId - リクエストユーザー ID
 * @returns 追加後の所有者とメンバー
 * @throws NotFoundError 行またはユーザーが見つからない場合
 * @throws ForbiddenError 所有者でない場合
 * @throws ConflictError 所有者自身を追加しようとした場合
 */
export async function addRowMember(
  rowId: number,
  username: string,
  userId: number,
): Promise<RowMembers> {
  return withTransaction(async (client) => {
    await assertRowOwner(client, rowId, userId, { forUpdate: true });
    const target = await fetchUserByUsername(client, username.trim());
    if (!target) throw new NotFoundError("ユーザーが見つかりません");
    if (target.id === userId) {
      throw new ConflictError("所有者はメンバーに追加できません");
    }
    await insertRowMember(client, rowId, target.id);
    return fetchRowMembers(client, rowId);
  });
}

/**
 * 共有メンバーの権限を変える。所有者だけが変えられる。
 * @param rowId - 行 ID
 * @param memberId - 対象のメンバーのユーザー ID
 * @param permission - 新しい権限
 * @param userId - リクエストユーザー ID
 * @returns 変更後の所有者とメンバー
 * @throws NotFoundError 行が見つからない、または対象がメンバーでない場合
 * @throws ForbiddenError 所有者でない場合
 */
export async function setRowMemberPermission(
  rowId: number,
  memberId: number,
  permission: RowPermission,
  userId: number,
): Promise<RowMembers> {
  return withTransaction(async (client) => {
    await assertRowOwner(client, rowId, userId, { forUpdate: true });
    if (
      !(await updateRowMemberPermission(client, rowId, memberId, permission))
    ) {
      throw new NotFoundError("Member not found");
    }
    return fetchRowMembers(client, rowId);
  });
}

/**
 * 行から共有メンバーを外す。所有者は誰でも外せ、メンバーは自分だけを外せる (共有から抜ける)。
 * @param rowId - 行 ID
 * @param memberId - 外すユーザーの ID
 * @param userId - リクエストユーザー ID
 * @throws NotFoundError 行が見つからない、または対象がメンバーでない場合
 * @throws ForbiddenError 所有者でないのにほかのメンバーを外そうとした場合
 */
export async function removeRowMember(
  rowId: number,
  memberId: number,
  userId: number,
): Promise<void> {
  await withTransaction(async (client) => {
    const role = await fetchRowRole(client, rowId, userId, {
      forUpdate: true,
    });
    if (role === null) throw new NotFoundError("Row not found");
    if (role !== "owner" && memberId !== userId) {
      throw new ForbiddenError("この操作は行の所有者だけが行えます");
    }
    if (!(await deleteRowMember(client, rowId, memberId))) {
      throw new NotFoundError("Member not found");
    }
  });
}
