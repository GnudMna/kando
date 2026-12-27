import type { RowPermission } from "@kando/types";
import {
  createTaskComment,
  deleteTaskComment,
  updateTaskComment,
} from "../api/taskComments";
import { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useDraggable } from "../hooks/useDraggable";
import { useTaskEditForm } from "../hooks/useTaskEditForm";
import type { LocalTaskComment, Task } from "../types";
import type { TaskSnapshotPayload } from "../api/tasks";
import { CommentSection } from "./CommentSection";
import { TaskDetailsFields } from "./taskEdit/TaskDetailsFields";
import { TaskChecklistSection } from "./taskEdit/TaskChecklistSection";
import { SubtaskSection } from "./taskEdit/SubtaskSection";
import { DEFAULT_DUE_SOON_DAYS } from "../utils/dueDate";
import { MemoLinkSection } from "./taskEdit/MemoLinkSection";
import { ConfirmDialog } from "./ConfirmDialog";
import { isImeComposing } from "../utils/keyboard";

/** `TaskEditModal` コンポーネントの props。 */
interface Props {
  task: Task;
  onClose: (reason: "saved" | "dismiss") => void;
  onTaskUpdated: (task: Task) => void;
  /** 指定時は新規タスクの下書きとして開き、保存時にこの関数でタスクを作成する */
  onCreate?: (payload: TaskSnapshotPayload, memoIds: number[]) => Promise<Task>;
  /** サブタスク期限の「期限が近い」判定日数 */
  dueSoonDays?: number;
  /** 行の権限。`edit` 以外は閲覧用の表示にする (`comment` はコメントを投稿できる) */
  permission?: RowPermission;
  /** ログインユーザーがタスクのある行の所有者か。所有者は他人のコメントも削除できる */
  isRowOwner?: boolean;
  /** 別のタスクを開く操作があり、切り替えを待っているか */
  isSwitchRequested?: boolean;
  /** 待っているタスクへ切り替える。未保存の入力が無いか、破棄を確認した後に呼ぶ */
  onSwitch?: () => void;
  /** 切り替えをやめて編集を続ける */
  onCancelSwitch?: () => void;
}

/**
 * タスク詳細を編集するモーダルコンポーネント。
 * チェックリスト・サブタスク・コメント・メモ連携を含む編集内容を保存時に API へ一括反映する。
 * Esc キーまたは×ボタンで閉じられる。未保存の編集がある場合は破棄の確認を挟み、
 * タブを閉じる・再読み込みする操作にはブラウザの離脱確認を出す。
 * @param task - 編集対象タスク
 * @param onClose - モーダル終了コールバック(保存または破棄の理由を渡す)
 * @param onTaskUpdated - 保存後のタスク更新コールバック
 * @param onCreate - 新規タスクの作成関数(指定時は保存まで何もサーバーへ作成しない)
 * @param dueSoonDays - サブタスク期限の「期限が近い」判定日数
 * @param isRowOwner - ログインユーザーが行の所有者か
 * @param isSwitchRequested - 別のタスクへの切り替え待ちか
 * @param onSwitch - 切り替えの実行
 * @param onCancelSwitch - 切り替えの取り消し
 * @returns タスク編集モーダルの JSX 要素
 */
export function TaskEditModal({
  task,
  onClose,
  onTaskUpdated,
  onCreate,
  dueSoonDays = DEFAULT_DUE_SOON_DAYS,
  permission = "edit",
  isRowOwner = false,
  isSwitchRequested = false,
  onSwitch,
  onCancelSwitch,
}: Props) {
  const canEdit = permission === "edit";
  const form = useTaskEditForm({ task, onClose, onTaskUpdated, onCreate });
  const { containerRef, onHandleMouseDown, posStyle, isDragged, isDragging } =
    useDraggable();
  const modalTitleId = useId();
  const taskContentInputId = useId();
  const taskStartDateInputId = useId();
  const taskDueDateInputId = useId();
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  // 編集できない権限では保存する対象が無いため、投稿前の入力だけを確認する
  const isDirty = canEdit ? form.isDirty : form.hasPendingInput;

  // 保存中は結果を待つ。成功すれば画面が閉じて切り替わり、失敗すれば破棄を確認する
  const canSwitch = isSwitchRequested && !form.isSaving;
  const confirmSwitch = canSwitch && isDirty;

  useEffect(() => {
    if (canSwitch && !isDirty) onSwitch?.();
  }, [canSwitch, isDirty, onSwitch]);

  // タブを閉じるときや再読み込みではフォーカスが外れず、サブタスク名の編集は確定されないため別に数える
  const isRenamingSubtask = form.localTask.subtasks.some(
    (s) =>
      s.id === form.editingSubtaskId &&
      form.editingSubtaskContent.trim() !== "" &&
      s.content !== form.editingSubtaskContent,
  );
  const warnBeforeLeave = isDirty || isRenamingSubtask;

  useEffect(() => {
    if (!warnBeforeLeave) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [warnBeforeLeave]);

  /**
   * コメントだけを投稿して、表示中のタスクとボードへ反映する (`comment` 権限)。
   * @param content - コメント本文
   */
  const postComment = async (content: string) => {
    const comment = await createTaskComment(task.id, content);
    const comments = [...form.localTask.comments, comment];
    form.setLocalTask((prev) => ({
      ...prev,
      comments: [...prev.comments, comment],
    }));
    onTaskUpdated({ ...form.localTask, comments } as Task);
  };

  /**
   * コメントだけの変更を、表示中のタスクとボードへ反映する (`comment` 権限)。
   * @param change - コメント配列の変更
   */
  const applyComments = (
    change: (comments: LocalTaskComment[]) => LocalTaskComment[],
  ) => {
    const comments = change(form.localTask.comments);
    form.setLocalTask((prev) => ({ ...prev, comments: change(prev.comments) }));
    onTaskUpdated({ ...form.localTask, comments } as Task);
  };

  const updateComment = async (id: number, content: string) => {
    const updated = await updateTaskComment(id, { content });
    applyComments((comments) =>
      comments.map((c) => (c.id === id ? updated : c)),
    );
  };

  const deleteComment = async (id: number) => {
    await deleteTaskComment(id);
    applyComments((comments) => comments.filter((c) => c.id !== id));
  };

  const requestClose = () => {
    if (isDirty) setConfirmDiscard(true);
    else onClose("dismiss");
  };

  // インライン編集中の Esc はそちらのキャンセルを優先し、モーダルは閉じない
  // 追加欄を開いたサブタスクが削除されると欄は消えるため、存在する欄だけを数える
  const checklistInputShown =
    form.addingChecklist === "task" ||
    form.localTask.subtasks.some((s) => s.id === form.addingChecklist);
  const inlineEditing =
    form.editingSubtaskId !== null || form.addingSubtask || checklistInputShown;

  useEffect(() => {
    if (confirmDiscard || confirmSwitch || inlineEditing || form.isSaving)
      return;
    const onKeyDown = (e: KeyboardEvent) => {
      // IME の変換取り消しの Esc ではモーダルを閉じない
      if (e.key !== "Escape" || e.defaultPrevented || isImeComposing(e)) return;
      if (isDirty) setConfirmDiscard(true);
      else onClose("dismiss");
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [
    confirmDiscard,
    confirmSwitch,
    inlineEditing,
    form.isSaving,
    isDirty,
    onClose,
  ]);

  return createPortal(
    <div
      className="modal-overlay"
      style={
        isDragged
          ? {
              background: "transparent",
              backdropFilter: "none",
              pointerEvents: "none",
            }
          : undefined
      }
    >
      <div
        className="modal-content"
        ref={containerRef}
        style={{ ...posStyle, pointerEvents: "auto" }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={modalTitleId}
      >
        <div
          className="modal-header drag-handle"
          onMouseDown={onHandleMouseDown}
          style={{ cursor: isDragging ? "grabbing" : "grab" }}
        >
          <h3 id={modalTitleId} className="modal-title">
            {canEdit ? "タスクを編集" : "タスクの詳細"}
          </h3>
          <button
            type="button"
            className="action-btn"
            onClick={requestClose}
            aria-label="編集モーダルを閉じる"
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {!canEdit && (
            <p className="settings-dialog-note">
              {permission === "comment"
                ? "閲覧とコメントの投稿だけができます。"
                : "閲覧のみできます。"}
            </p>
          )}

          <fieldset className="modal-fieldset" disabled={!canEdit}>
            <TaskDetailsFields
              localTask={form.localTask}
              onLocalTaskChange={form.setLocalTask}
              taskContentInputId={taskContentInputId}
              taskStartDateInputId={taskStartDateInputId}
              taskDueDateInputId={taskDueDateInputId}
            />
          </fieldset>

          <CommentSection
            comments={form.localTask.comments}
            taskId={task.id}
            onCommentsChange={(newComments) =>
              form.setLocalTask((prev) => ({ ...prev, comments: newComments }))
            }
            permission={permission}
            onPostComment={postComment}
            onUpdateComment={updateComment}
            onDeleteComment={deleteComment}
            isRowOwner={isRowOwner}
            onDraftChange={form.setCommentDraft}
          />

          <fieldset className="modal-fieldset" disabled={!canEdit}>
            <div className="modal-section">
              <label className="modal-label">チェックリスト</label>
              <TaskChecklistSection
                items={form.localTask.checklists}
                parentKey="task"
                addingChecklist={form.addingChecklist}
                newChecklistContent={form.newChecklistContent}
                onNewChecklistContentChange={form.setNewChecklistContent}
                onStartAdding={() => form.startAddingChecklist("task")}
                onCancelAdding={() => {
                  form.setAddingChecklist(null);
                  form.setNewChecklistContent("");
                }}
                onAdd={() => form.addChecklistItem("task")}
                dragStateRef={form.dragStateRef}
                dragOverKey={form.dragOverKey}
                onDragOverKeyChange={form.setDragOverKey}
                onMove={form.moveChecklistItem}
                onToggle={form.toggleChecklist}
                onRemove={form.removeChecklist}
              />
            </div>

            <SubtaskSection
              subtasks={form.localTask.subtasks}
              editingSubtaskId={form.editingSubtaskId}
              editingSubtaskContent={form.editingSubtaskContent}
              onEditingSubtaskContentChange={form.setEditingSubtaskContent}
              onStartEditingSubtask={(subtask) => {
                form.setEditingSubtaskId(subtask.id);
                form.setEditingSubtaskContent(subtask.content);
              }}
              onSaveSubtaskEdit={form.saveSubtaskEdit}
              onCancelSubtaskEdit={() => form.setEditingSubtaskId(null)}
              onRemoveSubtask={form.removeSubtask}
              onSubtaskStartDateChange={form.setSubtaskStartDate}
              onSubtaskDueDateChange={form.setSubtaskDueDate}
              onToggleSubtaskCompleted={form.toggleSubtaskCompleted}
              parentDueDate={form.localTask.due_date}
              parentCompleted={form.localTask.completed}
              dueSoonDays={dueSoonDays}
              addingSubtask={form.addingSubtask}
              newSubtaskContent={form.newSubtaskContent}
              onNewSubtaskContentChange={form.setNewSubtaskContent}
              onStartAddingSubtask={() => form.setAddingSubtask(true)}
              onCancelAddingSubtask={() => {
                form.setAddingSubtask(false);
                form.setNewSubtaskContent("");
              }}
              onAddSubtask={form.addSubtask}
              addingChecklist={form.addingChecklist}
              newChecklistContent={form.newChecklistContent}
              onNewChecklistContentChange={form.setNewChecklistContent}
              onStartAddingChecklist={form.startAddingChecklist}
              onCancelAddingChecklist={() => {
                form.setAddingChecklist(null);
                form.setNewChecklistContent("");
              }}
              onAddChecklist={(subtaskId) =>
                form.addChecklistItem("subtask", subtaskId)
              }
              dragStateRef={form.dragStateRef}
              dragOverKey={form.dragOverKey}
              onDragOverKeyChange={form.setDragOverKey}
              onMoveChecklist={form.moveChecklistItem}
              onToggleChecklist={form.toggleChecklist}
              onRemoveChecklist={form.removeChecklist}
              subtaskDragRef={form.subtaskDragRef}
              subtaskDragOverIndex={form.subtaskDragOverIndex}
              onSubtaskDragOverIndexChange={form.setSubtaskDragOverIndex}
              onMoveSubtask={form.moveSubtask}
            />
          </fieldset>

          <MemoLinkSection
            readOnly={!canEdit}
            allMemos={form.allMemos}
            linkedMemoIds={form.linkedMemoIds}
            onLinkedMemoIdsChange={form.setLinkedMemoIds}
            memoLinkError={form.memoLinkError}
            showMemoPicker={form.showMemoPicker}
            onShowMemoPickerChange={form.setShowMemoPicker}
          />
        </div>

        <div className="modal-footer">
          {form.saveError && (
            <span
              style={{
                color: "var(--danger, #e53e3e)",
                fontSize: "0.85rem",
                flex: 1,
              }}
            >
              {form.saveError}
            </span>
          )}
          {form.hasConflict && (
            <button
              type="button"
              className="btn"
              onClick={() => void form.reloadAndReapply()}
              disabled={form.isReloading}
            >
              {form.isReloading ? "読み込み中..." : "最新を読み込んで再適用"}
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void form.saveAndClose()}
              disabled={form.isSaving || form.isLoadingDetails}
            >
              {form.isSaving
                ? "保存中..."
                : form.isLoadingDetails
                  ? "読み込み中..."
                  : "保存して閉じる"}
            </button>
          )}
        </div>
      </div>
      {confirmDiscard && (
        <ConfirmDialog
          title="変更の破棄"
          message="保存されていない変更があります。破棄して閉じますか？"
          confirmLabel="破棄する"
          cancelLabel="編集を続ける"
          onConfirm={() => {
            setConfirmDiscard(false);
            onClose("dismiss");
          }}
          onCancel={() => setConfirmDiscard(false)}
        />
      )}
      {confirmSwitch && (
        <ConfirmDialog
          title="変更の破棄"
          message="保存されていない変更があります。破棄して別のタスクを開きますか？"
          confirmLabel="破棄する"
          cancelLabel="編集を続ける"
          onConfirm={() => onSwitch?.()}
          onCancel={() => onCancelSwitch?.()}
        />
      )}
    </div>,
    document.body,
  );
}
