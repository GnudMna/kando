import { lazy, Suspense, useMemo, useRef } from "react";
import { RowOrderContext, type RowOrder } from "../../context/rowOrderContext";
import { useBoard } from "../../hooks/useBoard";
import { useKanbanBoardState } from "../../hooks/useKanbanBoardState";
import { BoardToolbar } from "./BoardToolbar";
import { BoardEmptyState } from "./BoardEmptyState";
import { BoardLoadError } from "./BoardLoadError";
import { BoardSearchError } from "./BoardSearchError";
import { KanbanRowsView } from "./KanbanRowsView";
import { ConfirmDialog } from "../ConfirmDialog";
import { useCurrentUser } from "../../context/useCurrentUser";

const TaskEditModal = lazy(() =>
  import("../TaskEditModal").then((m) => ({ default: m.TaskEditModal })),
);
const ListView = lazy(() =>
  import("../list/ListView").then((m) => ({ default: m.ListView })),
);
const GanttView = lazy(() =>
  import("../gantt/GanttView").then((m) => ({ default: m.GanttView })),
);

/**
 * かんばんボードのメインコンポーネント。
 * 行・カラム・タスクのレンダリング、ドラッグ&ドロップ操作、カンバン・リスト・ガントチャート表示の切り替え、
 * タスク編集モーダルおよび削除確認ダイアログの表示を管理する。
 * @returns かんばんボード UI の JSX 要素
 */
export function KanbanBoard() {
  const board = useBoard();
  const {
    isLoading,
    loadFailed,
    reload,
    rows,
    unloadedRowIds,
    loadVisibleRows,
    lastAddedRowId,
    moveRow,
    isMovingRow,
  } = board;
  const boardWrapperRef = useRef<HTMLDivElement>(null);
  const {
    isAddingRow,
    newRowTitle,
    isSubmittingRow,
    setNewRowTitle,
    submitAddRow,
    cancelAddRow,
    startAddRow,
    searchQuery,
    setSearchQuery,
    isSearchActive,
    dueSoonDays,
    setDueSoonDays,
    boardStats,
    matchedTaskCount,
    isDeferredSearchActive,
    isSearchLoading,
    isSearchTruncated,
    isSearchError,
    retrySearch,
    activeViewMode,
    setViewMode,
    activeRows,
    editingRowTitles,
    setEditingRowTitle,
    handleSaveRowTitle,
    addingColumnRowId,
    newColumnTitle,
    isSubmittingColumn,
    setNewColumnTitle,
    submitAddColumn,
    cancelAddColumn,
    startAddColumn,
    removeRow,
    confirmAction,
    renameColumn,
    removeColumn,
    handleAddTask,
    handleDeleteTask,
    handleCopyTask,
    handleEditTask,
    updateTask,
    patchTask,
    handleDragEnd,
    taskDueHighlights,
    editingTask,
    handleCloseTaskModal,
    isSwitchingTask,
    handleSwitchTask,
    handleCancelSwitchTask,
    handleCreateTask,
    confirmState,
    setConfirmState,
    handleConfirm,
    renderRowHeader,
  } = useKanbanBoardState(board);
  const currentUser = useCurrentUser();

  // 検索結果はボードとは別に取得済みのため、行の読み込みは通常の表示のときだけ行う
  const rowLoadingProps = isDeferredSearchActive
    ? {}
    : {
        unloadedRowIds,
        onVisibleRowsChange: loadVisibleRows,
        scrollToRowId: lastAddedRowId,
      };

  // 検索結果は一部の行だけなので、並べ替えは通常の表示のときだけ行う
  const rowOrder = useMemo<RowOrder | null>(
    () =>
      isDeferredSearchActive
        ? null
        : {
            firstRowId: rows[0]?.id,
            lastRowId: rows[rows.length - 1]?.id,
            isMoving: isMovingRow,
            moveRow,
          },
    [isDeferredSearchActive, rows, isMovingRow, moveRow],
  );

  if (isLoading) {
    return <div className="kanban-wrapper kanban-loading">読み込み中…</div>;
  }

  const taskRow = editingTask
    ? activeRows.find((row) =>
        row.columns.some((column) => column.id === editingTask.colId),
      )
    : undefined;

  // 失敗して表示できる結果が無い状態。「該当なし」とは区別する
  const searchFailed =
    isDeferredSearchActive && isSearchError && activeRows.length === 0;

  return (
    <div className="kanban-wrapper" ref={boardWrapperRef}>
      {!loadFailed && (
        <BoardToolbar
          isAddingRow={isAddingRow}
          newRowTitle={newRowTitle}
          isSubmittingRow={isSubmittingRow}
          onNewRowTitleChange={setNewRowTitle}
          onSubmitAddRow={() => void submitAddRow()}
          onCancelAddRow={cancelAddRow}
          onStartAddRow={startAddRow}
          searchQuery={searchQuery}
          onSearchQueryChange={setSearchQuery}
          isSearchActive={isSearchActive}
          dueSoonDays={dueSoonDays}
          onDueSoonDaysChange={setDueSoonDays}
          boardStats={boardStats}
          matchedTaskCount={searchFailed ? null : matchedTaskCount}
          isSearchTruncated={isSearchTruncated}
          isDeferredSearchActive={isDeferredSearchActive}
          activeViewMode={activeViewMode}
          onViewModeChange={setViewMode}
        />
      )}

      <RowOrderContext.Provider value={rowOrder}>
        {loadFailed ? (
          <BoardLoadError onRetry={reload} />
        ) : rows.length === 0 ? (
          <BoardEmptyState
            variant="no-rows"
            isAddingRow={isAddingRow}
            newRowTitle={newRowTitle}
            isSubmittingRow={isSubmittingRow}
            onNewRowTitleChange={setNewRowTitle}
            onSubmitAddRow={() => void submitAddRow()}
            onCancelAddRow={cancelAddRow}
            onStartAddRow={startAddRow}
            onClearSearch={() => setSearchQuery("")}
          />
        ) : activeRows.length === 0 && isSearchLoading ? (
          <div className="kanban-wrapper kanban-loading">検索中…</div>
        ) : searchFailed ? (
          <BoardSearchError
            onRetry={retrySearch}
            onClearSearch={() => setSearchQuery("")}
          />
        ) : activeRows.length === 0 ? (
          <BoardEmptyState
            variant="no-search-results"
            isAddingRow={isAddingRow}
            newRowTitle={newRowTitle}
            isSubmittingRow={isSubmittingRow}
            onNewRowTitleChange={setNewRowTitle}
            onSubmitAddRow={() => void submitAddRow()}
            onCancelAddRow={cancelAddRow}
            onStartAddRow={startAddRow}
            onClearSearch={() => setSearchQuery("")}
          />
        ) : activeViewMode === "kanban" ? (
          <KanbanRowsView
            rows={activeRows}
            {...rowLoadingProps}
            dragSurfaceRef={boardWrapperRef}
            onDragEnd={handleDragEnd}
            editingRowTitles={editingRowTitles}
            onEditingRowTitleChange={setEditingRowTitle}
            onSaveRowTitle={handleSaveRowTitle}
            addingColumnRowId={addingColumnRowId}
            newColumnTitle={newColumnTitle}
            isSubmittingColumn={isSubmittingColumn}
            onNewColumnTitleChange={setNewColumnTitle}
            onSubmitAddColumn={() => void submitAddColumn()}
            onCancelAddColumn={cancelAddColumn}
            onStartAddColumn={startAddColumn}
            onRemoveRow={removeRow}
            confirmAction={confirmAction}
            onRenameColumn={renameColumn}
            onRemoveColumn={removeColumn}
            onAddTask={handleAddTask}
            onDeleteTask={handleDeleteTask}
            onCopyTask={handleCopyTask}
            onTaskUpdated={updateTask}
            onTaskPatched={patchTask}
            onEditTask={handleEditTask}
            taskDueHighlights={taskDueHighlights}
            dueSoonDays={dueSoonDays}
          />
        ) : activeViewMode === "gantt" ? (
          <Suspense fallback={null}>
            <GanttView
              rows={activeRows}
              {...rowLoadingProps}
              onRowHeaderRender={renderRowHeader}
              onTaskClick={handleEditTask}
              onTaskPatched={patchTask}
            />
          </Suspense>
        ) : (
          <Suspense fallback={null}>
            <ListView
              rows={activeRows}
              {...rowLoadingProps}
              taskDueHighlights={taskDueHighlights}
              dueSoonDays={dueSoonDays}
              onRowHeaderRender={renderRowHeader}
              onTaskClick={handleEditTask}
              onDeleteTask={handleDeleteTask}
              onCopyTask={handleCopyTask}
              onAddTask={handleAddTask}
              canAddTask={!isSearchActive && !isDeferredSearchActive}
              onTaskUpdated={updateTask}
              onTaskPatched={patchTask}
            />
          </Suspense>
        )}
      </RowOrderContext.Provider>

      {editingTask && (
        <Suspense fallback={null}>
          <TaskEditModal
            // タスクを切り替えたら、前のタスクの編集内容を引き継がないよう作り直す
            key={editingTask.sessionId}
            task={editingTask.task}
            onClose={() => handleCloseTaskModal(editingTask.sessionId)}
            isSwitchRequested={isSwitchingTask}
            onSwitch={handleSwitchTask}
            onCancelSwitch={handleCancelSwitchTask}
            onTaskUpdated={updateTask}
            onCreate={editingTask.isNew ? handleCreateTask : undefined}
            dueSoonDays={dueSoonDays}
            permission={
              // 中身を未取得の行のタスクはボード上に無いため、取得結果の権限を使う
              taskRow?.permission ?? editingTask.task.permission
            }
            isRowOwner={
              // 権限と同じく、行がボード上に無ければ取得結果を使う
              taskRow
                ? taskRow.user_id === currentUser?.id
                : editingTask.task.is_row_owner
            }
          />
        </Suspense>
      )}

      {confirmState && (
        <ConfirmDialog
          message={confirmState.message}
          onConfirm={handleConfirm}
          onCancel={() => setConfirmState(null)}
        />
      )}
    </div>
  );
}
