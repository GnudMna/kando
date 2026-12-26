import { useCanEditRow } from "../../context/rowPermissionContext";
import { useState, memo, useEffect } from "react";
import { Droppable, Draggable } from "@hello-pangea/dnd";
import type { DraggableProvided } from "@hello-pangea/dnd";
import { createPortal } from "react-dom";
import { Plus, Trash2, GripVertical } from "lucide-react";
import { TaskCard } from "../TaskCard";
import type { Column, Task } from "../../types";
import { getDueHighlight } from "../../utils/dueDate";
import type { DueHighlightResult } from "../../utils/dueDate";
import { taskDragPortalTarget } from "./constants";
import { isCancelEscape, isSubmitEnter } from "../../utils/keyboard";

/** カラム内で初回に描画するタスク数(超過分は「さらに表示」)。 */
const INITIAL_VISIBLE_TASKS = 30;
const TASK_LOAD_MORE_STEP = 30;

interface BoardColumnProps {
  column: Column;
  rowId: number;
  colProvided: DraggableProvided;
  onRenameColumn: (colId: number, title: string) => Promise<void>;
  onRemoveColumn: (colId: number) => Promise<void>;
  onAddTask: (colId: number, rowId: number) => void;
  onDeleteTask: (colId: number, taskId: number) => Promise<void>;
  onCopyTask: (colId: number, taskId: number) => Promise<void>;
  onTaskUpdated: (task: Task) => void;
  onTaskPatched: (taskId: number, updater: (prev: Task) => Task) => void;
  onEditTask: (task: Task, colId: number) => void;
  taskDueHighlights: Map<number, DueHighlightResult>;
  dueSoonDays: number;
  confirmAction: (message: string, onConfirm: () => void) => void;
}

/**
 * カラムヘッダー(インライン編集)とタスク一覧を管理する memoized コンポーネント。
 * @param props - `BoardColumnProps`(同ファイル interface を参照)
 * @returns カラムの JSX 要素
 */
export const BoardColumn = memo(function BoardColumn({
  column,
  rowId,
  colProvided,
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
  confirmAction,
}: BoardColumnProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [editTitle, setEditTitle] = useState(column.title);
  const [visibleTaskCount, setVisibleTaskCount] = useState(
    INITIAL_VISIBLE_TASKS,
  );

  useEffect(() => {
    setVisibleTaskCount(INITIAL_VISIBLE_TASKS);
  }, [column.id, column.tasks.length]);

  const canEdit = useCanEditRow();
  const visibleTasks = column.tasks.slice(0, visibleTaskCount);
  const hiddenTaskCount = column.tasks.length - visibleTasks.length;

  const {
    innerRef: columnInnerRef,
    draggableProps: columnDraggableProps,
    dragHandleProps: columnDragHandleProps,
  } = colProvided;

  const handleSave = async () => {
    const title = editTitle.trim();
    if (title) await onRenameColumn(column.id, title);
    setIsEditing(false);
  };

  const handleStartEditing = () => {
    setEditTitle(column.title);
    setIsEditing(true);
  };

  return (
    <div
      className="column-container"
      ref={columnInnerRef}
      {...columnDraggableProps}
    >
      <div className="column-header">
        <div
          {...columnDragHandleProps}
          className="column-drag-handle"
          title={canEdit ? "ドラッグして並び替え" : undefined}
          hidden={!canEdit}
        >
          <GripVertical size={14} />
        </div>
        {isEditing ? (
          <input
            autoFocus
            className="column-title-input"
            value={editTitle}
            onChange={(e) => setEditTitle(e.target.value)}
            onBlur={() => void handleSave()}
            onKeyDown={(e) => {
              if (isSubmitEnter(e)) void handleSave();
              if (isCancelEscape(e)) setIsEditing(false);
            }}
          />
        ) : !canEdit ? (
          <span className="column-title">{column.title}</span>
        ) : (
          <button
            type="button"
            className="column-title board-title-button"
            title="クリックして編集"
            onClick={handleStartEditing}
          >
            {column.title}
          </button>
        )}
        <span
          className="column-count"
          title={`${column.tasks.length} 件のタスク`}
        >
          {column.tasks.length}
        </span>
        {canEdit && (
          <button
            type="button"
            className="action-btn column-delete-btn"
            aria-label={`列「${column.title}」を削除`}
            onClick={() =>
              confirmAction(
                `「${column.title}」列を削除しますか？配下のすべてのタスクも削除されます。`,
                () => void onRemoveColumn(column.id),
              )
            }
          >
            <Trash2 size={16} />
          </button>
        )}
      </div>
      {/* type を行ごとに分け、別の行のカラムへはドロップできないようにする
          (サーバーも同じ行内の移動だけを許可する) */}
      <Droppable droppableId={column.id.toString()} type={`task-${rowId}`}>
        {(taskProvided) => (
          <div
            className="column-body"
            ref={taskProvided.innerRef}
            {...taskProvided.droppableProps}
          >
            {visibleTasks.map((task, index) => (
              <Draggable
                draggableId={`task-${task.id}`}
                index={index}
                key={`task-${task.id}`}
                disableInteractiveElementBlocking
                isDragDisabled={!canEdit}
              >
                {(taskDragProvided, taskDragSnapshot) => {
                  const dueHighlight =
                    taskDueHighlights.get(task.id) ??
                    getDueHighlight(
                      task.due_date,
                      dueSoonDays,
                      undefined,
                      task.completed,
                    );
                  const dueTaskClass =
                    dueHighlight.status === "none"
                      ? ""
                      : ` task-${dueHighlight.status}`;
                  const completedClass = task.completed
                    ? " task-completed"
                    : "";
                  const taskCardNode = (
                    <div
                      className={`task-card${taskDragSnapshot.isDragging ? " task-card-dragging" : ""}${dueTaskClass}${completedClass}`}
                      ref={taskDragProvided.innerRef}
                      {...taskDragProvided.draggableProps}
                      {...taskDragProvided.dragHandleProps}
                    >
                      <TaskCard
                        task={task}
                        columnId={column.id}
                        dueHighlight={dueHighlight}
                        dueSoonDays={dueSoonDays}
                        onDeleteTask={onDeleteTask}
                        onCopyTask={onCopyTask}
                        onTaskUpdated={onTaskUpdated}
                        onTaskPatched={onTaskPatched}
                        onEditTask={onEditTask}
                      />
                    </div>
                  );

                  if (taskDragSnapshot.isDragging && taskDragPortalTarget) {
                    return createPortal(taskCardNode, taskDragPortalTarget);
                  }

                  return taskCardNode;
                }}
              </Draggable>
            ))}
            {hiddenTaskCount > 0 && (
              <button
                type="button"
                className="column-load-more-tasks text-btn text-muted"
                onClick={() =>
                  setVisibleTaskCount((count) => count + TASK_LOAD_MORE_STEP)
                }
              >
                さらに {hiddenTaskCount} 件のタスクを表示
              </button>
            )}
            {taskProvided.placeholder}
          </div>
        )}
      </Droppable>
      {canEdit && (
        <div className="column-add-task">
          <button
            type="button"
            className="column-add-task-btn"
            onClick={() => onAddTask(column.id, rowId)}
          >
            <Plus size={15} /> タスクを追加
          </button>
        </div>
      )}
    </div>
  );
});
