import { useCanEditRow } from "../../context/rowPermissionContext";
import { memo, useCallback, useState } from "react";
import {
  CalendarDays,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Circle,
  CircleCheck,
  Copy,
  CornerDownRight,
  ListChecks,
  MessageSquare,
  Square,
  Trash2,
} from "lucide-react";
import type { ChecklistItem, Subtask, Task } from "../../types";
import * as api from "../../api";
import { useOperationError } from "../../context/useOperationError";
import { useLazyTaskDetails } from "../../hooks/useLazyTaskDetails";
import { applySavedTask, needsTaskReload } from "../../utils/taskRevision";
import { useTaskReload } from "../../hooks/useTaskReload";
import {
  formatDueDate,
  getDueStatusLabel,
  type DueHighlightResult,
} from "../../utils/dueDate";
import {
  getNextSubtaskDueDate,
  getTaskChecklistCount,
  getTaskCommentCount,
  getTaskSubtaskCount,
  taskNeedsDetailLoad,
} from "../../utils/taskSummary";
import { SubtaskDueBadge } from "../SubtaskDueBadge";
import { ConfirmDialog } from "../ConfirmDialog";

/** `ListTaskRow` コンポーネントの props。 */
interface Props {
  task: Task;
  columnId: number;
  /** ステータス名 */
  status: string;
  dueHighlight: DueHighlightResult | undefined;
  /** サブタスク期限の「期限が近い」判定日数 */
  dueSoonDays: number;
  onTaskClick: (task: Task, colId: number) => void;
  onDeleteTask: (colId: number, taskId: number) => void;
  onCopyTask: (colId: number, taskId: number) => void;
  onTaskUpdated: (task: Task) => void;
  onTaskPatched: (taskId: number, updater: (prev: Task) => Task) => void;
}

/** 件数表示用の進捗。`done` は詳細未読み込みなら `null`。 */
interface Progress {
  done: number | null;
  total: number;
}

/**
 * 項目の完了数と件数を数える。
 * @param items - 完了状態を持つ項目
 * @returns 進捗
 */
function countDone(items: { completed: boolean }[]): Progress {
  return {
    done: items.filter((item) => item.completed).length,
    total: items.length,
  };
}

/**
 * サブタスクとチェックリストの進捗を求める。
 * 詳細を読み込み済みなら完了数も数え、サマリーのみなら件数だけを返す。
 * @param task - 対象タスク
 * @returns サブタスクとチェックリスト(サブタスク配下を含む)の進捗
 */
function getTaskProgress(task: Task): {
  subtasks: Progress;
  checklists: Progress;
} {
  if (taskNeedsDetailLoad(task)) {
    return {
      subtasks: { done: null, total: getTaskSubtaskCount(task) },
      checklists: { done: null, total: getTaskChecklistCount(task) },
    };
  }
  const allChecklists: ChecklistItem[] = [
    ...task.checklists,
    ...task.subtasks.flatMap((s) => s.checklists),
  ];
  return {
    subtasks: countDone(task.subtasks),
    checklists: countDone(allChecklists),
  };
}

/**
 * 進捗を「完了数/件数」または「件数」の文字列にする。
 * @param progress - 進捗
 * @returns 表示文字列
 */
function formatProgress(progress: Progress): string {
  return progress.done === null
    ? `${progress.total}`
    : `${progress.done}/${progress.total}`;
}

/**
 * 進捗 1 種類分の表示。すべて完了していれば色を変える。
 * @param props - 種類と進捗
 * @returns 進捗の JSX 要素。項目が無ければ `null`
 */
function ProgressItem({
  kind,
  progress,
}: {
  kind: "subtasks" | "checklists";
  progress: Progress;
}) {
  if (progress.total === 0) return null;
  const isSubtasks = kind === "subtasks";
  return (
    <span
      className={`list-meta-item list-meta-${kind}${progress.done === progress.total ? " list-meta-done" : ""}`}
      title={isSubtasks ? "サブタスク" : "チェックリスト"}
    >
      {isSubtasks ? <CornerDownRight size={12} /> : <ListChecks size={12} />}
      {isSubtasks ? "サブタスク" : "チェック"} {formatProgress(progress)}
    </span>
  );
}

/**
 * チェックリスト項目を、表の 1 行として読み取り専用で表示する。
 * @param item - チェックリスト項目
 * @param nested - サブタスクの中の項目なら `true`。一段深く字下げする
 * @returns チェックリスト行の JSX 要素
 */
function ChecklistLine({
  item,
  nested = false,
}: {
  item: ChecklistItem;
  nested?: boolean;
}) {
  return (
    <li className={`list-child-row${nested ? " list-child-row-nested" : ""}`}>
      <span className="list-child-item">
        {item.completed ? (
          <CheckSquare size={16} className="accent" aria-label="完了" />
        ) : (
          <Square size={16} className="list-child-icon" aria-label="未完了" />
        )}
        <span
          className={`list-child-text${item.completed ? " list-child-text-completed" : ""}`}
        >
          {item.content}
        </span>
      </span>
    </li>
  );
}

/**
 * サブタスクを、タスクと列をそろえた表の 1 行として表示する。中のチェックリストは続く行に並べる。
 * @param props - サブタスクと期限の強調の条件
 * @returns サブタスク行の JSX 要素
 */
function SubtaskLine({
  subtask,
  dueSoonDays,
  taskCompleted,
}: {
  subtask: Subtask;
  dueSoonDays: number;
  taskCompleted: boolean;
}) {
  return (
    <li>
      <div className="list-child-row">
        <span className="list-child-item list-child-subtask">
          {subtask.completed ? (
            <CircleCheck size={16} className="accent" aria-label="完了" />
          ) : (
            <Circle size={16} className="list-child-icon" aria-label="未完了" />
          )}
          <span
            className={`list-child-text${subtask.completed ? " list-child-text-completed" : ""}`}
          >
            {subtask.content}
          </span>
        </span>
        <span className="list-view-details">
          {subtask.checklists.length > 0 && (
            <span className="list-view-col list-view-col-meta">
              <ProgressItem
                kind="checklists"
                progress={countDone(subtask.checklists)}
              />
            </span>
          )}
          {subtask.due_date && (
            <span className="list-view-col list-view-col-due">
              <SubtaskDueBadge
                dueDate={subtask.due_date}
                dueSoonDays={dueSoonDays}
                completed={taskCompleted || subtask.completed}
              />
            </span>
          )}
        </span>
      </div>
      {subtask.checklists.length > 0 && (
        <ul className="list-child-list">
          {subtask.checklists.map((item) => (
            <ChecklistLine key={item.id} item={item} nested />
          ))}
        </ul>
      )}
    </li>
  );
}

/**
 * リストビューのタスク 1 件分の行。
 * 完了切り替え・ステータス・進捗サマリー・期限・コピー/削除を列の位置をそろえて並べ、
 * サブタスクとチェックリストは、開くと同じ表の続きの行として表示する。
 * @param props - `Props`(同ファイル interface を参照)
 * @returns タスク行の JSX 要素
 */
export const ListTaskRow = memo(function ListTaskRow({
  task,
  columnId,
  status,
  dueHighlight,
  dueSoonDays,
  onTaskClick,
  onDeleteTask,
  onCopyTask,
  onTaskUpdated,
  onTaskPatched,
}: Props) {
  const { reportError } = useOperationError();
  const canEdit = useCanEditRow();
  const [expanded, setExpanded] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const handleTaskLoaded = useCallback(
    (loaded: Task) => onTaskUpdated(loaded),
    [onTaskUpdated],
  );
  const { rootRef } = useLazyTaskDetails(task, handleTaskLoaded);

  const reloadTask = useTaskReload(onTaskPatched);

  const progress = getTaskProgress(task);
  const commentCount = getTaskCommentCount(task);
  const hasChildren =
    progress.subtasks.total > 0 || progress.checklists.total > 0;
  const nextSubtaskDueDate = getNextSubtaskDueDate(task);
  const dueStatus = dueHighlight?.status ?? "none";
  const dueLabel = dueHighlight ? getDueStatusLabel(dueHighlight) : null;
  const rowClass = [
    "list-view-row",
    dueStatus === "none" ? "" : `task-${dueStatus}`,
    task.completed ? "task-completed" : "",
  ]
    .filter(Boolean)
    .join(" ");

  /**
   * タスクの完了状態を切り替えて API に保存する。
   * レスポンスは子要素を含まないので、応答到着時点の最新タスクへマージする。
   * 応答の revision が「手元の値 + 1」でなければ他の更新が入っているため、詳細を取り直す。
   * @returns 更新処理完了時に解決される Promise
   */
  const toggleCompleted = async () => {
    try {
      const updated = await api.updateTask(task.id, {
        completed: !task.completed,
      });
      onTaskPatched(task.id, (prev) => applySavedTask(prev, updated));
      if (needsTaskReload(task, updated)) await reloadTask(task.id);
    } catch (err) {
      reportError("タスクの完了状態の更新に失敗しました", err);
    }
  };

  const openTask = () => onTaskClick(task, columnId);

  return (
    <div className="list-task" ref={rootRef}>
      <div className={rowClass} onClick={openTask}>
        <span
          className="list-view-col list-view-col-expand"
          onClick={(e) => e.stopPropagation()}
        >
          {hasChildren && (
            <button
              type="button"
              className="list-icon-btn"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              aria-label={
                expanded
                  ? `タスク「${task.content}」の内訳を閉じる`
                  : `タスク「${task.content}」の内訳を開く`
              }
            >
              {expanded ? (
                <ChevronDown size={15} />
              ) : (
                <ChevronRight size={15} />
              )}
            </button>
          )}
        </span>

        <span
          className="list-view-col list-view-col-complete"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="list-icon-btn"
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
              <CircleCheck size={16} className="task-complete-icon completed" />
            ) : (
              <Circle size={16} className="task-complete-icon" />
            )}
          </button>
        </span>

        <span className="list-view-col list-view-col-task">
          <button
            type="button"
            className={`list-task-title${task.completed ? " task-title-completed" : ""}`}
            onClick={(e) => {
              e.stopPropagation();
              openTask();
            }}
          >
            {task.content}
          </button>
        </span>

        <span className="list-view-details">
          <span
            className="list-view-col list-view-col-status"
            title="ステータス"
          >
            {status}
          </span>

          {(hasChildren || commentCount > 0) && (
            <span className="list-view-col list-view-col-meta">
              <ProgressItem kind="subtasks" progress={progress.subtasks} />
              <ProgressItem kind="checklists" progress={progress.checklists} />
              {commentCount > 0 && (
                <span
                  className="list-meta-item list-meta-comments"
                  title="コメント"
                >
                  <MessageSquare size={12} />
                  {commentCount}
                </span>
              )}
            </span>
          )}

          <span className="list-view-col list-view-col-due">
            {task.due_date && (
              <span
                className={`task-due-date list-due-date${dueStatus === "none" ? "" : ` task-due-date-${dueStatus}`}`}
              >
                <CalendarDays size={13} />
                <span>{formatDueDate(task.due_date)}</span>
                {dueLabel && (
                  <span
                    className={`task-due-state task-due-state-${dueStatus}`}
                  >
                    {dueLabel}
                  </span>
                )}
              </span>
            )}
            {nextSubtaskDueDate && (
              <SubtaskDueBadge
                dueDate={nextSubtaskDueDate}
                dueSoonDays={dueSoonDays}
                completed={task.completed}
                prefix="サブタスク "
              />
            )}
          </span>
        </span>

        <span
          className="list-view-col list-view-col-actions"
          onClick={(e) => e.stopPropagation()}
        >
          {canEdit && (
            <>
              <button
                type="button"
                className="action-btn"
                onClick={() => onCopyTask(columnId, task.id)}
                aria-label={`タスク「${task.content}」をコピー`}
                title="コピー"
              >
                <Copy size={14} />
              </button>
              <button
                type="button"
                className="action-btn"
                onClick={() => setConfirmDelete(true)}
                aria-label={`タスク「${task.content}」を削除`}
                title="削除"
              >
                <Trash2 size={14} />
              </button>
            </>
          )}
        </span>
      </div>

      {expanded &&
        hasChildren &&
        (taskNeedsDetailLoad(task) ? (
          <p className="list-child-loading">内訳を読み込んでいます…</p>
        ) : (
          <ul
            className="list-child-list"
            aria-label={`タスク「${task.content}」の内訳`}
          >
            {task.checklists.map((item) => (
              <ChecklistLine key={item.id} item={item} />
            ))}
            {task.subtasks.map((subtask) => (
              <SubtaskLine
                key={subtask.id}
                subtask={subtask}
                dueSoonDays={dueSoonDays}
                taskCompleted={task.completed}
              />
            ))}
          </ul>
        ))}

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
    </div>
  );
});
