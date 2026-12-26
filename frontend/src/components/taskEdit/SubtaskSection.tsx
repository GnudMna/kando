import { MAX_SUBTASK_CONTENT_LENGTH } from "@kando/types/validation";
import { Plus } from "lucide-react";
import type { LocalSubtask, TempId } from "../../types";
import type { MutableRefObject } from "react";
import { SubtaskCard } from "./SubtaskCard";
import { isCancelEscape, isSubmitEnter } from "../../utils/keyboard";

interface SubtaskSectionProps {
  subtasks: LocalSubtask[];
  editingSubtaskId: number | TempId | null;
  editingSubtaskContent: string;
  onEditingSubtaskContentChange: (value: string) => void;
  onStartEditingSubtask: (subtask: LocalSubtask) => void;
  onSaveSubtaskEdit: (subtaskId: number | TempId) => void;
  onCancelSubtaskEdit: () => void;
  onRemoveSubtask: (subtaskId: number | TempId) => void;
  onSubtaskStartDateChange: (
    subtaskId: number | TempId,
    startDate: string | null,
  ) => void;
  onSubtaskDueDateChange: (
    subtaskId: number | TempId,
    dueDate: string | null,
  ) => void;
  onToggleSubtaskCompleted: (subtaskId: number | TempId) => void;
  /** 親タスクの期限日。サブタスクの期限がこれより後なら注意を出す */
  parentDueDate: string | null;
  /** 親タスクが完了済みなら期限を強調しない */
  parentCompleted: boolean;
  /** 「期限が近い」と判定する日数 */
  dueSoonDays: number;
  addingSubtask: boolean;
  newSubtaskContent: string;
  onNewSubtaskContentChange: (value: string) => void;
  onStartAddingSubtask: () => void;
  onCancelAddingSubtask: () => void;
  onAddSubtask: () => void;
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
  subtaskDragRef: MutableRefObject<number | null>;
  subtaskDragOverIndex: number | null;
  onSubtaskDragOverIndexChange: (index: number | null) => void;
  onMoveSubtask: (fromIndex: number, toIndex: number) => void;
}

/**
 * サブタスク一覧と追加フォームを描画する。
 * @param props - `SubtaskSectionProps`(同ファイル interface を参照)
 * @returns サブタスクセクションの JSX 要素
 */
export function SubtaskSection({
  subtasks,
  editingSubtaskId,
  editingSubtaskContent,
  onEditingSubtaskContentChange,
  onStartEditingSubtask,
  onSaveSubtaskEdit,
  onCancelSubtaskEdit,
  onRemoveSubtask,
  onSubtaskStartDateChange,
  onSubtaskDueDateChange,
  onToggleSubtaskCompleted,
  parentDueDate,
  parentCompleted,
  dueSoonDays,
  addingSubtask,
  newSubtaskContent,
  onNewSubtaskContentChange,
  onStartAddingSubtask,
  onCancelAddingSubtask,
  onAddSubtask,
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
  subtaskDragRef,
  subtaskDragOverIndex,
  onSubtaskDragOverIndexChange,
  onMoveSubtask,
}: SubtaskSectionProps) {
  return (
    <div className="modal-section">
      <label className="modal-label">サブタスク</label>
      {subtasks.map((subtask, index) => (
        <SubtaskCard
          key={subtask.id}
          subtask={subtask}
          index={index}
          subtaskDragRef={subtaskDragRef}
          isDragOver={subtaskDragOverIndex === index}
          onDragOverIndexChange={onSubtaskDragOverIndexChange}
          onMove={onMoveSubtask}
          editingSubtaskId={editingSubtaskId}
          editingSubtaskContent={editingSubtaskContent}
          onEditingSubtaskContentChange={onEditingSubtaskContentChange}
          onStartEditing={onStartEditingSubtask}
          onSaveEdit={onSaveSubtaskEdit}
          onCancelEdit={onCancelSubtaskEdit}
          onRemove={onRemoveSubtask}
          onStartDateChange={onSubtaskStartDateChange}
          onDueDateChange={onSubtaskDueDateChange}
          onToggleCompleted={onToggleSubtaskCompleted}
          parentDueDate={parentDueDate}
          parentCompleted={parentCompleted}
          dueSoonDays={dueSoonDays}
          addingChecklist={addingChecklist}
          newChecklistContent={newChecklistContent}
          onNewChecklistContentChange={onNewChecklistContentChange}
          onStartAddingChecklist={onStartAddingChecklist}
          onCancelAddingChecklist={onCancelAddingChecklist}
          onAddChecklist={onAddChecklist}
          dragStateRef={dragStateRef}
          dragOverKey={dragOverKey}
          onDragOverKeyChange={onDragOverKeyChange}
          onMoveChecklist={onMoveChecklist}
          onToggleChecklist={onToggleChecklist}
          onRemoveChecklist={onRemoveChecklist}
        />
      ))}

      {addingSubtask ? (
        <div className="add-sub-form" style={{ marginTop: "0.5rem" }}>
          <input
            autoFocus
            placeholder="サブタスク名..."
            className="task-content-input"
            style={{ fontSize: "0.85rem" }}
            maxLength={MAX_SUBTASK_CONTENT_LENGTH}
            value={newSubtaskContent}
            onChange={(e) => onNewSubtaskContentChange(e.target.value)}
            onKeyDown={(e) => {
              if (isSubmitEnter(e)) onAddSubtask();
              if (isCancelEscape(e)) {
                e.preventDefault();
                onCancelAddingSubtask();
              }
            }}
          />
          <div className="form-actions">
            <button
              type="button"
              className="btn btn-primary"
              style={{ padding: "0.25rem 0.5rem", fontSize: "0.75rem" }}
              onClick={onAddSubtask}
            >
              追加
            </button>
            <button
              type="button"
              className="btn"
              style={{ padding: "0.25rem 0.5rem", fontSize: "0.75rem" }}
              onClick={onCancelAddingSubtask}
            >
              キャンセル
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="text-btn text-muted"
          style={{ marginTop: "0.5rem" }}
          onClick={onStartAddingSubtask}
        >
          <Plus size={12} /> サブタスクを追加
        </button>
      )}
    </div>
  );
}
