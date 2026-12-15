import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { TaskDetailsFields } from "../components/taskEdit/TaskDetailsFields";
import type { LocalTask } from "../types";

describe("TaskDetailsFields", () => {
  const baseLocalTask: LocalTask = {
    id: 1,
    column_id: 10,
    content: "テストタスク",
    start_date: null,
    due_date: null,
    position: 1000,
    completed: false,
    revision: 1,
    subtasks: [],
    checklists: [],
    comments: [],
  };

  it("タスク内容と期限未設定が表示される", () => {
    render(
      <TaskDetailsFields
        localTask={baseLocalTask}
        onLocalTaskChange={vi.fn()}
        taskContentInputId="content-id"
        taskStartDateInputId="start-id"
        taskDueDateInputId="due-id"
      />,
    );

    expect(screen.getByLabelText("タスク内容")).toHaveValue("テストタスク");
    expect(screen.getByText("期限未設定")).toBeInTheDocument();
  });

  it("表示直後はカーソルがタスク内容の末尾にある", () => {
    render(
      <TaskDetailsFields
        localTask={baseLocalTask}
        onLocalTaskChange={vi.fn()}
        taskContentInputId="content-id"
        taskStartDateInputId="start-id"
        taskDueDateInputId="due-id"
      />,
    );

    const input = screen.getByLabelText<HTMLTextAreaElement>("タスク内容");
    expect(input.selectionStart).toBe(baseLocalTask.content.length);
    expect(input.selectionEnd).toBe(baseLocalTask.content.length);
  });

  it("再描画しても入力中のカーソル位置を動かさない", () => {
    const props = {
      onLocalTaskChange: vi.fn(),
      taskContentInputId: "content-id",
      taskStartDateInputId: "start-id",
      taskDueDateInputId: "due-id",
    };
    const { rerender } = render(
      <TaskDetailsFields {...props} localTask={baseLocalTask} />,
    );

    const input = screen.getByLabelText<HTMLTextAreaElement>("タスク内容");
    input.setSelectionRange(2, 2);
    rerender(
      <TaskDetailsFields
        {...props}
        localTask={{ ...baseLocalTask, due_date: "2026-12-25" }}
      />,
    );

    expect(input.selectionStart).toBe(2);
    expect(input.selectionEnd).toBe(2);
  });

  it("期限が設定されている場合にフォーマット済み表示をする", () => {
    const taskWithDue: LocalTask = {
      ...baseLocalTask,
      start_date: null,
      due_date: "2026-12-25",
    };

    render(
      <TaskDetailsFields
        localTask={taskWithDue}
        onLocalTaskChange={vi.fn()}
        taskContentInputId="content-id"
        taskStartDateInputId="start-id"
        taskDueDateInputId="due-id"
      />,
    );

    expect(screen.getByLabelText("期限")).toHaveValue("2026-12-25");
    expect(screen.getByText(/現在の期限:/)).toBeInTheDocument();
  });

  it("完了ボタンで completed がトグルされる", () => {
    const onChange = vi.fn((updater: (prev: LocalTask) => LocalTask) =>
      updater(baseLocalTask),
    );

    render(
      <TaskDetailsFields
        localTask={baseLocalTask}
        onLocalTaskChange={onChange}
        taskContentInputId="content-id"
        taskStartDateInputId="start-id"
        taskDueDateInputId="due-id"
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "未完了（クリックで完了にする）" }),
    );

    const updater = onChange.mock.calls[0][0] as (prev: LocalTask) => LocalTask;
    expect(updater(baseLocalTask).completed).toBe(true);
  });

  it("完了済みタスクは完了表示になる", () => {
    render(
      <TaskDetailsFields
        localTask={{ ...baseLocalTask, completed: true }}
        onLocalTaskChange={vi.fn()}
        taskContentInputId="content-id"
        taskStartDateInputId="start-id"
        taskDueDateInputId="due-id"
      />,
    );

    expect(
      screen.getByRole("button", { name: "完了済み（クリックで戻す）" }),
    ).toBeInTheDocument();
  });

  it("開始日を入力するとローカルタスクに反映する", () => {
    const onLocalTaskChange = vi.fn((updater: (prev: LocalTask) => LocalTask) =>
      updater(baseLocalTask),
    );
    render(
      <TaskDetailsFields
        localTask={baseLocalTask}
        onLocalTaskChange={onLocalTaskChange}
        taskContentInputId="content-id"
        taskStartDateInputId="start-id"
        taskDueDateInputId="due-id"
      />,
    );

    expect(screen.getByText("開始日未設定")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("開始日"), {
      target: { value: "2026-12-01" },
    });

    expect(onLocalTaskChange.mock.results[0].value).toEqual({
      ...baseLocalTask,
      start_date: "2026-12-01",
    });
  });

  it("開始日が期限より後なら注意を表示する", () => {
    render(
      <TaskDetailsFields
        localTask={{
          ...baseLocalTask,
          start_date: "2026-12-26",
          due_date: "2026-12-25",
        }}
        onLocalTaskChange={vi.fn()}
        taskContentInputId="content-id"
        taskStartDateInputId="start-id"
        taskDueDateInputId="due-id"
      />,
    );

    expect(screen.getByText("開始日が期限より後です")).toBeInTheDocument();
    expect(screen.getByLabelText("開始日")).not.toHaveAttribute("max");
    expect(screen.getByLabelText("期限")).not.toHaveAttribute("min");
  });
});
