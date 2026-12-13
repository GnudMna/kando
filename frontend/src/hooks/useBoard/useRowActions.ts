import { useMutation } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import {
  createRowWithDefaultColumns,
  deleteRow,
  updateRow,
} from "../../api/rows";
import { queryKeys } from "../../api/queryKeys";
import { POSITION_GAP } from "../../utils/constants";
import { addLocalBoardRow, removeBoardRow } from "./boardCache";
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
      setBoardRows((rows) =>
        rows.map((r) =>
          r.id === updated.id ? { ...r, title: updated.title } : r,
        ),
      );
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

  const addRow = useCallback(
    async (title: string) => {
      const rows = rowsRef.current;
      const position =
        rows.length > 0
          ? rows[rows.length - 1].position + POSITION_GAP
          : POSITION_GAP;
      try {
        await addRowMutation.mutateAsync({ title, position });
      } catch {
        /* mutation onError が UI エラーを処理する */
      }
    },
    [addRowMutation, rowsRef],
  );

  const renameRow = useCallback(
    async (rowId: number, title: string) => {
      try {
        await renameRowMutation.mutateAsync({ rowId, title });
      } catch {
        /* mutation onError が UI エラーを処理する */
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

  return { addRow, renameRow, removeRow, lastAddedRowId };
}
