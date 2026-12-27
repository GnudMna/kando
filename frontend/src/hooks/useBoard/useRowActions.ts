import { useMutation } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import {
  createRowWithDefaultColumns,
  deleteRow,
  moveRow as moveRowApi,
  updateRow,
} from "../../api/rows";
import { queryKeys } from "../../api/queryKeys";
import type { Row } from "../../types";
import { POSITION_GAP } from "../../utils/constants";
import {
  addLocalBoardRow,
  applyRowPositions,
  removeBoardRow,
  updateSearchRows,
} from "./boardCache";
import {
  computeMoveRow,
  type RowMove,
  type RowMoveDirection,
} from "./boardOptimisticUpdates";
import type { BoardActionContext } from "./types";
import { useBoardMutationContext } from "./useBoardMutationContext";

/**
 * 行の CRUD 操作を提供する。
 * @param ctx - ボード操作コンテキスト
 * @returns 行操作ハンドラー
 */
export function useRowActions({ rowsRef }: BoardActionContext) {
  const { queryClient, setBoardRows, onMutationError } =
    useBoardMutationContext();
  // このタブで追加した行。表示をその行までスクロールするために使う (ほかのブラウザで増えた行ではスクロールしない)
  const [lastAddedRowId, setLastAddedRowId] = useState<number | null>(null);

  const addRowMutation = useMutation({
    mutationFn: ({ title, position }: { title: string; position: number }) =>
      createRowWithDefaultColumns(title, position),
    onSuccess: (newRow) => {
      addLocalBoardRow(queryClient, newRow);
      setLastAddedRowId(newRow.id);
    },
    onError: onMutationError("行の追加に失敗しました"),
  });

  const renameRowMutation = useMutation({
    mutationFn: ({ rowId, title }: { rowId: number; title: string }) =>
      updateRow(rowId, title),
    onSuccess: (updated) => {
      const rename = (rows: Row[]) =>
        rows.map((r) =>
          r.id === updated.id ? { ...r, title: updated.title } : r,
        );
      setBoardRows(rename);
      updateSearchRows(queryClient, rename);
    },
    onError: onMutationError("行名の変更に失敗しました"),
  });

  const removeRowMutation = useMutation({
    mutationFn: (rowId: number) => deleteRow(rowId),
    onSuccess: (_result, rowId) => {
      removeBoardRow(queryClient, rowId);
      // 行内のタスクも削除されるため、メモの「関連タスク」を再取得させる
      void queryClient.invalidateQueries({ queryKey: queryKeys.memos.all });
    },
    onError: onMutationError("行の削除に失敗しました"),
  });

  const moveRowMutation = useMutation({
    mutationFn: ({
      rowId,
      position,
      afterRowId,
    }: RowMove & { rowId: number }) => moveRowApi(rowId, position, afterRowId),
    onMutate: ({ updates }) => {
      const prevPositions = rowsRef.current.map((r) => ({
        id: r.id,
        position: r.position,
      }));
      setBoardRows((rows) => applyRowPositions(rows, updates));
      return { prevPositions };
    },
    onSuccess: ({ id, position, rebalanced = [] }) => {
      setBoardRows((rows) =>
        applyRowPositions(rows, [{ id, position }, ...rebalanced]),
      );
    },
    onError: (err, _variables, context) => {
      if (context) {
        setBoardRows((rows) => applyRowPositions(rows, context.prevPositions));
      }
      onMutationError("行の移動に失敗しました")(err);
    },
  });

  const addRow = useCallback(
    async (title: string) => {
      const rows = rowsRef.current;
      const position =
        rows.length > 0
          ? rows[rows.length - 1].position + POSITION_GAP
          : POSITION_GAP;
      try {
        await addRowMutation.mutateAsync({ title, position });
        return true;
      } catch {
        /* mutation onError が UI エラーを処理する */
        return false;
      }
    },
    [addRowMutation, rowsRef],
  );

  const renameRow = useCallback(
    async (rowId: number, title: string) => {
      try {
        await renameRowMutation.mutateAsync({ rowId, title });
        return true;
      } catch {
        /* mutation onError が UI エラーを処理する */
        return false;
      }
    },
    [renameRowMutation],
  );

  const removeRow = useCallback(
    async (rowId: number) => {
      try {
        await removeRowMutation.mutateAsync(rowId);
      } catch {
        /* mutation onError が UI エラーを処理する */
      }
    },
    [removeRowMutation],
  );

  const moveRow = useCallback(
    async (rowId: number, direction: RowMoveDirection) => {
      const move = computeMoveRow(rowsRef.current, rowId, direction);
      if (move === null) return;
      try {
        await moveRowMutation.mutateAsync({ rowId, ...move });
      } catch {
        /* mutation onError が UI エラーを処理する */
      }
    },
    [moveRowMutation, rowsRef],
  );

  return {
    addRow,
    renameRow,
    removeRow,
    moveRow,
    isMovingRow: moveRowMutation.isPending,
    lastAddedRowId,
  };
}
