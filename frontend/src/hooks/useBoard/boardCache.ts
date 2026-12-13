import type { QueryClient } from "@tanstack/react-query";
import type { SetStateAction } from "react";
import type { PositionUpdate } from "@kando/types";
import type { Row } from "../../types";
import type { BoardSearchResult } from "../../api/board";
import { queryKeys } from "../../api/queryKeys";

/** React Query キャッシュに保持するボードデータ。 */
export type BoardCache = {
  rows: Row[];
  hasMore: boolean;
  /** サーバーから取得済みの行数。次ページの offset に使う(行追加・削除では変えない) */
  offset: number;
  /** ローカルで追加し、まだ `offset` に数えていない行の id */
  localRowIds: number[];
};

/**
 * ローカルで作成した行をキャッシュ末尾へ追加する。`offset` は変えない。
 * @param queryClient - React Query クライアント
 * @param row - 追加する行
 */
export function addLocalBoardRow(queryClient: QueryClient, row: Row): void {
  queryClient.setQueryData<BoardCache>(queryKeys.board.list(), (old) =>
    old
      ? {
          ...old,
          rows: [...old.rows, row],
          localRowIds: [...old.localRowIds, row.id],
        }
      : old,
  );
}

/**
 * 行をキャッシュから削除する。サーバー取得済みの行なら `offset` を 1 減らす。
 * @param queryClient - React Query クライアント
 * @param rowId - 削除する行 ID
 */
export function removeBoardRow(queryClient: QueryClient, rowId: number): void {
  queryClient.setQueryData<BoardCache>(queryKeys.board.list(), (old) => {
    if (!old) return old;
    const isLocal = old.localRowIds.includes(rowId);
    const existed = old.rows.some((r) => r.id === rowId);
    return {
      ...old,
      rows: old.rows.filter((r) => r.id !== rowId),
      localRowIds: isLocal
        ? old.localRowIds.filter((id) => id !== rowId)
        : old.localRowIds,
      offset: existed && !isLocal ? old.offset - 1 : old.offset,
    };
  });
}

/**
 * ボードキャッシュ内の行配列を更新する。
 * @param queryClient - React Query クライアント
 * @param updater - 行配列を変換する関数
 */
export function updateBoardRows(
  queryClient: QueryClient,
  updater: (rows: Row[]) => Row[],
): void {
  queryClient.setQueryData<BoardCache>(queryKeys.board.list(), (old) => {
    if (!old) return old;
    return { ...old, rows: updater(old.rows) };
  });
}

/**
 * 検索結果キャッシュ(全クエリ分)の行配列を更新する。`truncated` は変えない。
 * 検索中の編集・削除を結果表示へ反映し、古い revision での再保存(409)を防ぐ。
 * @param queryClient - React Query クライアント
 * @param updater - 行配列を変換する関数
 */
export function updateSearchRows(
  queryClient: QueryClient,
  updater: (rows: Row[]) => Row[],
): void {
  queryClient.setQueriesData<BoardSearchResult>(
    { queryKey: queryKeys.board.searchAll() },
    (old) => (old ? { ...old, rows: updater(old.rows) } : old),
  );
}

/**
 * サーバーが確定させたタスクの position を行配列へ反映する。
 * 並び順は変えず、position の値だけを差し替える。
 * @param rows - 現在の行配列
 * @param updates - 反映するタスク ID と position
 * @returns 更新後の行配列。変更が無い要素は同一参照を保つ
 */
export function applyTaskPositions(
  rows: Row[],
  updates: PositionUpdate[],
): Row[] {
  if (updates.length === 0) return rows;
  const positionById = new Map(updates.map((u) => [u.id, u.position]));
  return rows.map((row) => ({
    ...row,
    columns: row.columns.map((col) => ({
      ...col,
      tasks: col.tasks.map((task) => {
        const position = positionById.get(task.id);
        return position === undefined || position === task.position
          ? task
          : { ...task, position };
      }),
    })),
  }));
}

/**
 * サーバーが確定させたカラムの position を行配列へ反映する。
 * 並び順は変えず、position の値だけを差し替える。
 * @param rows - 現在の行配列
 * @param updates - 反映するカラム ID と position
 * @returns 更新後の行配列。変更が無い要素は同一参照を保つ
 */
export function applyColumnPositions(
  rows: Row[],
  updates: PositionUpdate[],
): Row[] {
  if (updates.length === 0) return rows;
  const positionById = new Map(updates.map((u) => [u.id, u.position]));
  return rows.map((row) => ({
    ...row,
    columns: row.columns.map((col) => {
      const position = positionById.get(col.id);
      return position === undefined || position === col.position
        ? col
        : { ...col, position };
    }),
  }));
}

/**
 * `useState` 互換の setter を React Query キャッシュ更新に橋渡しする。
 * @param queryClient - React Query クライアント
 * @returns `useState` 互換の行配列 setter
 */
export function createBoardRowsSetter(
  queryClient: QueryClient,
): (action: SetStateAction<Row[]>) => void {
  return (action) => {
    updateBoardRows(queryClient, (rows) =>
      typeof action === "function" ? action(rows) : action,
    );
  };
}

/**
 * 追加ページをボードキャッシュにマージする。
 * @param queryClient - React Query クライアント
 * @param moreRows - 追加する行配列
 * @param pageSize - 1ページあたりの行数(`hasMore` 判定に使用)
 */
export function appendBoardRows(
  queryClient: QueryClient,
  moreRows: Row[],
  pageSize: number,
): void {
  queryClient.setQueryData<BoardCache>(queryKeys.board.list(), (old) => {
    if (!old) {
      return {
        rows: moreRows,
        hasMore: moreRows.length === pageSize,
        offset: moreRows.length,
        localRowIds: [],
      };
    }
    // ローカルで追加済みの行がサーバーから再び返る場合があるため id で除外する。
    // 返ってきた行は offset に数えるので、ローカル行の管理対象から外す
    const knownIds = new Set(old.rows.map((r) => r.id));
    const fetchedIds = new Set(moreRows.map((r) => r.id));
    return {
      rows: [...old.rows, ...moreRows.filter((r) => !knownIds.has(r.id))],
      hasMore: moreRows.length === pageSize,
      offset: old.offset + moreRows.length,
      localRowIds: old.localRowIds.filter((id) => !fetchedIds.has(id)),
    };
  });
}
