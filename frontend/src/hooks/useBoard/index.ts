import { useRowActions } from "./useRowActions";
import { useColumnActions } from "./useColumnActions";
import { useTaskActions } from "./useTaskActions";
import { useBoardFetch } from "./useBoardFetch";

/**
 * かんばんボードの状態管理カスタムフック。
 *
 * rows の CRUD およびタスク・カラム移動のロジックを提供する。
 * マウント時に全行の目次と先頭の行を取得し、ほかの行は `loadVisibleRows` で表示範囲だけ取得する。
 *
 * @returns ボード state。`rows`, `isLoading`, `unloadedRowIds` 等と操作ハンドラー。`addRow`, `moveTask` 等
 */
export function useBoard() {
  const fetch = useBoardFetch();
  const ctx = {
    rowsRef: fetch.rowsRef,
    boardIndexesRef: fetch.boardIndexesRef,
    setRows: fetch.setRows,
  };

  const rowActions = useRowActions(ctx);
  const columnActions = useColumnActions(ctx);
  const taskActions = useTaskActions(ctx);

  return {
    rows: fetch.rows,
    isLoading: fetch.isLoading,
    loadFailed: fetch.loadFailed,
    reload: fetch.reload,
    unloadedRowIds: fetch.unloadedRowIds,
    unloadedCounts: fetch.unloadedCounts,
    loadVisibleRows: fetch.loadVisibleRows,
    operationError: fetch.operationError,
    clearError: fetch.clearError,
    ...rowActions,
    ...columnActions,
    ...taskActions,
  };
}
