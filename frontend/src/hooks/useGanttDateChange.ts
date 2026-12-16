import { useCallback } from "react";
import type { DateRange } from "@kando/types";
import type { Task } from "../types";
import { updateTask } from "../api/tasks";
import { updateSubtask } from "../api/subtasks";
import { useOperationError } from "../context/useOperationError";
import { applySavedTask, needsTaskReload } from "../utils/taskRevision";
import { useTaskReload } from "./useTaskReload";

type TaskPatcher = (taskId: number, updater: (prev: Task) => Task) => void;

/**
 * サブタスクの日付を、読み込み済みのサブタスクとサマリーの日程の両方へ反映する。
 * @param task - 親タスク
 * @param subtaskId - 対象サブタスク ID
 * @param dates - 反映する日付
 * @returns 日付を反映したタスク
 */
function withSubtaskDates(
  task: Task,
  subtaskId: number,
  dates: DateRange,
): Task {
  return {
    ...task,
    subtasks: task.subtasks.map((s) =>
      s.id === subtaskId ? { ...s, ...dates } : s,
    ),
    subtask_schedule: task.subtask_schedule?.map((s) =>
      s.id === subtaskId ? { ...s, ...dates } : s,
    ),
  };
}

/**
 * ガントチャートのドラッグで変えた日付を保存する。
 *
 * 先に画面へ反映し (楽観的更新)、保存に失敗したら元の日付に戻して通知する。
 * 日付の保存でタスクの `revision` が進むため、成功後は最新の内容を取り込み、
 * 続けて編集画面で保存しても 409 にならないようにする。
 * 他の更新が入っていた場合は、`revision` だけを進めず詳細を取り直す。
 *
 * @param onTaskPatched - 最新のタスクへ差分更新を適用するコールバック
 * @returns `changeTaskDates`: タスクの日付を保存する、`changeSubtaskDates`: サブタスクの日付を保存する
 */
export function useGanttDateChange(onTaskPatched: TaskPatcher) {
  const { reportError } = useOperationError();

  const reloadTask = useTaskReload(onTaskPatched);

  const changeTaskDates = useCallback(
    async (task: Task, dates: DateRange) => {
      const previous: DateRange = {
        start_date: task.start_date,
        due_date: task.due_date,
      };
      onTaskPatched(task.id, (prev) => ({ ...prev, ...dates }));
      try {
        const updated = await updateTask(task.id, dates);
        onTaskPatched(task.id, (prev) => applySavedTask(prev, updated));
        if (needsTaskReload(task, updated)) await reloadTask(task.id);
      } catch (err) {
        onTaskPatched(task.id, (prev) => ({ ...prev, ...previous }));
        reportError("タスクの日付の変更に失敗しました", err);
      }
    },
    [onTaskPatched, reloadTask, reportError],
  );

  const changeSubtaskDates = useCallback(
    async (
      task: Task,
      subtask: { id: number } & DateRange,
      dates: DateRange,
    ) => {
      const previous: DateRange = {
        start_date: subtask.start_date,
        due_date: subtask.due_date,
      };
      onTaskPatched(task.id, (prev) =>
        withSubtaskDates(prev, subtask.id, dates),
      );
      try {
        await updateSubtask(subtask.id, dates);
      } catch (err) {
        onTaskPatched(task.id, (prev) =>
          withSubtaskDates(prev, subtask.id, previous),
        );
        reportError("サブタスクの日付の変更に失敗しました", err);
        return;
      }
      // サブタスクの保存では親タスクの revision が進むが、応答には含まれないため取り直す
      await reloadTask(task.id);
    },
    [onTaskPatched, reloadTask, reportError],
  );

  return { changeTaskDates, changeSubtaskDates };
}
