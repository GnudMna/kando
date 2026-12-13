import { MAX_TASK_CONTENT_LENGTH } from "@kando/types/validation";
import { useEffect, useRef } from "react";
import { CircleCheck, Circle, TriangleAlert } from "lucide-react";
import type { LocalTask } from "../../types";
import { formatDueDate, isStartAfterDue } from "../../utils/dueDate";

interface TaskDetailsFieldsProps {
  localTask: LocalTask;
  onLocalTaskChange: (updater: (prev: LocalTask) => LocalTask) => void;
  taskContentInputId: string;
  taskStartDateInputId: string;
  taskDueDateInputId: string;
}

/**
 * タスク本文・開始日・期限・完了状態の入力フィールドを描画する。
 * @param localTask - 編集中のローカルタスク
 * @param onLocalTaskChange - ローカルタスク更新コールバック
 * @param taskContentInputId - タスク内容入力の `id` 属性
 * @param taskStartDateInputId - 開始日入力の `id` 属性
 * @param taskDueDateInputId - 期限日入力の `id` 属性
 * @returns 入力フィールドの JSX 要素
 */
export function TaskDetailsFields({
  localTask,
  onLocalTaskChange,
  taskContentInputId,
  taskStartDateInputId,
  taskDueDateInputId,
}: TaskDetailsFieldsProps) {
  const contentRef = useRef<HTMLTextAreaElement>(null);
  const startAfterDue = isStartAfterDue(
    localTask.start_date,
    localTask.due_date,
  );

  // 表示時にタスク内容の末尾へカーソルを置く(マウント時のみ)
  useEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    el.setSelectionRange(el.value.length, el.value.length);
    // 内容が長くても末尾が見えるようにする
    el.scrollTop = el.scrollHeight;
  }, []);

  return (
    <>
      <div className="modal-section">
        <label htmlFor={taskContentInputId} className="modal-label">
          タスク内容
        </label>
        <textarea
          id={taskContentInputId}
          className="task-content-input"
          value={localTask.content}
          onChange={(e) =>
            onLocalTaskChange((prev) => ({ ...prev, content: e.target.value }))
          }
          rows={3}
          maxLength={MAX_TASK_CONTENT_LENGTH}
          autoFocus
          ref={contentRef}
          style={{ resize: "vertical" }}
        />
      </div>

      <div className="modal-section">
        <label htmlFor={taskStartDateInputId} className="modal-label">
          開始日
        </label>
        <input
          id={taskStartDateInputId}
          type="date"
          className="task-content-input due-date-input"
          value={localTask.start_date ?? ""}
          max={localTask.due_date ?? undefined}
          onChange={(e) =>
            onLocalTaskChange((prev) => ({
              ...prev,
              start_date: e.target.value || null,
            }))
          }
        />
        <span className="text-muted">
          {localTask.start_date
            ? `現在の開始日: ${formatDueDate(localTask.start_date)}`
            : "開始日未設定"}
        </span>
        {startAfterDue && (
          <span className="subtask-due-warning" role="note">
            <TriangleAlert size={12} aria-hidden="true" />
            開始日が期限より後です
          </span>
        )}
      </div>

      <div className="modal-section">
        <label htmlFor={taskDueDateInputId} className="modal-label">
          期限
        </label>
        <input
          id={taskDueDateInputId}
          type="date"
          className="task-content-input due-date-input"
          value={localTask.due_date ?? ""}
          min={localTask.start_date ?? undefined}
          onChange={(e) =>
            onLocalTaskChange((prev) => ({
              ...prev,
              due_date: e.target.value || null,
            }))
          }
        />
        <span className="text-muted">
          {localTask.due_date
            ? `現在の期限: ${formatDueDate(localTask.due_date)}`
            : "期限未設定"}
        </span>
      </div>

      <div className="modal-section">
        <button
          type="button"
          className={`modal-complete-btn${localTask.completed ? " modal-complete-btn-done" : ""}`}
          onClick={() =>
            onLocalTaskChange((prev) => ({
              ...prev,
              completed: !prev.completed,
            }))
          }
        >
          {localTask.completed ? (
            <CircleCheck size={16} />
          ) : (
            <Circle size={16} />
          )}
          {localTask.completed
            ? "完了済み（クリックで戻す）"
            : "未完了（クリックで完了にする）"}
        </button>
      </div>
    </>
  );
}
