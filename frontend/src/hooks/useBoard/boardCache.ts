import type { QueryClient } from "@tanstack/react-query";
import type { SetStateAction } from "react";
import type { PositionUpdate } from "@kando/types";
import type { Row } from "../../types";
import type { BoardSearchResult } from "../../api/board";
import { queryKeys } from "../../api/queryKeys";

/**
 * 中身を取り直す必要がある行の状態。
 * - `unloaded`: 目次だけで中身を取得していない (表示は読み込み中の枠)
 * - `stale`: 取得済みだが、ほかのブラウザで変更された可能性がある (表示は手元の内容のまま)
 */
export type RowLoadState = "unloaded" | "stale";

/** 行の目次にある件数。未取得の行の集計に使う。 */
export type RowCounts = { column_count: number; task_count: number };

/** React Query キャッシュに保持するボードデータ。 */
export type BoardCache = {
  /** 全行 (目次の並び順)。未取得の行はカラムが空 */
  rows: Row[];
  /** 行 ID → 取り直しが必要な状態。載っていない行は最新とみなす */
  pending: Record<number, RowLoadState>;
  /** 行 ID → 目次の件数 */
  counts: Record<number, RowCounts>;
};

/**
 * 状態を除いた `pending` を返す。
 * @param pending - 元の状態
 * @param rowIds - 除く行 ID
 * @returns 新しい状態。除くものが無ければ同一参照
 */
export function withoutPending(
  pending: Record<number, RowLoadState>,
  rowIds: Iterable<number>,
): Record<number, RowLoadState> {
  let next: Record<number, RowLoadState> | null = null;
  for (const id of rowIds) {
    if (!(id in pending)) continue;
    next ??= { ...pending };
    delete next[id];
  }
  return next ?? pending;
}

/**
 * 取得済みの行を `stale` にし、サーバーの内容を取り直させる。表示は取り直すまで手元の内容のまま。
 * 更新が進行中の場合は、すべて終わってから取り直す。
 * @param queryClient - React Query クライアント
 * @param rowId - 取り直す行 ID
 */
export function markBoardRowStale(
  queryClient: QueryClient,
  rowId: number,
): void {
  queryClient.setQueryData<BoardCache>(queryKeys.board.list(), (old) =>
    old
      ? { ...old, pending: { ...old.pending, [rowId]: "stale" as const } }
      : old,
  );
}

/**
 * ローカルで作成した行をキャッシュ末尾へ追加する。中身は作成時の応答で最新のため取り直さない。
 * @param queryClient - React Query クライアント
 * @param row - 追加する行
 */
export function addLocalBoardRow(queryClient: QueryClient, row: Row): void {
  queryClient.setQueryData<BoardCache>(queryKeys.board.list(), (old) =>
    old
      ? {
          ...old,
          rows: [...old.rows.filter((r) => r.id !== row.id), row],
          pending: withoutPending(old.pending, [row.id]),
        }
      : old,
  );
}

/**
 * 行をボードと検索結果のキャッシュから削除する。
 * @param queryClient - React Query クライアント
 * @param rowId - 削除する行 ID
 */
export function removeBoardRow(queryClient: QueryClient, rowId: number): void {
  queryClient.setQueryData<BoardCache>(queryKeys.board.list(), (old) => {
    if (!old) return old;
    return {
      ...old,
      rows: old.rows.filter((r) => r.id !== rowId),
      pending: withoutPending(old.pending, [rowId]),
    };
  });
  updateSearchRows(queryClient, (rows) => rows.filter((r) => r.id !== rowId));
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
 * 行の position を反映し、表示順に並べ直す。
 * @param rows - 現在の行配列
 * @param updates - 反映する行 ID と position
 * @returns 並べ直した行配列。変更が無い要素は同一参照を保つ
 */
export function applyRowPositions(
  rows: Row[],
  updates: PositionUpdate[],
): Row[] {
  const positionById = new Map(updates.map((u) => [u.id, u.position]));
  return rows
    .map((row) => {
      const position = positionById.get(row.id);
      return position === undefined || position === row.position
        ? row
        : { ...row, position };
    })
    .sort((a, b) => a.position - b.position || a.id - b.id);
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
