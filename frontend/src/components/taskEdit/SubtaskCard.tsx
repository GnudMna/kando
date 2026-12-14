import { MAX_SUBTASK_CONTENT_LENGTH } from "@kando/types/validation";
import { useId } from "react";
import {
  Circle,
  CircleCheck,
  CornerDownRight,
  GripVertical,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import type { LocalSubtask, TempId } from "../../types";
import type { MutableRefObject } from "react";
import { TaskChecklistSection } from "./TaskChecklistSection";
import {
  formatDueDate,
  getDueHighlight,
  getDueStatusLabel,
  isDueDateAfterParent,
  isStartAfterDue,
} from "../../utils/dueDate";

interface SubtaskCardProps {
  subtask: LocalSubtask;
  /** 一覧内の位置(並べ替えの移動元・移動先に使う) */
  index: number;
  subtaskDragRef: MutableRefObject<number | null>;
  isDragOver: boolean;
  onDragOverIndexChange: (index: number | null) => void;
  onMove: (fromIndex: number, toIndex: number) => void;
  editingSubtaskId: number | TempId | null;
  editingSubtaskContent: string;
  onEditingSubtaskContentChange: (value: string) => void;
  onStartEditing: (subtask: LocalSubtask) => void;
  onSaveEdit: (subtaskId: number | TempId) => void;
  onCancelEdit: () => void;
  onRemove: (subtaskId: number | TempId) => void;
  onStartDateChange: (
    subtaskId: number | TempId,
    startDate: string | null,
  ) => void;
  onDueDateChange: (subtaskId: number | TempId, dueDate: string | null) => void;
  onToggleCompleted: (subtaskId: number | TempId) => void;
  parentDueDate: string | null;
  parentCompleted: boolean;
  dueSoonDays: number;
  addingChecklist: "task" | number | TempId | null;
  newChecklistContent: string;
  onNewChecklistContentChange: (value: string) => void;
  onStartAddingChecklist: (subtaskId: number | TempId) => void;
  onCancelAddingChecklist: () => void;
  onAddChecklist: (subtaskId: number | TempId) => void;
  dragStateRef: MutableRefObject<{
    parentKey: "task" | number | TempId;
    index: number;
  } | null>;
  dragOverKey: {
    parentKey: "task" | number | TempId;
    index: number;
  } | null;
  onDragOverKeyChange: (
    key: { parentKey: "task" | number | TempId; index: number } | null,
  ) => void;
  onMoveChecklist: (
    parentKey: "task" | number | TempId,
    fromIndex: number,
    toIndex: number,
  ) => void;
  onToggleChecklist: (
    itemId: number | TempId,
    type: "task" | "subtask",
    subtaskId?: number | TempId | null,
  ) => void;
  onRemoveChecklist: (
    itemId: number | TempId,
    type: "task" | "subtask",
    subtaskId?: number | TempId | null,
  ) => void;
}

/**
 * サブタスク 1 件と配下チェックリストを描画する。
 * @param props - `SubtaskCardProps`(同ファイル interface を参照)
 * @returns サブタスクカードの JSX 要素
 */
export function SubtaskCard({
  subtask,
  index,
  subtaskDragRef,
  isDragOver,
  onDragOverIndexChange,
  onMove,
  editingSubtaskId,
  editingSubtaskContent,
  onEditingSubtaskContentChange,
  onStartEditing,
  onSaveEdit,
  onCancelEdit,
  onRemove,
  onStartDateChange,
  onDueDateChange,
  onToggleCompleted,
  parentDueDate,
  parentCompleted,
  dueSoonDays,
  addingChecklist,
  newChecklistContent,
  onNewChecklistContentChange,
  onStartAddingChecklist,
  onCancelAddingChecklist,
  onAddChecklist,
  dragStateRef,
  dragOverKey,
  onDragOverKeyChange,
  onMoveChecklist,
  onToggleChecklist,
  onRemoveChecklist,
}: SubtaskCardProps) {
  const startDateInputId = useId();
  const dueDateInputId = useId();
  const dueHighlight = getDueHighlight(
    subtask.due_date,
    dueSoonDays,
    undefined,
    parentCompleted || subtask.completed,
  );
  const dueLabel = getDueStatusLabel(dueHighlight);
  const isAfterParent = isDueDateAfterParent(subtask.due_date, parentDueDate);
  const startAfterDue = isStartAfterDue(subtask.start_date, subtask.due_date);

  return (
    <div
      className={`subtask-card${isDragOver ? " subtask-drag-over" : ""}`}
      style={{ marginBottom: "0.5rem" }}
      // サブタスクのドラッグ中だけ反応する。配下のチェックリストのドラッグ(subtaskDragRef が null)は無視する
      onDragOver={(e) => {
        if (subtaskDragRef.current === null) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        onDragOverIndexChange(index);
      }}
      onDrop={(e) => {
        if (subtaskDragRef.current === null) return;
        e.preventDefault();
        onMove(subtaskDragRef.current, index);
        subtaskDragRef.current = null;
        onDragOverIndexChange(null);
      }}
    >
      <div className="subtask-header">
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.25rem",
            flex: 1,
          }}
        >
          <span
            className="subtask-drag-handle"
            draggable
            role="img"
            aria-label={`サブタスク「${subtask.content}」をドラッグして並べ替え`}
            title="ドラッグして並べ替え"
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = "move";
              // 親カードの見た目をドラッグ画像にする
              const card = e.currentTarget.closest(".subtask-card");
              if (card) e.dataTransfer.setDragImage(card, 0, 0);
              subtaskDragRef.current = index;
            }}
            onDragEnd={() => {
              subtaskDragRef.current = null;
              onDragOverIndexChange(null);
            }}
          >
            <GripVertical size={14} />
          </span>
          <CornerDownRight size={14} className="text-muted" />
          <button
            type="button"
            className="checklist-toggle"
            onClick={() => onToggleCompleted(subtask.id)}
            aria-label={`サブタスク「${subtask.content}」を${subtask.completed ? "未完了" : "完了"}にする`}
          >
            {subtask.completed ? (
              <CircleCheck size={14} className="accent" />
            ) : (
              <Circle size={14} className="text-muted" />
            )}
          </button>
          {editingSubtaskId === subtask.id ? (
            <input
              autoFocus
              className="task-content-input"
              style={{
                fontSize: "0.85rem",
                padding: "0.2rem 0.4rem",
                flex: 1,
              }}
              maxLength={MAX_SUBTASK_CONTENT_LENGTH}
              value={editingSubtaskContent}
              onChange={(e) => onEditingSubtaskContentChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") onSaveEdit(subtask.id);
                if (e.key === "Escape") {
                  e.preventDefault();
                  onCancelEdit();
                }
              }}
              onBlur={() => onSaveEdit(subtask.id)}
            />
          ) : (
            <span
              className={`subtask-title${subtask.completed ? " subtask-title-completed" : ""}`}
              style={{ cursor: "pointer", flex: 1 }}
              onClick={() => onStartEditing(subtask)}
              title="クリックして編集"
            >
              {subtask.content}
            </span>
          )}
        </div>
        <button
          type="button"
          className="action-btn"
          onClick={() => onRemove(subtask.id)}
          aria-label={`サブタスク「${subtask.content}」を削除`}
        >
          <Trash2 size={12} />
        </button>
      </div>

      <div className="subtask-due-field">
        <label htmlFor={startDateInputId} className="text-muted">
          開始
        </label>
        <input
          id={startDateInputId}
          type="date"
          className="task-content-input due-date-input"
          value={subtask.start_date ?? ""}
          max={subtask.due_date ?? undefined}
          onChange={(e) =>
            onStartDateChange(subtask.id, e.target.value || null)
          }
          aria-label={`サブタスク「${subtask.content}」の開始日`}
        />
        <label htmlFor={dueDateInputId} className="text-muted">
          期限
        </label>
        <input
          id={dueDateInputId}
          type="date"
          className="task-content-input due-date-input"
          value={subtask.due_date ?? ""}
          min={subtask.start_date ?? undefined}
          onChange={(e) => onDueDateChange(subtask.id, e.target.value || null)}
          aria-label={`サブタスク「${subtask.content}」の期限`}
        />
        {dueLabel && (
          <span
            className={`task-due-state task-due-state-${dueHighlight.status}`}
          >
            {dueLabel}
          </span>
        )}
        {startAfterDue && (
          <span className="subtask-due-warning" role="note">
            <TriangleAlert size={12} aria-hidden="true" />
            開始日が期限より後です
          </span>
        )}
        {isAfterParent && parentDueDate && (
          <span className="subtask-due-warning" role="note">
            <TriangleAlert size={12} aria-hidden="true" />
            親タスクの期限 ({formatDueDate(parentDueDate)}) より後です
          </span>
        )}
      </div>

      <TaskChecklistSection
        items={subtask.checklists}
        parentKey={subtask.id}
        subtaskContent={subtask.content}
        listStyle={{ marginLeft: "1.25rem", marginTop: "0.25rem" }}
        addButtonStyle={{ marginLeft: "1.25rem", marginTop: "0.25rem" }}
        addingChecklist={addingChecklist}
        newChecklistContent={newChecklistContent}
        onNewChecklistContentChange={onNewChecklistContentChange}
        onStartAdding={() => onStartAddingChecklist(subtask.id)}
        onCancelAdding={onCancelAddingChecklist}
        onAdd={() => onAddChecklist(subtask.id)}
        dragStateRef={dragStateRef}
        dragOverKey={dragOverKey}
        onDragOverKeyChange={onDragOverKeyChange}
        onMove={onMoveChecklist}
        onToggle={onToggleChecklist}
        onRemove={onRemoveChecklist}
      />
    </div>
  );
}
