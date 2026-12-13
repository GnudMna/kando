import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SetStateAction } from "react";
import type { Row } from "../../types";
import { fetchBoard, fetchRowSummaries } from "../../api/board";
import { queryKeys } from "../../api/queryKeys";
import {
  watchLocalWrites,
  type LocalWriteWatcher,
} from "../../api/localWrites";
import { useOperationError } from "../../context/useOperationError";
import { updateBoardRows, type BoardCache } from "./boardCache";
import {
  applyFetchedRows,
  buildBoardCache,
  MAX_ROWS_PER_FETCH,
} from "./boardRefresh";
import {
  BOARD_PAGE_SIZE,
  buildBoardIndexes,
  type BoardIndexes,
  type ColumnLocation,
} from "./boardIndexes";

/**
 * 全行の目次と、先頭の行の中身を並行して取得する。
 * 先頭の行を一緒に取ることで、最初の表示で読み込み中の枠が並ばないようにする。
 * @returns ボードキャッシュ
 */
async function fetchInitialBoard(): Promise<BoardCache> {
  const [summaries, firstRows] = await Promise.all([
    fetchRowSummaries(),
    fetchBoard({ limit: BOARD_PAGE_SIZE, offset: 0, detail: "summary" }),
  ]);
  return buildBoardCache(summaries, firstRows);
}

/** 未取得の行のカラム数・タスク数の合計。 */
export type UnloadedCounts = { columns: number; tasks: number };

/**
 * ボードデータの取得を React Query で管理する。
 * 全行の目次を持ち、行の中身は画面に表示される範囲 (`loadVisibleRows`) だけ取得する。
 * @returns 行データ、読み込み状態、表示範囲の通知関数
 */
export function useBoardFetch() {
  const queryClient = useQueryClient();
  const {
    error,
    reportError,
    clearError: clearContextError,
  } = useOperationError();
  const [dismissedFailureCount, setDismissedFailureCount] = useState(0);
  const rowsRef = useRef<Row[]>([]);
  const boardIndexesRef = useRef<BoardIndexes>({
    rowIndexById: new Map<number, number>(),
    columnLocationByDroppableId: new Map<string, ColumnLocation>(),
  });

  const { data, isLoading, isError, failureCount } = useQuery({
    queryKey: queryKeys.board.list(),
    queryFn: fetchInitialBoard,
  });

  const rows = useMemo(() => data?.rows ?? [], [data?.rows]);
  const pending = data?.pending;
  const counts = data?.counts;
  const fetchErrorMessage =
    isError && failureCount > dismissedFailureCount
      ? "ボードの読み込みに失敗しました"
      : null;

  /** 中身をまだ取得していない行の ID (読み込み中の枠で表示する) */
  const unloadedRowIds = useMemo(() => {
    const ids = new Set<number>();
    for (const [id, state] of Object.entries(pending ?? {})) {
      if (state === "unloaded") ids.add(Number(id));
    }
    return ids as ReadonlySet<number>;
  }, [pending]);

  const unloadedCounts = useMemo<UnloadedCounts>(() => {
    let columns = 0;
    let tasks = 0;
    for (const id of unloadedRowIds) {
      columns += counts?.[id]?.column_count ?? 0;
      tasks += counts?.[id]?.task_count ?? 0;
    }
    return { columns, tasks };
  }, [unloadedRowIds, counts]);

  useEffect(() => {
    rowsRef.current = rows;
    boardIndexesRef.current = buildBoardIndexes(rows);
  }, [rows]);

  const clearError = useCallback(() => {
    clearContextError();
    if (isError) {
      setDismissedFailureCount(failureCount);
    }
  }, [clearContextError, isError, failureCount]);

  const setRows = useCallback(
    (action: SetStateAction<Row[]>) => {
      updateBoardRows(queryClient, (currentRows) =>
        typeof action === "function" ? action(currentRows) : action,
      );
    },
    [queryClient],
  );

  // ── 表示範囲の行の取得 ────────────────────────────────────────────────
  const visibleRowIdsRef = useRef<number[]>([]);
  const inFlightRef = useRef(new Set<number>());
  // このタブの更新の監視。取得中に始まった更新の検出と、更新の完了後の取り直しに使う
  const writesRef = useRef<LocalWriteWatcher | null>(null);
  const loadPendingRef = useRef<() => void>(() => undefined);

  const loadPending = useCallback(() => {
    const writes = writesRef.current;
    const cache = queryClient.getQueryData<BoardCache>(queryKeys.board.list());
    if (!cache || !writes) return;
    // 楽観的更新を取得結果で上書きしないよう、更新の完了を待つ (完了時に watchLocalWrites から呼び直す)
    if (writes.isBusy()) return;
    const ids = visibleRowIdsRef.current.filter(
      (id) => id in cache.pending && !inFlightRef.current.has(id),
    );
    for (let i = 0; i < ids.length; i += MAX_ROWS_PER_FETCH) {
      const chunk = ids.slice(i, i + MAX_ROWS_PER_FETCH);
      for (const id of chunk) inFlightRef.current.add(id);
      const generation = writes.generation();
      fetchBoard({ row_ids: chunk, detail: "summary" })
        .then((fetched) => {
          if (generation !== writes.generation() || writes.isBusy()) {
            return;
          }
          queryClient.setQueryData<BoardCache>(queryKeys.board.list(), (old) =>
            old ? applyFetchedRows(old, chunk, fetched) : old,
          );
        })
        .catch((err: unknown) => {
          reportError("行の読み込みに失敗しました", err);
        })
        .finally(() => {
          for (const id of chunk) inFlightRef.current.delete(id);
          // 取得中に始まった更新で結果を捨てた場合などに、残りを取り直す
          if (generation !== writes.generation()) {
            loadPendingRef.current();
          }
        });
    }
  }, [queryClient, reportError]);

  useEffect(() => {
    loadPendingRef.current = loadPending;
  }, [loadPending]);

  /**
   * 画面に表示している (または表示が近い) 行を知らせる。未取得・古い行の中身を取得する。
   * @param rowIds - 表示範囲の行 ID
   */
  const loadVisibleRows = useCallback(
    (rowIds: number[]) => {
      visibleRowIdsRef.current = rowIds;
      loadPending();
    },
    [loadPending],
  );

  // ほかのブラウザの変更で行が古くなったときなど、取り直しが必要な行が増えたら表示範囲を取り直す
  useEffect(() => {
    if (pending && Object.keys(pending).length > 0) loadPending();
  }, [pending, loadPending]);

  useEffect(() => {
    const writes = watchLocalWrites(queryClient, () =>
      loadPendingRef.current(),
    );
    writesRef.current = writes;
    // 表示側 (子コンポーネント) の effect は先に走るため、監視の開始前に届いた表示範囲をここで取得する
    loadPendingRef.current();
    return () => {
      writes.dispose();
      writesRef.current = null;
    };
  }, [queryClient]);

  return {
    rows,
    setRows,
    isLoading,
    unloadedRowIds,
    unloadedCounts,
    loadVisibleRows,
    operationError: error ?? fetchErrorMessage,
    clearError,
    reportError,
    rowsRef,
    boardIndexesRef,
  };
}
