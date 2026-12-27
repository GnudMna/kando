import {
  useState,
  useCallback,
  useMemo,
  useEffect,
  useRef,
  useDeferredValue,
  type ReactNode,
} from "react";
import type { DropResult } from "@hello-pangea/dnd";
import type { Row, Task, ViewMode } from "../types";
import { fetchTask, type TaskSnapshotPayload } from "../api/tasks";
import { useMemoMutations } from "./useMemos";
import { useInlineAdd } from "./useInlineAdd";
import { countTasks } from "../utils/taskSearch";
import { taskNeedsDetailLoad } from "../utils/taskSummary";
import { useBoardSearch } from "./useBoard/useBoardSearch";
import type { useBoard } from "./useBoard";
import type {
  ConfirmState,
  EditingTask,
  OpenEditingTask,
} from "../components/kanban/types";
import { BoardRowHeader } from "../components/kanban/BoardRowHeader";
import {
  getDueHighlight,
  DEFAULT_DUE_SOON_DAYS,
  DUE_SOON_DAYS_STORAGE_KEY,
  normalizeDueSoonDays,
} from "../utils/dueDate";
import { useAppNavigation } from "../context/useAppNavigation";
import { useOperationError } from "../context/useOperationError";

type BoardApi = ReturnType<typeof useBoard>;

/** 新規タスクの下書きに設定する初期のタスク内容。 */
const DRAFT_TASK_CONTENT = "新しいタスク";

/**
 * KanbanBoard の UI 状態と操作ハンドラーを管理する。
 * @param board - `useBoard` の戻り値
 * @returns ボード UI 向けの state とハンドラー
 */
export function useKanbanBoardState(board: BoardApi) {
  const {
    rows,
    unloadedCounts,
    addRow,
    renameRow,
    removeRow,
    addColumn,
    renameColumn,
    removeColumn,
    createTaskFromSnapshot,
    removeTask,
    copyTask,
    updateTask,
    patchTask,
    moveTask,
    moveColumn,
  } = board;

  const [viewMode, setViewMode] = useState<ViewMode>("kanban");
  const [searchQuery, setSearchQuery] = useState("");
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [dueSoonDays, setDueSoonDays] = useState<number>(() => {
    if (typeof window === "undefined") return DEFAULT_DUE_SOON_DAYS;
    const stored = window.localStorage.getItem(DUE_SOON_DAYS_STORAGE_KEY);
    if (stored === null) return DEFAULT_DUE_SOON_DAYS;
    return normalizeDueSoonDays(Number(stored));
  });
  // 編集画面で開いているタスク(current)と、切り替えを待っているタスク(pending)
  const [editor, setEditor] = useState<{
    current: OpenEditingTask | null;
    pending: OpenEditingTask | null;
  }>({ current: null, pending: null });
  const editingTask = editor.current;
  const sessionIdRef = useRef(0);
  // 編集中の行名 (行 ID → 入力値)。保存に失敗した入力が、別の行の編集で消えないよう行ごとに持つ
  const [editingRowTitles, setEditingRowTitles] = useState<
    ReadonlyMap<number, string>
  >(new Map());
  // 保存の応答待ちの入力値。同じ内容の再送信 (Enter の直後の blur) を止める
  const savingRowTitlesRef = useRef(new Map<number, string>());
  const [isAddingRow, setIsAddingRow] = useState(false);
  const {
    title: newRowTitle,
    setTitle: setNewRowTitle,
    isSubmitting: isSubmittingRow,
    reset: resetNewRow,
    submit: submitNewRow,
  } = useInlineAdd();
  const [addingColumnRowId, setAddingColumnRowId] = useState<number | null>(
    null,
  );
  const {
    title: newColumnTitle,
    setTitle: setNewColumnTitle,
    isSubmitting: isSubmittingColumn,
    reset: resetNewColumn,
    submit: submitNewColumn,
  } = useInlineAdd();
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const rowsRef = useRef(rows);
  const { registerOpenTaskHandler } = useAppNavigation();
  const { reportError } = useOperationError();
  const { syncTaskLinks } = useMemoMutations();

  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);

  const isSearchActive = searchQuery.trim().length > 0;
  const isDeferredSearchActive = deferredSearchQuery.trim().length > 0;
  const {
    searchRows,
    isSearchTruncated,
    isSearchLoading,
    isSearchError,
    retrySearch,
  } = useBoardSearch(deferredSearchQuery);
  const highlightSourceRows = isDeferredSearchActive ? searchRows : rows;

  const taskDueHighlights = useMemo(() => {
    const map = new Map<number, ReturnType<typeof getDueHighlight>>();
    for (const row of highlightSourceRows) {
      for (const column of row.columns) {
        for (const task of column.tasks) {
          map.set(
            task.id,
            getDueHighlight(
              task.due_date,
              dueSoonDays,
              undefined,
              task.completed,
            ),
          );
        }
      }
    }
    return map;
  }, [highlightSourceRows, dueSoonDays]);

  const activeRows = isDeferredSearchActive ? searchRows : rows;
  const activeViewMode: ViewMode = isSearchActive ? "list" : viewMode;
  const matchedTaskCount = useMemo(
    () => (isDeferredSearchActive ? countTasks(searchRows) : 0),
    [isDeferredSearchActive, searchRows],
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(DUE_SOON_DAYS_STORAGE_KEY, String(dueSoonDays));
  }, [dueSoonDays]);

  const confirmAction = useCallback(
    (message: string, onConfirm: () => void) => {
      setConfirmState({ message, onConfirm });
    },
    [],
  );

  const handleConfirm = useCallback(() => {
    confirmState?.onConfirm();
    setConfirmState(null);
  }, [confirmState]);

  const handleDragEnd = useCallback(
    async (result: DropResult) => {
      const { destination, source, draggableId, type } = result;
      if (!destination) return;
      if (
        destination.droppableId === source.droppableId &&
        destination.index === source.index
      ) {
        return;
      }

      if (type === "column") {
        const colId = parseInt(draggableId.replace("col-", ""), 10);
        const rowId = parseInt(source.droppableId.replace("row-", ""), 10);
        await moveColumn(rowId, source.index, destination.index, colId);
        return;
      }

      const taskId = parseInt(draggableId.replace("task-", ""), 10);
      await moveTask(
        source.droppableId,
        destination.droppableId,
        source.index,
        destination.index,
        taskId,
      );
    },
    [moveTask, moveColumn],
  );

  const startAddRow = useCallback(() => {
    setAddingColumnRowId(null);
    resetNewColumn();
    setIsAddingRow(true);
    resetNewRow();
  }, [resetNewColumn, resetNewRow]);

  const cancelAddRow = useCallback(() => {
    setIsAddingRow(false);
    resetNewRow();
  }, [resetNewRow]);

  const submitAddRow = useCallback(
    () => submitNewRow(addRow, cancelAddRow),
    [addRow, cancelAddRow, submitNewRow],
  );

  const startAddColumn = useCallback(
    (rowId: number) => {
      setAddingColumnRowId(rowId);
      resetNewColumn();
    },
    [resetNewColumn],
  );

  const cancelAddColumn = useCallback(() => {
    setAddingColumnRowId(null);
    resetNewColumn();
  }, [resetNewColumn]);

  const submitAddColumn = useCallback(async () => {
    if (addingColumnRowId === null) return;
    await submitNewColumn(
      (title) => addColumn(addingColumnRowId, title),
      cancelAddColumn,
    );
  }, [addColumn, addingColumnRowId, cancelAddColumn, submitNewColumn]);

  const setEditingRowTitle = useCallback(
    (rowId: number, title: string | null) => {
      setEditingRowTitles((current) => {
        const next = new Map(current);
        if (title === null) next.delete(rowId);
        else next.set(rowId, title);
        return next;
      });
    },
    [],
  );

  const handleSaveRowTitle = useCallback(
    async (rowId: number) => {
      const input = editingRowTitles.get(rowId);
      const saving = savingRowTitlesRef.current;
      if (input === undefined || saving.get(rowId) === input) return;
      const title = input.trim();
      if (title) {
        saving.set(rowId, input);
        const renamed = await renameRow(rowId, title);
        if (saving.get(rowId) === input) saving.delete(rowId);
        // 失敗したら入力した内容を残し、再試行できるようにする
        if (!renamed) return;
      }
      // 応答待ちの間に入力が変わっていたら閉じない
      setEditingRowTitles((current) => {
        if (current.get(rowId) !== input) return current;
        const next = new Map(current);
        next.delete(rowId);
        return next;
      });
    },
    [editingRowTitles, renameRow],
  );

  /**
   * タスクを編集画面で開く。別のタスクを開いている場合は切り替え待ちにして、
   * 未保存の入力を確認できる編集画面の側で切り替える。
   * @param next - 開くタスク
   */
  const openEditor = useCallback((next: EditingTask) => {
    sessionIdRef.current += 1;
    const opened = { ...next, sessionId: sessionIdRef.current };
    setEditor(({ current }) => {
      if (!current) return { current: opened, pending: null };
      // 開いているタスクをもう一度開いた場合は、入力中の画面をそのまま使う
      const isSameTask =
        !current.isNew && !opened.isNew && current.task.id === opened.task.id;
      return { current, pending: isSameTask ? null : opened };
    });
  }, []);

  const handleAddTask = useCallback(
    (colId: number, rowId: number) => {
      // サーバーへは保存時に初めて作成する。破棄しても空のタスクが残らない
      openEditor({
        task: {
          id: 0,
          column_id: colId,
          content: DRAFT_TASK_CONTENT,
          start_date: null,
          due_date: null,
          position: 0,
          completed: false,
          revision: 0,
          subtasks: [],
          checklists: [],
          comments: [],
        },
        colId,
        rowId,
        isNew: true,
      });
    },
    [openEditor],
  );

  const handleCreateTask = useCallback(
    async (payload: TaskSnapshotPayload, memoIds: number[]): Promise<Task> => {
      if (!editingTask?.isNew || editingTask.rowId === undefined) {
        throw new Error("新規タスクの編集中ではありません");
      }
      const saved = await createTaskFromSnapshot(
        editingTask.colId,
        editingTask.rowId,
        payload,
      );
      // タスクは作成済みのため、紐付け失敗は保存失敗にせず通知のみ行う
      const failed = await syncTaskLinks(saved.id, {
        link: memoIds,
        unlink: [],
      });
      if (failed) {
        reportError("関連メモの紐付けに失敗しました", failed.reason);
      }
      return saved;
    },
    [createTaskFromSnapshot, editingTask, reportError, syncTaskLinks],
  );

  const handleDeleteTask = useCallback(
    async (colId: number, taskId: number) => {
      await removeTask(colId, taskId);
    },
    [removeTask],
  );

  const handleCopyTask = useCallback(
    async (colId: number, taskId: number) => {
      await copyTask(colId, taskId);
    },
    [copyTask],
  );

  const handleEditTask = useCallback(
    async (task: Task, colId: number) => {
      if (taskNeedsDetailLoad(task)) {
        try {
          const full = await fetchTask(task.id);
          updateTask(full);
          openEditor({ task: full, colId, isNew: false });
          return;
        } catch (err) {
          reportError("タスク詳細の読み込みに失敗しました", err);
          return;
        }
      }
      openEditor({ task, colId, isNew: false });
    },
    [updateTask, reportError, openEditor],
  );

  useEffect(() => {
    return registerOpenTaskHandler((taskId) => {
      for (const row of rowsRef.current) {
        for (const col of row.columns) {
          const task = col.tasks.find((t) => t.id === taskId);
          if (task) {
            void handleEditTask(task, col.id);
            return;
          }
        }
      }
      // 中身を未取得の行にあるタスクはボード上に無いため、サーバーから直接取得する
      void (async () => {
        try {
          const full = await fetchTask(taskId);
          openEditor({ task: full, colId: full.column_id, isNew: false });
        } catch (err) {
          reportError("タスク詳細の読み込みに失敗しました", err);
        }
      })();
    });
  }, [registerOpenTaskHandler, handleEditTask, reportError, openEditor]);

  const boardStats = useMemo(() => {
    // 中身を未取得の行は、行の目次にある件数で数える
    let totalColumns = unloadedCounts.columns;
    let totalTasks = unloadedCounts.tasks;

    for (const row of rows) {
      totalColumns += row.columns.length;
      for (const column of row.columns) {
        totalTasks += column.tasks.length;
      }
    }

    return {
      rows: rows.length,
      columns: totalColumns,
      tasks: totalTasks,
    };
  }, [rows, unloadedCounts]);

  /**
   * 編集画面を閉じる。切り替え待ちのタスクがあれば続けて開く。
   * @param sessionId - 閉じる画面の識別子。切り替え前の画面の保存が後から終わっても、
   *   今の画面は閉じない
   */
  const handleCloseTaskModal = useCallback((sessionId: number) => {
    setEditor((prev) =>
      prev.current?.sessionId === sessionId
        ? { current: prev.pending, pending: null }
        : prev,
    );
  }, []);

  const handleSwitchTask = useCallback(() => {
    setEditor((prev) =>
      prev.pending ? { current: prev.pending, pending: null } : prev,
    );
  }, []);

  const handleCancelSwitchTask = useCallback(() => {
    setEditor((prev) => ({ ...prev, pending: null }));
  }, []);

  const renderRowHeader = useCallback(
    (row: Row, extraActions?: ReactNode) => (
      <BoardRowHeader
        row={row}
        extraActions={extraActions}
        editingRowTitles={editingRowTitles}
        onEditingRowTitleChange={setEditingRowTitle}
        onSaveRowTitle={handleSaveRowTitle}
        addingColumnRowId={addingColumnRowId}
        newColumnTitle={newColumnTitle}
        onNewColumnTitleChange={setNewColumnTitle}
        isSubmittingColumn={isSubmittingColumn}
        onSubmitAddColumn={() => void submitAddColumn()}
        onCancelAddColumn={cancelAddColumn}
        onStartAddColumn={startAddColumn}
        onRemoveRow={removeRow}
        confirmAction={confirmAction}
      />
    ),
    [
      addingColumnRowId,
      cancelAddColumn,
      confirmAction,
      editingRowTitles,
      handleSaveRowTitle,
      isSubmittingColumn,
      newColumnTitle,
      removeRow,
      setEditingRowTitle,
      setNewColumnTitle,
      startAddColumn,
      submitAddColumn,
    ],
  );

  return {
    viewMode,
    setViewMode,
    searchQuery,
    setSearchQuery,
    dueSoonDays,
    setDueSoonDays,
    editingTask,
    isSwitchingTask: editor.pending !== null,
    handleSwitchTask,
    handleCancelSwitchTask,
    isAddingRow,
    newRowTitle,
    setNewRowTitle,
    isSubmittingRow,
    confirmState,
    setConfirmState,
    taskDueHighlights,
    isSearchActive,
    isDeferredSearchActive,
    isSearchLoading,
    isSearchTruncated,
    isSearchError,
    retrySearch,
    activeRows,
    activeViewMode,
    matchedTaskCount,
    boardStats,
    confirmAction,
    handleConfirm,
    handleDragEnd,
    startAddRow,
    cancelAddRow,
    submitAddRow,
    editingRowTitles,
    setEditingRowTitle,
    addingColumnRowId,
    newColumnTitle,
    setNewColumnTitle,
    isSubmittingColumn,
    submitAddColumn,
    cancelAddColumn,
    startAddColumn,
    handleSaveRowTitle,
    handleAddTask,
    handleCreateTask,
    handleDeleteTask,
    handleCopyTask,
    handleEditTask,
    handleCloseTaskModal,
    renderRowHeader,
    renameColumn,
    removeColumn,
    removeRow,
    updateTask,
    patchTask,
  };
}
