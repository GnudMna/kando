import { useCanEditRow } from "../context/rowPermissionContext";
import { useState, memo, useCallback } from "react";
import {
  Trash2,
  Copy,
  CheckSquare,
  Square,
  CornerDownRight,
  MessageSquare,
  CalendarDays,
  CircleCheck,
  Circle,
} from "lucide-react";
import type { Task } from "../types";
import { ConfirmDialog } from "./ConfirmDialog";
import * as api from "../api";
import { useOperationError } from "../context/useOperationError";
import {
  formatDueDate,
  getDueStatusLabel,
  type DueHighlightResult,
} from "../utils/dueDate";
import {
  getNextSubtaskDueDate,
  getTaskChecklistCount,
  getTaskCommentCount,
  getTaskSubtaskCount,
  taskNeedsDetailLoad,
} from "../utils/taskSummary";
import { SubtaskDueBadge } from "./SubtaskDueBadge";
import { useLazyTaskDetails } from "../hooks/useLazyTaskDetails";

/** `TaskCard` コンポーネントの props。 */
interface Props {
  task: Task;
  columnId: number;
  dueHighlight: DueHighlightResult;
  /** サブタスク期限の「期限が近い」判定日数 */
  dueSoonDays: number;
  onDeleteTask: (colId: number, taskId: number) => void;
  onCopyTask: (colId: number, taskId: number) => void;
  onTaskUpdated: (task: Task) => void;
  onTaskPatched: (taskId: number, updater: (prev: Task) => Task) => void;
  onEditTask: (task: Task, colId: number) => void;
}

/**
 * かんばんボード上のタスクカードコンポーネント。
 * タスク内容・チェックリスト・サブタスクを表示し、
 * チェック状態の即時切り替えおよび削除確認ダイアログを提供する。
 * @param task - 表示するタスクデータ
 * @param columnId - タスクが属するカラム ID
 * @param dueHighlight - 期限強調状態
 * @param dueSoonDays - サブタスク期限の「期限が近い」判定日数
 * @param onDeleteTask - タスク削除コールバック
 * @param onCopyTask - タスクコピーコールバック
 * @param onTaskUpdated - タスク全体の置き換えコールバック
 * @param onTaskPatched - 最新のタスクへ差分更新を適用するコールバック
 * @param onEditTask - タスク編集開始時のコールバック
 * @returns タスクカードの JSX 要素
 */
export const TaskCard = memo(function TaskCard({
  task,
  columnId,
  dueHighlight,
  dueSoonDays,
  onDeleteTask,
  onCopyTask,
  onTaskUpdated,
  onTaskPatched,
  onEditTask,
}: Props) {
  const { reportError } = useOperationError();
  const canEdit = useCanEditRow();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const handleTaskLoaded = useCallback(
    (loaded: Task) => {
      onTaskUpdated(loaded);
    },
    [onTaskUpdated],
  );
  const { rootRef, isLoadingDetails } = useLazyTaskDetails(
    task,
    handleTaskLoaded,
  );
  const showSummaryOnly = taskNeedsDetailLoad(task) && isLoadingDetails;
  const commentCount = getTaskCommentCount(task);
  const subtaskCount = getTaskSubtaskCount(task);
  const checklistCount = getTaskChecklistCount(task);
  const nextSubtaskDueDate = getNextSubtaskDueDate(task);
  const dueLabel = getDueStatusLabel(dueHighlight);
  const dueClass =
    dueHighlight.status === "none"
      ? ""
      : ` task-due-date-${dueHighlight.status}`;

  /**
   * タスクの完了状態を切り替えて API に保存する。
   * サーバーが revision を進めるため、レスポンスをローカル state に反映する。
   * レスポンスは子要素を含まないので、応答到着時点の最新タスクへマージして子要素を保持する。
   * @returns 更新処理完了時に解決される Promise
   */
  const toggleCompleted = async () => {
    try {
      const updated = await api.updateTask(task.id, {
        completed: !task.completed,
      });
      onTaskPatched(task.id, (prev) => ({ ...prev, ...updated }));
    } catch (err) {
      reportError("タスクの完了状態の更新に失敗しました", err);
    }
  };

  /**
   * チェックリスト項目の完了状態を切り替えて API に保存する。
   * 成功時は onTaskPatched で最新の state に差分だけ適用する(クリック時点の task から再構築しない)。
   *
   * カード上では個別 API で即時保存する。編集モーダル内の変更はスナップショット一括保存であり、
   * 二系統の永続化経路がある点に注意(モーダル保存前にカードでトグルした値は個別 API 経由で反映済み)。
   *
   * サーバーは個別 API でも親タスクの revision を進める。レスポンスは項目だけで revision を含まないため、
   * 反映後にタスクを取り直して revision を最新化する。取り込まないと、次のスナップショット保存が
   * 自分自身の変更で 409 になる。
   *
   * @param item - 対象チェックリスト項目(id と completed が必要)
   * @param type - 'タスク直下' なら 'task'、'サブタスク配下' なら 'subtask'
   * @param subtaskId - type が 'subtask' の場合の親サブタスク ID
   * @returns 更新処理完了時に解決される Promise
   */
  const toggleChecklist = async (
    item: { id: number; completed: boolean },
    type: "task" | "subtask",
    subtaskId?: number,
  ) => {
    try {
      const updatedItem = await api.updateChecklistItem(item.id, {
        completed: !item.completed,
      });
      if (type === "task") {
        onTaskPatched(task.id, (prev) => ({
          ...prev,
          checklists: prev.checklists.map((c) =>
            c.id === item.id ? updatedItem : c,
          ),
        }));
      } else if (subtaskId !== undefined) {
        onTaskPatched(task.id, (prev) => ({
          ...prev,
          subtasks: prev.subtasks.map((s) =>
            s.id === subtaskId
              ? {
                  ...s,
                  checklists: s.checklists.map((c) =>
                    c.id === item.id ? updatedItem : c,
                  ),
                }
              : s,
          ),
        }));
      }
    } catch (err) {
      reportError("チェックリストの更新に失敗しました", err);
      return;
    }
    await refreshTaskRevision();
  };

  /**
   * サブタスクの完了状態を切り替えて API に保存する。
   * チェックリストと同じく個別 API で即時保存し、親タスクの revision を取り直す。
   * レスポンスはチェックリストを含まないため、サブタスクの項目だけをマージする。
   * @param subtask - 対象サブタスク(id と completed が必要)
   * @returns 更新処理完了時に解決される Promise
   */
  const toggleSubtaskCompleted = async (subtask: {
    id: number;
    completed: boolean;
  }) => {
    try {
      const updated = await api.updateSubtask(subtask.id, {
        completed: !subtask.completed,
      });
      onTaskPatched(task.id, (prev) => ({
        ...prev,
        subtasks: prev.subtasks.map((s) =>
          s.id === subtask.id ? { ...s, ...updated } : s,
        ),
        // ガントチャートがサマリーの日程を表示に使うため、こちらも合わせる
        subtask_schedule: prev.subtask_schedule?.map((s) =>
          s.id === subtask.id ? { ...s, completed: updated.completed } : s,
        ),
      }));
    } catch (err) {
      reportError("サブタスクの完了状態の更新に失敗しました", err);
      return;
    }
    await refreshTaskRevision();
  };

  /**
   * 個別 API で子要素を変更したあと、サーバーの最新 revision だけを取得して親の state へ反映する。
   * タスク全体は置き換えず revision のみマージする。取得中に進んだ連続トグルの結果を巻き戻さないため。
   * 取得応答が前後しても revision が古い値へ戻らないよう、大きい方を採る。
   * 保存自体は成功済みなので、取得に失敗してもエラーは出さない。revision が古いまま残る場合、
   * 次のスナップショット保存は 409 になり、開き直しを促すメッセージで安全側に倒れる。
   * @returns 反映処理完了時に解決される Promise
   */
  const refreshTaskRevision = async () => {
    try {
      const { revision } = await api.fetchTask(task.id);
      onTaskPatched(task.id, (prev) => ({
        ...prev,
        revision: Math.max(prev.revision, revision),
      }));
    } catch {
      // 失敗時は上記のとおり 409 側で検知されるため握りつぶす
    }
  };

  return (
    <>
      <div className="task-card-inner" ref={rootRef}>
        <div className="task-card-header">
          <button
            type="button"
            className="task-complete-btn"
            disabled={!canEdit}
            onClick={() => void toggleCompleted()}
            aria-label={
              task.completed
                ? `タスク「${task.content}」を未完了にする`
                : `タスク「${task.content}」を完了にする`
            }
            title={task.completed ? "未完了に戻す" : "完了にする"}
          >
            {task.completed ? (
              <CircleCheck size={15} className="task-complete-icon completed" />
            ) : (
              <Circle size={15} className="task-complete-icon text-muted" />
            )}
          </button>
          <button
            type="button"
            className={`task-content task-title-btn${task.completed ? " task-title-completed" : ""}`}
            onClick={() => onEditTask(task, columnId)}
            aria-label={`タスク「${task.content}」を編集`}
          >
            {task.content}
          </button>
        </div>

        {task.due_date && (
          <div className={`task-due-date text-muted${dueClass}`}>
            <CalendarDays size={13} />
            <span>{formatDueDate(task.due_date)}</span>
            {dueLabel && (
              <span
                className={`task-due-state task-due-state-${dueHighlight.status}`}
              >
                {dueLabel}
              </span>
            )}
          </div>
        )}

        {nextSubtaskDueDate && (
          <div className="task-subtask-due">
            <SubtaskDueBadge
              dueDate={nextSubtaskDueDate}
              dueSoonDays={dueSoonDays}
              completed={task.completed}
              prefix="サブタスク "
            />
          </div>
        )}

        {commentCount > 0 && (
          <div className="task-comment-summary text-muted">
            <MessageSquare size={13} />
            <span>{commentCount} 件のコメント</span>
          </div>
        )}

        {!showSummaryOnly && task.checklists.length > 0 && (
          <div className="task-checklists">
            {task.checklists.map((c) => (
              <div key={c.id} className="checklist-item">
                <button
                  type="button"
                  className="checklist-toggle"
                  disabled={!canEdit}
                  onClick={() => void toggleChecklist(c, "task")}
                  aria-label={`チェックリスト「${c.content}」を${c.completed ? "未完了" : "完了"}にする`}
                >
                  {c.completed ? (
                    <CheckSquare size={14} className="accent" />
                  ) : (
                    <Square size={14} className="text-muted" />
                  )}
                </button>
                <span
                  className={
                    c.completed
                      ? "checklist-text completed text-muted"
                      : "checklist-text"
                  }
                >
                  {c.content}
                </span>
              </div>
            ))}
          </div>
        )}

        {showSummaryOnly && checklistCount > 0 && (
          <div className="task-summary-hint text-muted">
            チェックリスト {checklistCount} 件
          </div>
        )}

        {!showSummaryOnly && task.subtasks.length > 0 && (
          <div className="subtasks-container">
            {task.subtasks.map((subtask) => (
              <div key={subtask.id} className="subtask-card">
                <div className="subtask-header">
                  <div className="subtask-title-row">
                    <CornerDownRight size={14} className="text-muted" />
                    <button
                      type="button"
                      className="checklist-toggle"
                      disabled={!canEdit}
                      onClick={() => void toggleSubtaskCompleted(subtask)}
                      aria-label={`サブタスク「${subtask.content}」を${subtask.completed ? "未完了" : "完了"}にする`}
                    >
                      {subtask.completed ? (
                        <CircleCheck size={14} className="accent" />
                      ) : (
                        <Circle size={14} className="text-muted" />
                      )}
                    </button>
                    <span
                      className={`subtask-title${subtask.completed ? " subtask-title-completed" : ""}`}
                    >
                      {subtask.content}
                    </span>
                  </div>
                </div>

                {subtask.due_date && (
                  <div className="subtask-card-due">
                    <SubtaskDueBadge
                      dueDate={subtask.due_date}
                      dueSoonDays={dueSoonDays}
                      completed={task.completed || subtask.completed}
                    />
                  </div>
                )}

                {subtask.checklists.length > 0 && (
                  <div className="task-checklists task-checklists-nested">
                    {subtask.checklists.map((c) => (
                      <div key={c.id} className="checklist-item">
                        <button
                          type="button"
                          className="checklist-toggle"
                          disabled={!canEdit}
                          onClick={() =>
                            void toggleChecklist(c, "subtask", subtask.id)
                          }
                          aria-label={`サブタスク「${subtask.content}」のチェックリスト「${c.content}」を${c.completed ? "未完了" : "完了"}にする`}
                        >
                          {c.completed ? (
                            <CheckSquare size={14} className="accent" />
                          ) : (
                            <Square size={14} className="text-muted" />
                          )}
                        </button>
                        <span
                          className={
                            c.completed
                              ? "checklist-text completed text-muted"
                              : "checklist-text"
                          }
                        >
                          {c.content}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {showSummaryOnly && subtaskCount > 0 && (
          <div className="task-summary-hint text-muted">
            サブタスク {subtaskCount} 件
          </div>
        )}

        {canEdit && (
          <div className="task-actions">
            <button
              type="button"
              className="action-btn"
              onClick={(e) => {
                e.stopPropagation();
                onCopyTask(columnId, task.id);
              }}
              aria-label={`タスク「${task.content}」をコピー`}
              title="コピー"
            >
              <Copy size={14} />
            </button>
            <button
              type="button"
              className="action-btn"
              onClick={(e) => {
                e.stopPropagation();
                setConfirmDelete(true);
              }}
              aria-label={`タスク「${task.content}」を削除`}
            >
              <Trash2 size={14} />
            </button>
          </div>
        )}
      </div>

      {confirmDelete && (
        <ConfirmDialog
          message={`「${task.content}」を削除しますか？`}
          onConfirm={() => {
            setConfirmDelete(false);
            onDeleteTask(columnId, task.id);
          }}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </>
  );
});
