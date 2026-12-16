// TaskCard コンポーネントのユニットテスト
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { TaskCard } from "../components/TaskCard";
import * as api from "../api";
import type { Task } from "../types";
import {
  baseTask,
  createQueryWrapper,
  createTaskCardProps,
  taskWithChecklists,
  taskWithSubtasks,
} from "./testUtils";

vi.mock("../api");

describe("TaskCard", () => {
  const renderTaskCard = (
    overrides?: Partial<ReturnType<typeof createTaskCardProps>>,
  ) => {
    const props = createTaskCardProps(overrides);
    render(<TaskCard {...props} />, { wrapper: createQueryWrapper() });
    return props;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    // チェックリストのトグル後に revision を取り直すため、取得結果を既定で用意する
    vi.mocked(api.fetchTask).mockResolvedValue(baseTask);
  });

  it("タスク内容が表示されること", () => {
    renderTaskCard();
    expect(screen.getByText("テストタスク")).toBeInTheDocument();
  });

  it("タスクをクリックすると onEditTask が呼ばれること", () => {
    const props = renderTaskCard();
    fireEvent.click(screen.getByText("テストタスク"));
    expect(props.onEditTask).toHaveBeenCalledWith(baseTask, 10);
  });

  it("チェックリスト項目が表示されること", () => {
    renderTaskCard({ task: taskWithChecklists });
    expect(screen.getByText("チェック項目A")).toBeInTheDocument();
    expect(screen.getByText("チェック項目B")).toBeInTheDocument();
  });

  it("期限がある場合に期限が表示されること", () => {
    renderTaskCard({ task: { ...baseTask, due_date: "2026-05-21" } });
    expect(screen.getByText(/2026\/05\/21/)).toBeInTheDocument();
  });

  it("期限切れ状態のラベルが表示されること", () => {
    renderTaskCard({
      task: { ...baseTask, due_date: "2026-05-21" },
      dueHighlight: { status: "overdue", daysUntilDue: -2 },
    });
    expect(screen.getByText("2日遅れ")).toBeInTheDocument();
  });

  it("チェックリストのトグルで API が呼ばれ onTaskPatched が実行されること", async () => {
    const updatedItem = {
      id: 101,
      task_id: 1,
      subtask_id: null,
      content: "チェック項目A",
      completed: true,
      position: 1000,
    };
    vi.mocked(api.updateChecklistItem).mockResolvedValue(updatedItem);

    const onTaskPatched = vi.fn();
    renderTaskCard({ task: taskWithChecklists, onTaskPatched });

    // 未完了のチェックリストボタンをクリック
    fireEvent.click(
      screen.getByRole("button", {
        name: "チェックリスト「チェック項目A」を完了にする",
      }),
    );

    await waitFor(() => {
      expect(api.updateChecklistItem).toHaveBeenCalledWith(101, {
        completed: true,
      });
      expect(onTaskPatched).toHaveBeenCalledWith(1, expect.any(Function));
    });
    const updater = onTaskPatched.mock.calls[0][1] as (prev: Task) => Task;
    expect(updater(taskWithChecklists).checklists).toEqual([
      updatedItem,
      taskWithChecklists.checklists[1],
    ]);
  });

  it("連続トグルの応答が先行する更新を上書きしないこと", async () => {
    vi.mocked(api.updateChecklistItem).mockImplementation(async (id) => ({
      id,
      task_id: 1,
      subtask_id: null,
      content: id === 101 ? "チェック項目A" : "チェック項目B",
      completed: id === 101,
      position: id === 101 ? 1000 : 2000,
    }));
    const onTaskPatched = vi.fn();
    renderTaskCard({ task: taskWithChecklists, onTaskPatched });

    fireEvent.click(
      screen.getByRole("button", {
        name: "チェックリスト「チェック項目A」を完了にする",
      }),
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: "チェックリスト「チェック項目B」を未完了にする",
      }),
    );

    // 各トグルの反映 2 回と、最後の要求の取り直し 1 回 (古い要求の応答は捨てる)
    await waitFor(() => expect(onTaskPatched).toHaveBeenCalledTimes(3));
    // クリック時点の task ではなく、直前の更新結果に対して順に適用する
    const result = onTaskPatched.mock.calls.reduce(
      (acc: Task, [, updater]) => (updater as (prev: Task) => Task)(acc),
      taskWithChecklists,
    );
    expect(result.checklists.map((c) => c.completed)).toEqual([true, false]);
  });

  it("チェックリストのトグル後にタスクを取り直して子要素ごと反映すること", async () => {
    vi.mocked(api.updateChecklistItem).mockResolvedValue({
      id: 101,
      task_id: 1,
      subtask_id: null,
      content: "チェック項目A",
      completed: true,
      position: 1000,
    });
    // 個別 API がサーバー側で revision を進めた後の最新タスク
    const fetched: Task = {
      ...taskWithChecklists,
      revision: 5,
      comments: [
        {
          id: 201,
          task_id: 1,
          content: "他の人のコメント",
          created_at: "2026-12-16T00:00:00Z",
          position: 1000,
          user_id: null,
          author_name: null,
        },
      ],
    };
    vi.mocked(api.fetchTask).mockResolvedValue(fetched);

    const onTaskPatched = vi.fn();
    renderTaskCard({ task: taskWithChecklists, onTaskPatched });
    fireEvent.click(
      screen.getByRole("button", {
        name: "チェックリスト「チェック項目A」を完了にする",
      }),
    );

    await waitFor(() => expect(onTaskPatched).toHaveBeenCalledTimes(2));
    expect(api.fetchTask).toHaveBeenCalledWith(taskWithChecklists.id);
    const refresh = onTaskPatched.mock.calls[1][1] as (prev: Task) => Task;
    // 他の人の変更を含む詳細に置き換える
    const current = { ...taskWithChecklists, revision: 3 };
    expect(refresh(current)).toEqual(fetched);
    // 応答が前後しても古い内容へ戻らない
    const newer = { ...current, revision: 7 };
    expect(refresh(newer)).toBe(newer);
  });

  it("revision の取り直しに失敗してもトグル結果は残りエラーを出さないこと", async () => {
    vi.mocked(api.updateChecklistItem).mockResolvedValue({
      id: 101,
      task_id: 1,
      subtask_id: null,
      content: "チェック項目A",
      completed: true,
      position: 1000,
    });
    vi.mocked(api.fetchTask).mockRejectedValue(new Error("network error"));

    const onTaskPatched = vi.fn();
    renderTaskCard({ task: taskWithChecklists, onTaskPatched });
    fireEvent.click(
      screen.getByRole("button", {
        name: "チェックリスト「チェック項目A」を完了にする",
      }),
    );

    await waitFor(() => {
      expect(api.fetchTask).toHaveBeenCalled();
    });
    // トグル結果の反映のみで、取り直し失敗による追加の反映はない
    expect(onTaskPatched).toHaveBeenCalledTimes(1);
    const updater = onTaskPatched.mock.calls[0][1] as (prev: Task) => Task;
    expect(updater(taskWithChecklists).checklists[0]).toMatchObject({
      id: 101,
      completed: true,
    });
  });

  it("完了トグル後にサーバーの revision を反映し子要素を保持すること", async () => {
    // PUT /tasks/:id のレスポンスは子要素を含まないタスク行のみ
    vi.mocked(api.updateTask).mockResolvedValue({
      id: 1,
      column_id: 10,
      content: "テストタスク",
      due_date: null,
      position: 1000,
      completed: true,
      revision: 2,
    } as Task);

    const onTaskPatched = vi.fn();
    renderTaskCard({ task: taskWithChecklists, onTaskPatched });
    fireEvent.click(
      screen.getByRole("button", {
        name: "タスク「テストタスク」を完了にする",
      }),
    );

    await waitFor(() => {
      expect(api.updateTask).toHaveBeenCalledWith(1, { completed: true });
      expect(onTaskPatched).toHaveBeenCalledWith(1, expect.any(Function));
    });
    const updater = onTaskPatched.mock.calls[0][1] as (prev: Task) => Task;
    expect(updater(taskWithChecklists)).toEqual({
      ...taskWithChecklists,
      completed: true,
      revision: 2,
    });
  });

  it("完了トグルの応答の revision が飛んでいたら詳細を取り直すこと", async () => {
    vi.mocked(api.updateTask).mockResolvedValue({
      ...baseTask,
      completed: true,
      revision: baseTask.revision + 2,
    });
    const fetched: Task = {
      ...taskWithChecklists,
      completed: true,
      checklists: [],
      revision: baseTask.revision + 2,
    };
    vi.mocked(api.fetchTask).mockResolvedValue(fetched);

    const onTaskPatched = vi.fn();
    renderTaskCard({ task: taskWithChecklists, onTaskPatched });
    fireEvent.click(
      screen.getByRole("button", {
        name: "タスク「テストタスク」を完了にする",
      }),
    );

    await waitFor(() => expect(onTaskPatched).toHaveBeenCalledTimes(2));
    expect(api.fetchTask).toHaveBeenCalledWith(taskWithChecklists.id);
    const reload = onTaskPatched.mock.calls[1][1] as (prev: Task) => Task;
    expect(reload(taskWithChecklists)).toEqual(fetched);
  });

  it("API エラー時に onTaskPatched が呼ばれないこと", async () => {
    vi.mocked(api.updateChecklistItem).mockRejectedValue(
      new Error("network error"),
    );
    const onTaskPatched = vi.fn();
    renderTaskCard({ task: taskWithChecklists, onTaskPatched });
    fireEvent.click(
      screen.getByRole("button", {
        name: "チェックリスト「チェック項目A」を完了にする",
      }),
    );

    await waitFor(() => {
      expect(onTaskPatched).not.toHaveBeenCalled();
    });
  });

  it("削除ボタンをクリックすると確認ダイアログが表示されること", () => {
    renderTaskCard();
    const deleteBtn = screen.getByRole("button", {
      name: "タスク「テストタスク」を削除",
    });
    fireEvent.click(deleteBtn);
    expect(
      screen.getByText("「テストタスク」を削除しますか？"),
    ).toBeInTheDocument();
    expect(screen.getByText("削除する")).toBeInTheDocument();
  });

  it("確認ダイアログで削除を確定すると onDeleteTask が呼ばれること", () => {
    const props = renderTaskCard();
    fireEvent.click(
      screen.getByRole("button", { name: "タスク「テストタスク」を削除" }),
    );
    fireEvent.click(screen.getByText("削除する"));
    expect(props.onDeleteTask).toHaveBeenCalledWith(10, 1);
  });

  it("確認ダイアログでキャンセルすると onDeleteTask が呼ばれないこと", () => {
    const props = renderTaskCard();
    fireEvent.click(
      screen.getByRole("button", { name: "タスク「テストタスク」を削除" }),
    );
    fireEvent.click(screen.getByText("キャンセル"));
    expect(props.onDeleteTask).not.toHaveBeenCalled();
  });

  it("サブタスクが表示されること", () => {
    renderTaskCard({ task: taskWithSubtasks });
    expect(screen.getByText("サブタスク1")).toBeInTheDocument();
    expect(screen.getByText("サブチェック")).toBeInTheDocument();
  });

  it("サブタスク配下のチェックリストをトグルできること", async () => {
    const updatedItem = {
      id: 301,
      task_id: null,
      subtask_id: 201,
      content: "サブチェック",
      completed: true,
      position: 1000,
    };
    vi.mocked(api.updateChecklistItem).mockResolvedValue(updatedItem);
    const onTaskPatched = vi.fn();

    renderTaskCard({ task: taskWithSubtasks, onTaskPatched });

    fireEvent.click(
      screen.getByRole("button", {
        name: "サブタスク「サブタスク1」のチェックリスト「サブチェック」を完了にする",
      }),
    );

    await waitFor(() => {
      expect(api.updateChecklistItem).toHaveBeenCalledWith(301, {
        completed: true,
      });
      expect(onTaskPatched).toHaveBeenCalledWith(1, expect.any(Function));
    });
    const updater = onTaskPatched.mock.calls[0][1] as (prev: Task) => Task;
    expect(updater(taskWithSubtasks).subtasks[0].checklists).toEqual([
      updatedItem,
    ]);
  });

  it("サブタスクの期限と、そのうち最も早い期限を期限切れとして表示すること", () => {
    const { container } = render(
      <TaskCard
        {...createTaskCardProps({
          task: {
            ...taskWithSubtasks,
            subtasks: [
              { ...taskWithSubtasks.subtasks[0], due_date: "2000-01-02" },
              {
                ...taskWithSubtasks.subtasks[0],
                id: 202,
                content: "サブタスク2",
                due_date: "2000-01-01",
                checklists: [],
              },
            ],
          },
        })}
      />,
      { wrapper: createQueryWrapper() },
    );

    expect(screen.getByText("サブタスク 2000/01/01")).toBeInTheDocument();
    expect(screen.getByText("2000/01/02")).toBeInTheDocument();
    expect(
      container.querySelectorAll(".subtask-due-date.task-due-date-overdue"),
    ).toHaveLength(3);
  });

  it("タスクが完了済みならサブタスクの期限を強調しないこと", () => {
    const { container } = render(
      <TaskCard
        {...createTaskCardProps({
          task: {
            ...taskWithSubtasks,
            completed: true,
            subtasks: [
              { ...taskWithSubtasks.subtasks[0], due_date: "2000-01-01" },
            ],
          },
        })}
      />,
      { wrapper: createQueryWrapper() },
    );

    expect(screen.getByText("サブタスク 2000/01/01")).toBeInTheDocument();
    expect(
      container.querySelector(".task-due-date-overdue"),
    ).not.toBeInTheDocument();
  });

  it("サブタスクの完了ボタンで API を呼び、結果をマージして revision を取り直すこと", async () => {
    const updated = {
      id: 201,
      task_id: 1,
      content: "サブタスク1",
      start_date: null,
      due_date: null,
      completed: true,
      position: 1000,
    };
    vi.mocked(api.updateSubtask).mockResolvedValue(updated);
    const props = renderTaskCard({ task: taskWithSubtasks });

    fireEvent.click(
      screen.getByRole("button", {
        name: "サブタスク「サブタスク1」を完了にする",
      }),
    );

    await waitFor(() => {
      expect(api.updateSubtask).toHaveBeenCalledWith(201, { completed: true });
      expect(api.fetchTask).toHaveBeenCalledWith(taskWithSubtasks.id);
    });
    const updater = vi.mocked(props.onTaskPatched).mock.calls[0][1];
    const patched = updater(taskWithSubtasks).subtasks[0];
    expect(patched.completed).toBe(true);
    // レスポンスに無いチェックリストは保持する
    expect(patched.checklists).toEqual(taskWithSubtasks.subtasks[0].checklists);
  });

  it("完了済みサブタスクは取り消し線で表示し、期限を強調しないこと", () => {
    const { container } = render(
      <TaskCard
        {...createTaskCardProps({
          task: {
            ...taskWithSubtasks,
            subtasks: [
              {
                ...taskWithSubtasks.subtasks[0],
                completed: true,
                start_date: null,
                due_date: "2000-01-01",
              },
            ],
          },
        })}
      />,
      { wrapper: createQueryWrapper() },
    );

    expect(screen.getByText("サブタスク1")).toHaveClass(
      "subtask-title-completed",
    );
    expect(
      screen.getByRole("button", {
        name: "サブタスク「サブタスク1」を未完了にする",
      }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/^サブタスク 2000/)).not.toBeInTheDocument();
    expect(
      container.querySelector(".task-due-date-overdue"),
    ).not.toBeInTheDocument();
  });
});
