import { pool } from "../db.js";
import { pushToGroupMap } from "../utils/groupMap.js";
import type { BoardQuery } from "@kando/types/validation";
import type {
  RowRecord,
  DbColumn,
  DbTask,
  DbTaskComment,
  DbSubtask,
  DbChecklistItem,
  Row,
  RowSummary,
} from "../types.js";
import {
  fetchBoardHierarchy,
  fetchRowsForTaskIds,
  fetchUserRows,
  fetchUserRowSummaries,
  findMatchingTaskIds,
  type BoardDetailLevel,
} from "../repositories/boardRepository.js";

export type { BoardDetailLevel };

/**
 * 検索結果向けに、一致タスクのみを含む行階層へ整形する。
 * @param rows - 取得済み行階層
 * @returns 空カラム・空行を除外した行配列
 */
export function filterBoardToNonEmptyTasks(rows: Row[]): Row[] {
  return rows
    .map((row) => ({
      ...row,
      columns: row.columns.filter((column) => column.tasks.length > 0),
    }))
    .filter((row) => row.columns.length > 0);
}

type NestedSubtask = DbSubtask & { checklists: DbChecklistItem[] };
type NestedTask = DbTask & {
  subtasks: NestedSubtask[];
  checklists: DbChecklistItem[];
  comments: DbTaskComment[];
};

/**
 * フラットに取得した DB 行を rows -> columns -> tasks の階層へ組み立てる。
 * @param rows - 行レコード配列
 * @param columns - カラムレコード配列
 * @param tasks - タスクレコード配列
 * @param subtasks - サブタスクレコード配列
 * @param checklistItems - チェックリストレコード配列
 * @param taskComments - コメントレコード配列
 * @returns ネスト済みのボード階層
 */
export function buildBoardHierarchy(
  rows: RowRecord[],
  columns: DbColumn[],
  tasks: DbTask[],
  subtasks: DbSubtask[],
  checklistItems: DbChecklistItem[],
  taskComments: DbTaskComment[],
): Row[] {
  const taskChecklistMap = new Map<number, DbChecklistItem[]>();
  const subtaskChecklistMap = new Map<number, DbChecklistItem[]>();
  const taskCommentMap = new Map<number, DbTaskComment[]>();

  for (const item of checklistItems) {
    if (item.subtask_id !== null) {
      pushToGroupMap(subtaskChecklistMap, item.subtask_id, item);
      continue;
    }
    if (item.task_id !== null) {
      pushToGroupMap(taskChecklistMap, item.task_id, item);
    }
  }

  for (const comment of taskComments) {
    pushToGroupMap(taskCommentMap, comment.task_id, comment);
  }

  const subtasksByTaskId = new Map<number, NestedSubtask[]>();
  for (const subtask of subtasks) {
    const nestedSubtask = {
      ...subtask,
      checklists: subtaskChecklistMap.get(subtask.id) ?? [],
    };
    pushToGroupMap(subtasksByTaskId, subtask.task_id, nestedSubtask);
  }

  const tasksByColumnId = new Map<number, NestedTask[]>();

  for (const task of tasks) {
    const nestedTask = {
      ...task,
      subtasks: subtasksByTaskId.get(task.id) ?? [],
      checklists: taskChecklistMap.get(task.id) ?? [],
      comments: taskCommentMap.get(task.id) ?? [],
    };
    pushToGroupMap(tasksByColumnId, task.column_id, nestedTask);
  }

  const columnsByRowId = new Map<
    number,
    Array<
      DbColumn & {
        tasks: NestedTask[];
      }
    >
  >();

  for (const column of columns) {
    const nestedColumn = {
      ...column,
      tasks: tasksByColumnId.get(column.id) ?? [],
    };
    pushToGroupMap(columnsByRowId, column.row_id, nestedColumn);
  }

  return rows.map((row) => ({
    ...row,
    columns: columnsByRowId.get(row.id) ?? [],
  }));
}

/**
 * ボード階層データを取得する。
 * @param userId - 操作ユーザー ID
 * @param query - 検証済みクエリパラメータ
 * @returns ネスト済み行配列と、検索結果を件数上限で打ち切ったかどうか
 */
export async function getBoard(
  userId: number,
  query: BoardQuery,
): Promise<{ rows: Row[]; truncated: boolean }> {
  const {
    row_id: rowIdFilter,
    row_ids: rowIdsFilter,
    limit,
    offset,
    detail,
    q: searchQuery,
  } = query;

  if (searchQuery !== null) {
    const searchPattern = `%${searchQuery.replace(/[%_\\]/g, "\\$&")}%`;
    const { ids: matchingTaskIds, truncated } = await findMatchingTaskIds(
      pool,
      userId,
      searchPattern,
    );
    if (matchingTaskIds.length === 0) {
      return { rows: [], truncated: false };
    }

    const rows = await fetchRowsForTaskIds(pool, userId, matchingTaskIds);
    const hierarchy = await fetchBoardHierarchy(
      pool,
      rows.map((row) => row.id),
      userId,
      "full",
      matchingTaskIds,
    );
    return { rows: filterBoardToNonEmptyTasks(hierarchy), truncated };
  }

  const rows = await fetchUserRows(pool, userId, {
    rowIdFilter,
    rowIdsFilter,
    limit,
    offset,
  });
  if (rows.length === 0) {
    return { rows: [], truncated: false };
  }

  const hierarchy = await fetchBoardHierarchy(
    pool,
    rows.map((row) => row.id),
    userId,
    detail,
  );
  return { rows: hierarchy, truncated: false };
}

/**
 * ユーザーの全行の目次を取得する。
 * @param userId - 操作ユーザー ID
 * @returns 並び順の行の目次
 */
export async function getRowSummaries(userId: number): Promise<RowSummary[]> {
  return fetchUserRowSummaries(pool, userId);
}
