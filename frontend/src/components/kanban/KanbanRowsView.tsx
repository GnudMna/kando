import { RowPermissionContext } from "../../context/rowPermissionContext";
import { Fragment, type ReactNode, type RefObject } from "react";
import {
  DragDropContext,
  Droppable,
  Draggable,
  useMouseSensor,
  useKeyboardSensor,
} from "@hello-pangea/dnd";
import type { DropResult, Sensor } from "@hello-pangea/dnd";
import { useKanbanTouchSensor } from "../../hooks/useKanbanTouchSensor";
import { useReportAllRows, useVirtualRows } from "../../hooks/useVirtualRows";
import type { Row, Task } from "../../types";
import type { DueHighlightResult } from "../../utils/dueDate";
import { isE2eTestMode } from "../../utils/e2e";
import { BoardColumn } from "./BoardColumn";
import { BoardRowHeader } from "./BoardRowHeader";
import { RowPlaceholder } from "./RowPlaceholder";

/** かんばんの行の高さの見積もり (px) */
const KANBAN_ROW_ESTIMATE = 360;

const NO_UNLOADED_ROWS: ReadonlySet<number> = new Set();

interface KanbanRowsViewProps {
  rows: Row[];
  /** 中身を取得していない行の ID。読み込み中の枠で表示する */
  unloadedRowIds?: ReadonlySet<number>;
  /** 表示範囲の行 ID を受け取る。中身の取得に使う */
  onVisibleRowsChange?: (rowIds: number[]) => void;
  /** この値が変わったら、その行までスクロールする */
  scrollToRowId?: number | null;
  dragSurfaceRef: RefObject<HTMLDivElement | null>;
  onDragEnd: (result: DropResult) => Promise<void>;
  editingRowTitles: ReadonlyMap<number, string>;
  onEditingRowTitleChange: (rowId: number, title: string | null) => void;
  onSaveRowTitle: (rowId: number) => Promise<void>;
  addingColumnRowId: number | null;
  newColumnTitle: string;
  isSubmittingColumn: boolean;
  onNewColumnTitleChange: (value: string) => void;
  onSubmitAddColumn: () => void;
  onCancelAddColumn: () => void;
  onStartAddColumn: (rowId: number) => void;
  onRemoveRow: (rowId: number) => Promise<void>;
  confirmAction: (message: string, onConfirm: () => void) => void;
  onRenameColumn: (colId: number, title: string) => Promise<boolean>;
  onRemoveColumn: (colId: number) => Promise<void>;
  onAddTask: (colId: number, rowId: number) => void;
  onDeleteTask: (colId: number, taskId: number) => Promise<void>;
  onCopyTask: (colId: number, taskId: number) => Promise<void>;
  onTaskUpdated: (task: Task) => void;
  onTaskPatched: (taskId: number, updater: (prev: Task) => Task) => void;
  onEditTask: (task: Task, colId: number) => void;
  taskDueHighlights: Map<number, DueHighlightResult>;
  dueSoonDays: number;
}

const kanbanDragSensors: Sensor[] = [
  useMouseSensor,
  useKeyboardSensor,
  useKanbanTouchSensor,
];

type KanbanRowBlockProps = {
  row: Row;
  editingRowTitles: ReadonlyMap<number, string>;
  onEditingRowTitleChange: (rowId: number, title: string | null) => void;
  onSaveRowTitle: (rowId: number) => Promise<void>;
  addingColumnRowId: number | null;
  newColumnTitle: string;
  isSubmittingColumn: boolean;
  onNewColumnTitleChange: (value: string) => void;
  onSubmitAddColumn: () => void;
  onCancelAddColumn: () => void;
  onStartAddColumn: (rowId: number) => void;
  onRemoveRow: (rowId: number) => Promise<void>;
  confirmAction: (message: string, onConfirm: () => void) => void;
  onRenameColumn: (colId: number, title: string) => Promise<boolean>;
  onRemoveColumn: (colId: number) => Promise<void>;
  onAddTask: (colId: number, rowId: number) => void;
  onDeleteTask: (colId: number, taskId: number) => Promise<void>;
  onCopyTask: (colId: number, taskId: number) => Promise<void>;
  onTaskUpdated: (task: Task) => void;
  onTaskPatched: (taskId: number, updater: (prev: Task) => Task) => void;
  onEditTask: (task: Task, colId: number) => void;
  taskDueHighlights: Map<number, DueHighlightResult>;
  dueSoonDays: number;
};

/**
 * 1行分のかんばんブロックを描画する。
 */
function KanbanRowBlock({
  row,
  editingRowTitles,
  onEditingRowTitleChange,
  onSaveRowTitle,
  addingColumnRowId,
  newColumnTitle,
  isSubmittingColumn,
  onNewColumnTitleChange,
  onSubmitAddColumn,
  onCancelAddColumn,
  onStartAddColumn,
  onRemoveRow,
  confirmAction,
  onRenameColumn,
  onRemoveColumn,
  onAddTask,
  onDeleteTask,
  onCopyTask,
  onTaskUpdated,
  onTaskPatched,
  onEditTask,
  taskDueHighlights,
  dueSoonDays,
}: KanbanRowBlockProps) {
  return (
    <RowPermissionContext.Provider value={row.permission}>
      <div className="board-row">
        <BoardRowHeader
          row={row}
          editingRowTitles={editingRowTitles}
          onEditingRowTitleChange={onEditingRowTitleChange}
          onSaveRowTitle={onSaveRowTitle}
          addingColumnRowId={addingColumnRowId}
          newColumnTitle={newColumnTitle}
          isSubmittingColumn={isSubmittingColumn}
          onNewColumnTitleChange={onNewColumnTitleChange}
          onSubmitAddColumn={onSubmitAddColumn}
          onCancelAddColumn={onCancelAddColumn}
          onStartAddColumn={onStartAddColumn}
          onRemoveRow={onRemoveRow}
          confirmAction={confirmAction}
        />
        <Droppable
          droppableId={`row-${row.id}`}
          type="column"
          direction="horizontal"
        >
          {(colsProvided) => (
            <div
              className="board-row-columns"
              ref={colsProvided.innerRef}
              {...colsProvided.droppableProps}
            >
              {row.columns.map((column, colIndex) => (
                <Draggable
                  key={column.id}
                  draggableId={`col-${column.id}`}
                  index={colIndex}
                  isDragDisabled={row.permission !== "edit"}
                >
                  {(colProvided) => (
                    <BoardColumn
                      column={column}
                      rowId={row.id}
                      colProvided={colProvided}
                      onRenameColumn={onRenameColumn}
                      onRemoveColumn={onRemoveColumn}
                      onAddTask={onAddTask}
                      onDeleteTask={onDeleteTask}
                      onCopyTask={onCopyTask}
                      onTaskUpdated={onTaskUpdated}
                      onTaskPatched={onTaskPatched}
                      onEditTask={onEditTask}
                      taskDueHighlights={taskDueHighlights}
                      dueSoonDays={dueSoonDays}
                      confirmAction={confirmAction}
                    />
                  )}
                </Draggable>
              ))}
              {colsProvided.placeholder}
            </div>
          )}
        </Droppable>
      </div>
    </RowPermissionContext.Provider>
  );
}

/**
 * かんばん表示(行・カラム・タスクの DnD)を行単位仮想スクロールで描画する。
 * @param props - `KanbanRowsViewProps`(同ファイル interface を参照)
 * @returns かんばん行ビューの JSX 要素
 */
export function KanbanRowsView({
  rows,
  unloadedRowIds = NO_UNLOADED_ROWS,
  onVisibleRowsChange,
  scrollToRowId = null,
  dragSurfaceRef,
  onDragEnd,
  editingRowTitles,
  onEditingRowTitleChange,
  onSaveRowTitle,
  addingColumnRowId,
  newColumnTitle,
  isSubmittingColumn,
  onNewColumnTitleChange,
  onSubmitAddColumn,
  onCancelAddColumn,
  onStartAddColumn,
  onRemoveRow,
  confirmAction,
  onRenameColumn,
  onRemoveColumn,
  onAddTask,
  onDeleteTask,
  onCopyTask,
  onTaskUpdated,
  onTaskPatched,
  onEditTask,
  taskDueHighlights,
  dueSoonDays,
}: KanbanRowsViewProps) {
  const rowBlockProps: Omit<KanbanRowBlockProps, "row"> = {
    editingRowTitles,
    onEditingRowTitleChange,
    onSaveRowTitle,
    addingColumnRowId,
    newColumnTitle,
    isSubmittingColumn,
    onNewColumnTitleChange,
    onSubmitAddColumn,
    onCancelAddColumn,
    onStartAddColumn,
    onRemoveRow,
    confirmAction,
    onRenameColumn,
    onRemoveColumn,
    onAddTask,
    onDeleteTask,
    onCopyTask,
    onTaskUpdated,
    onTaskPatched,
    onEditTask,
    taskDueHighlights,
    dueSoonDays,
  };

  const dragContext = (content: ReactNode) => (
    <DragDropContext
      sensors={kanbanDragSensors}
      enableDefaultSensors={false}
      onBeforeDragStart={() => {
        dragSurfaceRef.current?.classList.add("is-dragging");
      }}
      onDragEnd={(result) => {
        dragSurfaceRef.current?.classList.remove("is-dragging");
        void onDragEnd(result);
      }}
    >
      {content}
    </DragDropContext>
  );

  const renderRow = (row: Row) =>
    unloadedRowIds.has(row.id) ? (
      <RowPlaceholder row={row} minHeight={KANBAN_ROW_ESTIMATE} />
    ) : (
      <KanbanRowBlock row={row} {...rowBlockProps} />
    );

  if (isE2eTestMode) {
    return (
      <AllKanbanRows
        rows={rows}
        renderRow={renderRow}
        onVisibleRowsChange={onVisibleRowsChange}
        dragContext={dragContext}
      />
    );
  }

  return (
    <VirtualizedKanbanRows
      rows={rows}
      renderRow={renderRow}
      onVisibleRowsChange={onVisibleRowsChange}
      scrollToRowId={scrollToRowId}
      dragSurfaceRef={dragSurfaceRef}
      onDragEnd={onDragEnd}
    />
  );
}

/** 仮想化せずに全行を描画する (E2E 用)。 */
function AllKanbanRows({
  rows,
  renderRow,
  onVisibleRowsChange,
  dragContext,
}: {
  rows: Row[];
  renderRow: (row: Row) => ReactNode;
  onVisibleRowsChange?: (rowIds: number[]) => void;
  dragContext: (content: ReactNode) => ReactNode;
}) {
  useReportAllRows(rows, onVisibleRowsChange);
  return dragContext(
    <div className="kanban-rows">
      {rows.map((row) => (
        <Fragment key={row.id}>{renderRow(row)}</Fragment>
      ))}
    </div>,
  );
}

function VirtualizedKanbanRows({
  rows,
  renderRow,
  onVisibleRowsChange,
  scrollToRowId,
  dragSurfaceRef,
  onDragEnd,
}: {
  rows: Row[];
  renderRow: (row: Row) => ReactNode;
  onVisibleRowsChange?: (rowIds: number[]) => void;
  scrollToRowId: number | null;
  dragSurfaceRef: RefObject<HTMLDivElement | null>;
  onDragEnd: (result: DropResult) => Promise<void>;
}) {
  const { listRef, virtualizer, scrollMargin } = useVirtualRows({
    rows,
    estimateSize: KANBAN_ROW_ESTIMATE,
    onVisibleRowsChange,
    scrollToRowId,
  });

  return (
    <DragDropContext
      sensors={kanbanDragSensors}
      enableDefaultSensors={false}
      onBeforeDragStart={() => {
        dragSurfaceRef.current?.classList.add("is-dragging");
      }}
      onDragEnd={(result) => {
        dragSurfaceRef.current?.classList.remove("is-dragging");
        void onDragEnd(result);
      }}
    >
      <div
        ref={listRef}
        className="kanban-rows kanban-rows-virtual"
        style={{ height: virtualizer.getTotalSize(), position: "relative" }}
      >
        {virtualizer.getVirtualItems().map((virtualRow) => {
          const row = rows[virtualRow.index];
          return (
            <div
              key={row.id}
              data-index={virtualRow.index}
              ref={virtualizer.measureElement}
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: "100%",
                transform: `translateY(${virtualRow.start - scrollMargin}px)`,
              }}
            >
              {renderRow(row)}
            </div>
          );
        })}
      </div>
    </DragDropContext>
  );
}
