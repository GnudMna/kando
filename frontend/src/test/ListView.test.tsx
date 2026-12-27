import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ListView } from "../components/list/ListView";
import * as api from "../api";
import type { Row, Task } from "../types";
import {
  baseTask,
  createQueryWrapper,
  sampleBoardRows,
  taskWithChecklists,
  taskWithSubtasks,
} from "./testUtils";
import type { DueHighlightResult } from "../utils/dueDate";

vi.mock("../api");

describe("ListView", () => {
  const onRowHeaderRender = vi.fn(
    (row: { title: string }, extraActions?: React.ReactNode) => (
      <div>
        <h2>{row.title}</h2>
        {extraActions}
      </div>
    ),
  );
  const onTaskClick = vi.fn();
  const onDeleteTask = vi.fn();
  const onCopyTask = vi.fn();
  const onAddTask = vi.fn();
  const onTaskUpdated = vi.fn();
  const onTaskPatched = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    // 詳細未読み込みのタスクは表示時に IntersectionObserver で遅延取得を始める
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        observe = vi.fn();
        disconnect = vi.fn();
        unobserve = vi.fn();
        takeRecords = vi.fn(() => []);
      },
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** 1 行目の先頭カラムにタスクを置いた行データを作る。 */
  const rowsWith = (...tasks: Task[]): Row[] => {
    const rows = structuredClone(sampleBoardRows);
    rows[0].columns[0].tasks = tasks;
    return rows;
  };

  const renderListView = (
    overrides?: Partial<React.ComponentProps<typeof ListView>>,
  ) => {
    const taskDueHighlights = new Map<number, DueHighlightResult>([
      [baseTask.id, { status: "none", daysUntilDue: null }],
    ]);

    return render(
      <ListView
        rows={rowsWith(baseTask)}
        taskDueHighlights={taskDueHighlights}
        dueSoonDays={3}
        onRowHeaderRender={onRowHeaderRender}
        onTaskClick={onTaskClick}
        onDeleteTask={onDeleteTask}
        onCopyTask={onCopyTask}
        onAddTask={onAddTask}
        onTaskUpdated={onTaskUpdated}
        onTaskPatched={onTaskPatched}
        {...overrides}
      />,
      { wrapper: createQueryWrapper() },
    );
  };

  /** 画面に並んでいる順のタスク名。 */
  const taskTitles = () =>
    screen
      .getAllByRole("button", { name: /^タスク「.+」を(未完了|完了)にする$/ })
      .map((button) => /「(.+)」/.exec(button.getAttribute("aria-label")!)![1]);

  it("全ステータスのタスクを 1 つの表にまとめ、列名は行ごとに 1 回だけ出す", () => {
    const rows = rowsWith(baseTask).slice(0, 1);
    rows[0].columns[1].tasks = [
      { ...baseTask, id: 2, column_id: 11, content: "別のタスク" },
    ];
    renderListView({ rows });

    expect(screen.getByText("行1")).toBeInTheDocument();
    expect(taskTitles()).toEqual(["テストタスク", "別のタスク"]);
    expect(
      screen.getAllByTitle("ステータス").map((e) => e.textContent),
    ).toEqual(["カラム1", "カラム2"]);
    expect(
      screen.getAllByRole("button", { name: /^期限で並べ替え/ }),
    ).toHaveLength(1);
  });

  it("列名を押すと並べ替え、並び順を次の表示に引き継ぐ", () => {
    const rows = rowsWith(
      { ...baseTask, id: 1, content: "期限なし" },
      { ...baseTask, id: 2, content: "遅い", due_date: "2026-06-10" },
      { ...baseTask, id: 3, content: "早い", due_date: "2026-06-01" },
    ).slice(0, 1);
    const { unmount } = renderListView({ rows });
    expect(taskTitles()).toEqual(["期限なし", "遅い", "早い"]);

    fireEvent.click(screen.getByRole("button", { name: "期限で並べ替え" }));
    expect(taskTitles()).toEqual(["早い", "遅い", "期限なし"]);

    fireEvent.click(
      screen.getByRole("button", { name: "期限で並べ替え (現在: 昇順)" }),
    );
    expect(taskTitles()).toEqual(["遅い", "早い", "期限なし"]);

    unmount();
    renderListView({ rows });
    expect(taskTitles()).toEqual(["遅い", "早い", "期限なし"]);
  });

  it("タスク名クリックで onTaskClick を呼ぶ", () => {
    renderListView();
    fireEvent.click(screen.getByText("テストタスク"));
    expect(onTaskClick).toHaveBeenCalledTimes(1);
    expect(onTaskClick).toHaveBeenCalledWith(baseTask, 10);
  });

  it("削除は確認ダイアログで承認してから onDeleteTask を呼ぶ", () => {
    renderListView();
    fireEvent.click(screen.getByTitle("削除"));
    expect(onDeleteTask).not.toHaveBeenCalled();
    expect(onTaskClick).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "削除する" }));
    expect(onDeleteTask).toHaveBeenCalledWith(10, baseTask.id);
  });

  it("コピーボタンで onCopyTask を呼ぶ", () => {
    renderListView();
    fireEvent.click(
      screen.getByRole("button", { name: "タスク「テストタスク」をコピー" }),
    );
    expect(onCopyTask).toHaveBeenCalledWith(10, baseTask.id);
    expect(onTaskClick).not.toHaveBeenCalled();
  });

  it("追加ボタンで先頭のステータスに onAddTask を呼ぶ", () => {
    renderListView({ rows: rowsWith(baseTask).slice(0, 1) });
    fireEvent.click(
      screen.getByRole("button", { name: "「カラム1」にタスクを追加" }),
    );
    expect(onAddTask).toHaveBeenCalledWith(10, 1);
  });

  it("検索中と閲覧のみの行では追加ボタンを出さない", () => {
    const rows = rowsWith(baseTask).slice(0, 1);
    const { unmount } = renderListView({ rows, canAddTask: false });
    expect(
      screen.queryByRole("button", { name: /タスクを追加/ }),
    ).not.toBeInTheDocument();
    unmount();

    renderListView({ rows: [{ ...rows[0], permission: "view" }] });
    expect(
      screen.queryByRole("button", { name: /タスクを追加/ }),
    ).not.toBeInTheDocument();
  });

  it("タスクがない行は列名を出さずに空状態を表示する", () => {
    renderListView({ rows: rowsWith().slice(0, 1) });
    expect(screen.getByText("タスクがありません")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /で並べ替え/ }),
    ).not.toBeInTheDocument();
  });

  it("カラムがない行は空状態を表示する", () => {
    const rows = rowsWith(baseTask);
    rows[1].columns = [];
    renderListView({ rows });
    expect(screen.getByText("カラムがありません")).toBeInTheDocument();
  });

  it("完了ボタンで API を呼び onTaskPatched を実行する", async () => {
    vi.mocked(api.updateTask).mockResolvedValue({
      ...baseTask,
      completed: true,
      revision: 2,
    });
    renderListView();

    fireEvent.click(
      screen.getByRole("button", {
        name: "タスク「テストタスク」を完了にする",
      }),
    );

    await waitFor(() => {
      expect(api.updateTask).toHaveBeenCalledWith(baseTask.id, {
        completed: true,
      });
      expect(onTaskPatched).toHaveBeenCalledWith(
        baseTask.id,
        expect.any(Function),
      );
    });
    expect(onTaskClick).not.toHaveBeenCalled();
  });

  it("サブタスクとチェックリストの進捗を表示し、展開すると内訳を表示する", () => {
    const task: Task = {
      ...taskWithSubtasks,
      checklists: taskWithChecklists.checklists,
    };
    renderListView({ rows: rowsWith(task) });

    expect(screen.getByText(/サブタスク 0\/1/)).toBeInTheDocument();
    // タスク直下 2 件 + サブタスク配下 1 件のうち完了は 1 件
    expect(screen.getByText(/チェック 1\/3/)).toBeInTheDocument();
    expect(screen.queryByText("サブタスク1")).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: "タスク「テストタスク」の内訳を開く",
      }),
    );

    // サブタスク配下の件数は、サブタスクの行の進捗の列に出す
    expect(screen.getByText(/チェック 0\/1/)).toBeInTheDocument();
    expect(screen.getByText("サブタスク1")).toBeInTheDocument();
    expect(screen.getByText("サブチェック")).toBeInTheDocument();
    expect(screen.getByText("チェック項目A")).toBeInTheDocument();
    expect(screen.getByText("チェック項目B")).toBeInTheDocument();
    expect(onTaskClick).not.toHaveBeenCalled();
  });

  it("詳細未読み込みのタスクは件数だけを表示する", () => {
    const summaryTask: Task = {
      ...baseTask,
      subtask_count: 2,
      checklist_count: 4,
      comment_count: 3,
    };
    renderListView({ rows: rowsWith(summaryTask) });

    expect(screen.getByText("サブタスク 2")).toBeInTheDocument();
    expect(screen.getByText("チェック 4")).toBeInTheDocument();
    expect(screen.getByTitle("コメント")).toHaveTextContent("3");
  });

  it("子要素がないタスクには展開ボタンを出さない", () => {
    renderListView();
    expect(
      screen.queryByRole("button", { name: /内訳を開く/ }),
    ).not.toBeInTheDocument();
  });

  it("期限切れラベルを表示する", () => {
    const overdueTask = { ...baseTask, due_date: "2026-05-21" };
    renderListView({
      rows: rowsWith(overdueTask),
      taskDueHighlights: new Map([
        [overdueTask.id, { status: "overdue", daysUntilDue: -2 }],
      ]),
    });

    expect(screen.getByText("2日遅れ")).toBeInTheDocument();
    expect(screen.getByText(/2026\/05\/21/)).toBeInTheDocument();
  });
});
