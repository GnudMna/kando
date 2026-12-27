import { useMutation } from "@tanstack/react-query";
import { useCallback } from "react";
import type { Row } from "../../types";
import {
  createColumn,
  deleteColumn,
  moveColumn as moveColumnApi,
  updateColumn,
} from "../../api/columns";
import { queryKeys } from "../../api/queryKeys";
import { POSITION_GAP } from "../../utils/constants";
import {
  applyColumnPositions,
  markBoardRowStale,
  updateSearchRows,
} from "./boardCache";
import {
  computeMoveColumnUpdate,
  revertColumnMove,
  type ColumnOrigin,
} from "./boardOptimisticUpdates";
import type { BoardActionContext } from "./types";
import { useBoardMutationContext } from "./useBoardMutationContext";

/**
 * カラムの現在の position・直前のカラム ID を返す。
 * @param rows - 行配列
 * @param colId - 対象カラム ID
 * @returns 見つからない場合は `undefined`
 */
function findColumnOrigin(
  rows: Row[],
  colId: number,
): ColumnOrigin | undefined {
  for (const row of rows) {
    const index = row.columns.findIndex((c) => c.id === colId);
    if (index >= 0) {
      return {
        position: row.columns[index].position,
        prevColumnId: index > 0 ? row.columns[index - 1].id : null,
      };
    }
  }
  return undefined;
}

/**
 * カラムの CRUD と並び替え操作を提供する。
 * @param ctx - ボード操作コンテキスト
 * @returns カラム操作ハンドラー
 */
export function useColumnActions({
  rowsRef,
  boardIndexesRef,
  setRows,
}: BoardActionContext) {
  const { queryClient, setBoardRows, getBoardRows, onMutationError } =
    useBoardMutationContext();

  const addColumnMutation = useMutation({
    mutationFn: ({
      title,
      position,
      rowId,
    }: {
      title: string;
      position: number;
      rowId: number;
    }) => createColumn(title, position, rowId),
    onSuccess: ({ rebalanced = [], ...newCol }, { rowId }) => {
      setBoardRows((rows) =>
        applyColumnPositions(
          rows.map((r) =>
            r.id === rowId
              ? { ...r, columns: [...r.columns, { ...newCol, tasks: [] }] }
              : r,
          ),
          rebalanced,
        ),
      );
    },
    onError: onMutationError("カラムの追加に失敗しました"),
  });

  const renameColumnMutation = useMutation({
    mutationFn: ({ colId, title }: { colId: number; title: string }) =>
      updateColumn(colId, title),
    onSuccess: (updated) => {
      const rename = (rows: Row[]) =>
        rows.map((r) => ({
          ...r,
          columns: r.columns.map((c) =>
            c.id === updated.id ? { ...c, title: updated.title } : c,
          ),
        }));
      setBoardRows(rename);
      updateSearchRows(queryClient, rename);
    },
    onError: onMutationError("カラム名の変更に失敗しました"),
  });

  const removeColumnMutation = useMutation({
    mutationFn: (colId: number) => deleteColumn(colId),
    onSuccess: (_result, colId) => {
      const remove = (rows: Row[]) =>
        rows.map((r) => ({
          ...r,
          columns: r.columns.filter((c) => c.id !== colId),
        }));
      setBoardRows(remove);
      updateSearchRows(queryClient, remove);
      // カラム内のタスクも削除されるため、メモの「関連タスク」を再取得させる
      void queryClient.invalidateQueries({ queryKey: queryKeys.memos.all });
    },
    onError: onMutationError("カラムの削除に失敗しました"),
  });

  const moveColumnMutation = useMutation({
    mutationFn: ({
      colId,
      newPosition,
    }: {
      colId: number;
      rowId: number;
      newPosition: number;
      optimisticRows: Row[];
    }) => moveColumnApi(colId, newPosition),
    onMutate: ({ colId, optimisticRows }) => {
      // 失敗時はボード全体ではなく、移動したカラムだけを戻すため移動前の位置を控える
      const origin = findColumnOrigin(getBoardRows(), colId);
      setRows(optimisticRows);
      return { origin };
    },
    onSuccess: ({ id, position, rebalanced = [] }) => {
      // サーバーは衝突時に並び全体を振り直すため、確定した position を反映する
      setBoardRows((rows) =>
        applyColumnPositions(rows, [{ id, position }, ...rebalanced]),
      );
    },
    onError: (err, { colId, rowId }, context) => {
      const origin = context?.origin;
      if (origin) {
        setRows((rows) => revertColumnMove(rows, colId, origin));
      }
      // 通信中にほかのカラムも動かすと手元の情報では順序を決められないため、サーバーから取り直す
      markBoardRowStale(queryClient, rowId);
      onMutationError("カラムの移動に失敗しました")(err);
    },
  });

  const addColumn = useCallback(
    async (rowId: number, title: string) => {
      const row = rowsRef.current.find((r) => r.id === rowId);
      if (!row) return false;
      const position =
        row.columns.length > 0
          ? row.columns[row.columns.length - 1].position + POSITION_GAP
          : POSITION_GAP;
      try {
        await addColumnMutation.mutateAsync({ title, position, rowId });
        return true;
      } catch {
        /* mutation onError が UI エラーを処理する */
        return false;
      }
    },
    [addColumnMutation, rowsRef],
  );

  const renameColumn = useCallback(
    async (colId: number, title: string) => {
      try {
        await renameColumnMutation.mutateAsync({ colId, title });
        return true;
      } catch {
        /* mutation onError が UI エラーを処理する */
        return false;
      }
    },
    [renameColumnMutation],
  );

  const removeColumn = useCallback(
    async (colId: number) => {
      try {
        await removeColumnMutation.mutateAsync(colId);
      } catch {
        /* mutation onError が UI エラーを処理する */
      }
    },
    [removeColumnMutation],
  );

  const moveColumn = useCallback(
    async (
      rowId: number,
      srcIndex: number,
      dstIndex: number,
      colId: number,
    ) => {
      const rows = rowsRef.current;
      const result = computeMoveColumnUpdate({
        rows,
        rowIndexById: boardIndexesRef.current.rowIndexById,
        rowId,
        srcIndex,
        dstIndex,
        colId,
      });
      if (!result) return;

      try {
        await moveColumnMutation.mutateAsync({
          colId,
          rowId,
          newPosition: result.newPosition,
          optimisticRows: result.newRows,
        });
      } catch {
        /* mutation onError が UI エラーを処理する */
      }
    },
    [boardIndexesRef, moveColumnMutation, rowsRef],
  );

  return { addColumn, renameColumn, removeColumn, moveColumn };
}
