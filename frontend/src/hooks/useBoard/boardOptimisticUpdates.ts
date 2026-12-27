import type { Row } from "../../types";
import { POSITION_GAP } from "../../utils/constants";
import type { BoardIndexes } from "./boardIndexes";

type MoveTaskParams = {
  rows: Row[];
  indexMap: BoardIndexes["columnLocationByDroppableId"];
  srcDroppableId: string;
  dstDroppableId: string;
  srcIndex: number;
  dstIndex: number;
};

type MoveTaskResult = {
  newRows: Row[];
  taskId: number;
  destColId: number;
  newPosition: number;
};

/**
 * タスク移動の楽観的更新結果を計算する。無効な操作の場合は `null`。
 * @param params.rows - 現在の行配列
 * @param params.indexMap - ドロップ先カラムの位置マップ
 * @param params.srcDroppableId - 移動元ドロップゾーン ID
 * @param params.dstDroppableId - 移動先ドロップゾーン ID
 * @param params.srcIndex - 移動元インデックス
 * @param params.dstIndex - 移動先インデックス
 * @returns 楽観的更新結果。無効な操作の場合は `null`
 */
export function computeMoveTaskUpdate({
  rows,
  indexMap,
  srcDroppableId,
  dstDroppableId,
  srcIndex,
  dstIndex,
}: MoveTaskParams): MoveTaskResult | null {
  const srcInfo = indexMap.get(srcDroppableId);
  const dstInfo = indexMap.get(dstDroppableId);
  if (!srcInfo || !dstInfo) return null;

  const srcRow = rows[srcInfo.rowIndex];
  const dstRow = rows[dstInfo.rowIndex];
  if (!srcRow || !dstRow) return null;

  const srcCol = srcRow.columns[srcInfo.columnIndex];
  const dstCol = dstRow.columns[dstInfo.columnIndex];
  if (!srcCol || !dstCol) return null;

  const isSameCol = srcDroppableId === dstDroppableId;
  const maxDstIndex = isSameCol ? srcCol.tasks.length - 1 : dstCol.tasks.length;
  if (
    srcIndex < 0 ||
    srcIndex >= srcCol.tasks.length ||
    dstIndex < 0 ||
    dstIndex > maxDstIndex
  ) {
    return null;
  }

  const srcTasks = [...srcCol.tasks];
  const dstTasks = isSameCol ? srcTasks : [...dstCol.tasks];
  const destColId = dstCol.id;

  const [movedTask] = srcTasks.splice(srcIndex, 1);
  if (!movedTask) return null;
  dstTasks.splice(dstIndex, 0, movedTask);

  const prev = dstTasks[dstIndex - 1];
  const next = dstTasks[dstIndex + 1];
  let newPosition: number;
  if (prev && next) {
    newPosition = (prev.position + next.position) / 2;
  } else if (prev) {
    newPosition = prev.position + POSITION_GAP;
  } else if (next) {
    newPosition = next.position / 2;
  } else {
    newPosition = POSITION_GAP;
  }
  dstTasks[dstIndex] = {
    ...movedTask,
    column_id: destColId,
    position: newPosition,
  };

  const newRows = [...rows];
  if (isSameCol) {
    const nextColumns = [...srcRow.columns];
    nextColumns[srcInfo.columnIndex] = {
      ...srcCol,
      tasks: dstTasks,
    };
    newRows[srcInfo.rowIndex] = {
      ...srcRow,
      columns: nextColumns,
    };
  } else if (srcInfo.rowIndex === dstInfo.rowIndex) {
    const nextColumns = [...srcRow.columns];
    nextColumns[srcInfo.columnIndex] = {
      ...srcCol,
      tasks: srcTasks,
    };
    nextColumns[dstInfo.columnIndex] = {
      ...dstCol,
      tasks: dstTasks,
    };
    newRows[srcInfo.rowIndex] = {
      ...srcRow,
      columns: nextColumns,
    };
  } else {
    const nextSrcColumns = [...srcRow.columns];
    nextSrcColumns[srcInfo.columnIndex] = {
      ...srcCol,
      tasks: srcTasks,
    };
    newRows[srcInfo.rowIndex] = {
      ...srcRow,
      columns: nextSrcColumns,
    };

    const nextDstColumns = [...dstRow.columns];
    nextDstColumns[dstInfo.columnIndex] = {
      ...dstCol,
      tasks: dstTasks,
    };
    newRows[dstInfo.rowIndex] = {
      ...dstRow,
      columns: nextDstColumns,
    };
  }

  return {
    newRows,
    taskId: movedTask.id,
    destColId,
    newPosition,
  };
}

/**
 * 移動に失敗した要素を、移動前の位置へ差し込む。`items` は直接書き換える。
 * 並び替えで他の要素の position が振り直されている場合があるため、
 * 挿入位置は移動前に直前だった要素を基準にし、position は前後と矛盾しない値にする。
 * @param items - 戻す要素を除いた表示順の配列
 * @param item - 戻す要素
 * @param originPosition - 移動前の position
 * @param prevId - 移動前に直前だった要素の ID(先頭なら `null`)
 */
function insertAtOrigin<T extends { id: number; position: number }>(
  items: T[],
  item: T,
  originPosition: number,
  prevId: number | null,
): void {
  const anchorIndex =
    prevId === null ? -1 : items.findIndex((i) => i.id === prevId);
  let index: number;
  if (prevId === null) {
    index = 0;
  } else if (anchorIndex >= 0) {
    index = anchorIndex + 1;
  } else {
    const byPosition = items.findIndex((i) => i.position > originPosition);
    index = byPosition === -1 ? items.length : byPosition;
  }
  const before = items[index - 1];
  const after = items[index];
  const consistent =
    (!before || before.position < originPosition) &&
    (!after || originPosition < after.position);
  let position = originPosition;
  if (!consistent) {
    if (before && after) position = (before.position + after.position) / 2;
    else if (before) position = before.position + POSITION_GAP;
    else if (after) position = after.position / 2;
  }
  items.splice(index, 0, { ...item, position });
}

/** タスク移動前の位置。`prevTaskId` は同じカラムで直前にあったタスクの ID(先頭なら `null`)。 */
export type TaskOrigin = {
  columnId: number;
  position: number;
  prevTaskId: number | null;
};

/**
 * タスク移動の失敗時に、移動したタスクだけを移動前のカラムへ戻す。
 * 移動の通信中に成功した別の操作の結果は保持する。
 * @param rows - 現在の行配列
 * @param taskId - 移動したタスク ID
 * @param origin - 移動前のカラム ID・position・直前のタスク ID
 * @returns 戻した行配列。タスクまたは戻し先カラムが見つからない場合は `rows` をそのまま返す
 */
export function revertTaskMove(
  rows: Row[],
  taskId: number,
  origin: TaskOrigin,
): Row[] {
  let current: Row["columns"][number]["tasks"][number] | undefined;
  let destFound = false;
  for (const row of rows) {
    for (const col of row.columns) {
      if (col.id === origin.columnId) destFound = true;
      const found = col.tasks.find((t) => t.id === taskId);
      if (found) current = found;
    }
  }
  if (!current || !destFound) return rows;
  const moved = current;

  return rows.map((row) => ({
    ...row,
    columns: row.columns.map((col) => {
      const tasks = col.tasks.filter((t) => t.id !== taskId);
      if (col.id !== origin.columnId) {
        return tasks.length === col.tasks.length ? col : { ...col, tasks };
      }
      insertAtOrigin(
        tasks,
        { ...moved, column_id: origin.columnId },
        origin.position,
        origin.prevTaskId,
      );
      return { ...col, tasks };
    }),
  }));
}

type MoveColumnParams = {
  rows: Row[];
  rowIndexById: BoardIndexes["rowIndexById"];
  rowId: number;
  srcIndex: number;
  dstIndex: number;
  colId: number;
};

type MoveColumnResult = {
  newRows: Row[];
  newPosition: number;
};

/**
 * カラム移動の楽観的更新結果を計算する。無効な操作の場合は `null`。
 * @param params.rows - 現在の行配列
 * @param params.rowIndexById - 行 ID → インデックスのマップ
 * @param params.rowId - 対象行 ID
 * @param params.srcIndex - 移動元カラムインデックス
 * @param params.dstIndex - 移動先カラムインデックス
 * @returns 楽観的更新結果。無効な操作の場合は `null`
 */
export function computeMoveColumnUpdate({
  rows,
  rowIndexById,
  rowId,
  srcIndex,
  dstIndex,
}: MoveColumnParams): MoveColumnResult | null {
  const rowIdx = rowIndexById.get(rowId);
  if (rowIdx === undefined) return null;

  const row = rows[rowIdx];
  if (!row) return null;
  if (
    srcIndex < 0 ||
    srcIndex >= row.columns.length ||
    dstIndex < 0 ||
    dstIndex >= row.columns.length
  ) {
    return null;
  }

  const cols = [...row.columns];
  const [movedCol] = cols.splice(srcIndex, 1);
  if (!movedCol) return null;
  cols.splice(dstIndex, 0, movedCol);

  const prev = cols[dstIndex - 1];
  const next = cols[dstIndex + 1];
  let newPosition: number;
  if (prev && next) {
    newPosition = (prev.position + next.position) / 2;
  } else if (prev) {
    newPosition = prev.position + POSITION_GAP;
  } else if (next) {
    newPosition = next.position / 2;
  } else {
    newPosition = POSITION_GAP;
  }
  cols[dstIndex] = { ...movedCol, position: newPosition };

  const newRows = [...rows];
  newRows[rowIdx] = { ...row, columns: cols };

  return { newRows, newPosition };
}

/** カラム移動前の位置。`prevColumnId` は同じ行で直前にあったカラムの ID(先頭なら `null`)。 */
export type ColumnOrigin = {
  position: number;
  prevColumnId: number | null;
};

/**
 * カラム移動の失敗時に、移動したカラムだけを移動前の位置へ戻す。
 * 移動の通信中に成功した別の操作の結果は保持する。
 * @param rows - 現在の行配列
 * @param colId - 移動したカラム ID
 * @param origin - 移動前の position・直前のカラム ID
 * @returns 戻した行配列。カラムが見つからない場合は `rows` をそのまま返す
 */
export function revertColumnMove(
  rows: Row[],
  colId: number,
  origin: ColumnOrigin,
): Row[] {
  const rowIndex = rows.findIndex((r) => r.columns.some((c) => c.id === colId));
  if (rowIndex < 0) return rows;
  const row = rows[rowIndex]!;
  const columns = row.columns.filter((c) => c.id !== colId);
  insertAtOrigin(
    columns,
    row.columns.find((c) => c.id === colId)!,
    origin.position,
    origin.prevColumnId,
  );
  const newRows = [...rows];
  newRows[rowIndex] = { ...row, columns };
  return newRows;
}

/** 行を 1 つ動かす向き。 */
export type RowMoveDirection = "up" | "down";

/** 行を 1 つ動かすときの送信内容と、画面に先に反映する position。 */
export type RowMove = {
  position: number;
  /** 直前に来る行 ID。先頭は `null` */
  afterRowId: number | null;
  updates: Array<{ id: number; position: number }>;
};

/**
 * 行を 1 つ上か下へ動かすときの変更内容を計算する。動かせない場合は `null`。
 * 移動先の前後が同じ position のときは、画面の並びを崩さないよう全行を振り直す。
 * @param rows - 表示順の行配列
 * @param rowId - 動かす行 ID
 * @param direction - 動かす向き
 * @returns 変更内容
 */
export function computeMoveRow(
  rows: Row[],
  rowId: number,
  direction: RowMoveDirection,
): RowMove | null {
  const index = rows.findIndex((row) => row.id === rowId);
  const target = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || target < 0 || target >= rows.length) return null;

  const others = rows.filter((row) => row.id !== rowId);
  const prev = others[target - 1];
  const next = others[target];
  let position: number;
  if (prev && next) position = (prev.position + next.position) / 2;
  else if (prev) position = prev.position + POSITION_GAP;
  else if (next) position = next.position / 2;
  else return null;

  const ordered = [...others];
  ordered.splice(target, 0, rows[index]!);
  const updates =
    prev && next && prev.position === next.position
      ? ordered.map((row, i) => ({
          id: row.id,
          position: (i + 1) * POSITION_GAP,
        }))
      : [{ id: rowId, position }];
  return { position, afterRowId: prev?.id ?? null, updates };
}
