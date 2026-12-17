import { describe, expect, it } from "vitest";
import type { Task } from "../types";
import {
  getNextSubtaskDueDate,
  getTaskChecklistCount,
  getTaskCommentCount,
  getTaskSubtaskCount,
  isTaskSummary,
  taskNeedsDetailLoad,
} from "../utils/taskSummary";

const summaryTask: Task = {
  id: 1,
  column_id: 10,
  content: "タスク",
  start_date: null,
  due_date: null,
  position: 1000,
  completed: false,
  revision: 1,
  subtasks: [],
  checklists: [],
  comments: [],
  comment_count: 2,
  subtask_count: 1,
  checklist_count: 3,
};

const fullTask: Task = {
  ...summaryTask,
  comment_count: undefined,
  subtask_count: undefined,
  checklist_count: undefined,
  comments: [
    {
      id: 1,
      task_id: 1,
      content: "c",
      created_at: "2026-01-01T00:00:00Z",
      position: 1000,
      user_id: null,
      author_name: null,
    },
  ],
};

describe("taskSummary", () => {
  it("isTaskSummary が件数フィールドの有無を判定する", () => {
    expect(isTaskSummary(summaryTask)).toBe(true);
    expect(isTaskSummary(fullTask)).toBe(false);
  });

  it("taskNeedsDetailLoad がサマリーかつ子配列空のとき true", () => {
    expect(taskNeedsDetailLoad(summaryTask)).toBe(true);
    expect(taskNeedsDetailLoad(fullTask)).toBe(false);
  });

  it("件数ヘルパーが summary / full 双方で値を返す", () => {
    expect(getTaskCommentCount(summaryTask)).toBe(2);
    expect(getTaskSubtaskCount(summaryTask)).toBe(1);
    expect(getTaskChecklistCount(summaryTask)).toBe(3);
    expect(getTaskCommentCount(fullTask)).toBe(1);
  });
});

describe("getNextSubtaskDueDate", () => {
  const subtask = (id: number, due_date: string | null, completed = false) => ({
    id,
    task_id: 1,
    content: `サブ${id}`,
    start_date: null,
    due_date,
    completed,
    position: id * 1000,
    checklists: [],
  });

  it("読み込み済みサブタスクのうち最も早い期限を返す", () => {
    const task: Task = {
      ...summaryTask,
      subtask_due_date: "2099-01-01",
      subtasks: [
        subtask(1, "2026-05-10"),
        subtask(2, null),
        subtask(3, "2026-03-01"),
      ],
    };
    expect(getNextSubtaskDueDate(task)).toBe("2026-03-01");
  });

  it("完了済みサブタスクの期限は対象外にする", () => {
    const task: Task = {
      ...summaryTask,
      subtasks: [subtask(1, "2026-01-01", true), subtask(2, "2026-02-01")],
    };
    expect(getNextSubtaskDueDate(task)).toBe("2026-02-01");
    expect(
      getNextSubtaskDueDate({
        ...summaryTask,
        subtasks: [subtask(1, "2026-01-01", true)],
      }),
    ).toBeNull();
  });

  it("期限付きサブタスクが無ければ null を返す", () => {
    const task: Task = { ...summaryTask, subtasks: [subtask(1, null)] };
    expect(getNextSubtaskDueDate(task)).toBeNull();
  });

  it("サブタスク未読み込みのサマリーではサーバー集計値を使う", () => {
    const task: Task = {
      ...summaryTask,
      subtasks: [],
      subtask_due_date: "2026-07-07",
    };
    expect(getNextSubtaskDueDate(task)).toBe("2026-07-07");
  });

  it("サブタスクも集計値も無ければ null を返す", () => {
    const task: Task = { ...summaryTask, subtasks: [] };
    delete task.subtask_due_date;
    expect(getNextSubtaskDueDate(task)).toBeNull();
  });
});
