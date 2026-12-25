import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  within,
  waitFor,
} from "@testing-library/react";
import {
  GANTT_PERIOD_STORAGE_KEY,
  GanttView,
} from "../components/gantt/GanttView";
import * as tasksApi from "../api/tasks";
import * as subtasksApi from "../api/subtasks";
import type { Row, Task } from "../types";
import { GANTT_DAY_WIDTH } from "../components/gantt/GanttRowBlock";
import { baseTask, createQueryWrapper, sampleBoardRows } from "./testUtils";

vi.mock("../api/tasks");
vi.mock("../api/subtasks");

const reportError = vi.fn();
vi.mock("../context/useOperationError", () => ({
  useOperationError: () => ({ reportError }),
}));

describe("GanttView", () => {
  const onRowHeaderRender = vi.fn((row: { title: string }) => (
    <h2>{row.title}</h2>
  ));
  const onTaskClick = vi.fn();
  const onTaskPatched =
    vi.fn<(taskId: number, updater: (prev: Task) => Task) => void>();

  beforeEach(() => {
    vi.clearAllMocks();
    // jsdom は Pointer Capture を実装していない
    HTMLElement.prototype.setPointerCapture = vi.fn();
  });

  afterEach(() => {
    window.localStorage.clear();
    // @ts-expect-error テスト用に足したスタブを外す
    delete HTMLElement.prototype.setPointerCapture;
  });

  const task: Task = {
    ...baseTask,
    content: "設計",
    start_date: "2026-12-01",
    due_date: "2026-12-10",
    subtask_count: 2,
    comment_count: 0,
    checklist_count: 0,
    subtask_schedule: [
      {
        id: 51,
        content: "画面設計",
        start_date: "2026-12-01",
        due_date: "2026-12-04",
        completed: false,
      },
      {
        id: 52,
        content: "API 設計",
        start_date: null,
        due_date: "2026-12-08",
        completed: true,
      },
    ],
  };

  /** 1 行目の先頭カラムにタスクを置いた行データを作る。 */
  const rowsWith = (...tasks: Task[]): Row[] => {
    const rows = structuredClone(sampleBoardRows);
    rows[0].columns[0].tasks = tasks;
    return rows;
  };

  const renderGantt = (rows: Row[]) =>
    render(
      <GanttView
        rows={rows}
        onRowHeaderRender={onRowHeaderRender}
        onTaskClick={onTaskClick}
        onTaskPatched={onTaskPatched}
      />,
      { wrapper: createQueryWrapper() },
    );

  /** `onTaskPatched` に渡された更新関数を順に適用した結果を返す。 */
  const applyPatches = (initial: Task): Task =>
    onTaskPatched.mock.calls.reduce<Task>(
      (acc, [, updater]) => updater(acc),
      initial,
    );

  /** バー (またはその端) を指定日数ぶんドラッグする。 */
  const dragBy = (element: Element, days: number) => {
    fireEvent.pointerDown(element, { button: 0, pointerId: 1, clientX: 100 });
    fireEvent.pointerMove(element, {
      pointerId: 1,
      clientX: 100 + days * GANTT_DAY_WIDTH,
    });
    fireEvent.pointerUp(element, {
      pointerId: 1,
      clientX: 100 + days * GANTT_DAY_WIDTH,
    });
  };

  it("タスクとサマリーのサブタスクを期間付きで表示する", () => {
    renderGantt(rowsWith(task));

    const taskButton = screen.getByRole("button", {
      name: /設計.*12\/1 – 12\/10/,
    });
    expect(
      within(taskButton).getByText("カラム1 · 12/1 – 12/10"),
    ).toBeInTheDocument();
    expect(screen.getByText("画面設計")).toBeInTheDocument();
    expect(screen.getByText("期限 12/8")).toBeInTheDocument();
    expect(screen.getByText("タスクがありません")).toBeInTheDocument();
  });

  it("タスク名とサブタスク名のクリックで親タスクの編集を開く", () => {
    renderGantt(rowsWith(task));

    fireEvent.click(screen.getByText("画面設計"));
    expect(onTaskClick).toHaveBeenCalledWith(task, 10);

    fireEvent.click(screen.getByText("設計"));
    expect(onTaskClick).toHaveBeenCalledTimes(2);
  });

  it("サブタスクを畳んで隠せる", () => {
    renderGantt(rowsWith(task));

    const toggle = screen.getByRole("button", {
      name: "「設計」のサブタスクを隠す",
    });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(toggle);

    expect(screen.queryByText("画面設計")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "「設計」のサブタスクを表示" }),
    ).toHaveAttribute("aria-expanded", "false");
  });

  it("完了したサブタスクと日付の無いタスクを区別して描画する", () => {
    const { container } = renderGantt(
      rowsWith(task, { ...baseTask, id: 2, content: "未定" }),
    );

    expect(
      container.querySelectorAll(".gantt-bar-milestone.gantt-bar-done"),
    ).toHaveLength(1);
    expect(screen.getByText("カラム1 · 日付なし")).toBeInTheDocument();
    // バーは期間付きのタスク・サブタスクとマイルストーンの 3 本だけ
    expect(container.querySelectorAll(".gantt-bar")).toHaveLength(3);
  });

  it("タスクのバーをドラッグすると期間を保ったまま日付をずらして保存する", async () => {
    vi.mocked(tasksApi.updateTask).mockResolvedValue({
      ...task,
      start_date: "2026-12-03",
      due_date: "2026-12-12",
      revision: task.revision + 1,
    });
    const { container } = renderGantt(rowsWith(task));

    dragBy(container.querySelector(".gantt-bar-task")!, 2);

    await waitFor(() =>
      expect(tasksApi.updateTask).toHaveBeenCalledWith(task.id, {
        start_date: "2026-12-03",
        due_date: "2026-12-12",
      }),
    );
    await waitFor(() =>
      expect(applyPatches(task)).toMatchObject({
        start_date: "2026-12-03",
        due_date: "2026-12-12",
        revision: task.revision + 1,
      }),
    );
    expect(onTaskClick).not.toHaveBeenCalled();
  });

  it("右端をつかむと期限日だけを変え、開始日より前には縮めない", async () => {
    vi.mocked(tasksApi.updateTask).mockResolvedValue(task);
    const { container } = renderGantt(rowsWith(task));

    dragBy(
      container.querySelector(".gantt-bar-task .gantt-bar-handle-end")!,
      -20,
    );

    await waitFor(() =>
      expect(tasksApi.updateTask).toHaveBeenCalledWith(task.id, {
        start_date: "2026-12-01",
        due_date: "2026-12-01",
      }),
    );
  });

  it("動かさずに離したバーは編集画面を開き、保存しない", () => {
    const { container } = renderGantt(rowsWith(task));

    dragBy(container.querySelector(".gantt-bar-task")!, 0);

    expect(onTaskClick).toHaveBeenCalledWith(task, 10);
    expect(tasksApi.updateTask).not.toHaveBeenCalled();
  });

  it("サブタスクのバーをドラッグすると保存し、親タスクを取り直す", async () => {
    vi.mocked(subtasksApi.updateSubtask).mockResolvedValue({
      id: 51,
      task_id: task.id,
      content: "画面設計",
      start_date: "2026-11-30",
      due_date: "2026-12-03",
      completed: false,
      position: 1000,
    });
    vi.mocked(tasksApi.fetchTask).mockResolvedValue({
      ...task,
      revision: 9,
      subtask_schedule: task.subtask_schedule?.map((s) =>
        s.id === 51
          ? { ...s, start_date: "2026-11-30", due_date: "2026-12-03" }
          : s,
      ),
      subtasks: task.subtasks.map((s) =>
        s.id === 51
          ? { ...s, start_date: "2026-11-30", due_date: "2026-12-03" }
          : s,
      ),
    });
    const { container } = renderGantt(rowsWith(task));

    dragBy(container.querySelector(".gantt-bar-subtask.gantt-bar-range")!, -1);

    await waitFor(() =>
      expect(subtasksApi.updateSubtask).toHaveBeenCalledWith(51, {
        start_date: "2026-11-30",
        due_date: "2026-12-03",
      }),
    );
    await waitFor(() => expect(applyPatches(task).revision).toBe(9));
    expect(applyPatches(task).subtask_schedule?.[0]).toMatchObject({
      start_date: "2026-11-30",
      due_date: "2026-12-03",
    });
  });

  it("保存に失敗したら元の日付に戻してエラーを通知する", async () => {
    vi.mocked(tasksApi.updateTask).mockRejectedValue(new Error("fail"));
    const { container } = renderGantt(rowsWith(task));

    dragBy(container.querySelector(".gantt-bar-task")!, 3);

    await waitFor(() =>
      expect(reportError).toHaveBeenCalledWith(
        "タスクの日付の変更に失敗しました",
        expect.any(Error),
      ),
    );
    expect(applyPatches(task)).toMatchObject({
      start_date: "2026-12-01",
      due_date: "2026-12-10",
    });
  });

  it("遠い日付があると「すべて」で絞ったことを知らせ、期間指定では消す", () => {
    renderGantt(rowsWith({ ...task, due_date: "9999-12-31" }));
    const message = "日付の幅が広いため、3 年分だけを表示しています";

    expect(screen.getByText(message)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "期間指定" }));

    expect(screen.queryByText(message)).not.toBeInTheDocument();
  });

  it("表示期間のプリセットを選ぶと範囲を切り替えて保存する", () => {
    renderGantt(rowsWith(task));
    const now = new Date();
    const thisMonth = `${now.getFullYear()}年${now.getMonth() + 1}月`;

    fireEvent.click(screen.getByRole("button", { name: "今月" }));

    expect(screen.getByRole("button", { name: "今月" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    // 今月だけの表示なので、月の見出しは 1 つだけになる
    const header = document.querySelector(".gantt-scale-months")!;
    expect(header.children).toHaveLength(1);
    expect(header).toHaveTextContent(thisMonth);
    expect(window.localStorage.getItem(GANTT_PERIOD_STORAGE_KEY)).toBe(
      '{"mode":"month"}',
    );
  });

  it("保存済みの期間指定で開き、不正な入力は反映せずに知らせる", () => {
    window.localStorage.setItem(
      GANTT_PERIOD_STORAGE_KEY,
      '{"mode":"custom","from":"2026-11-25","to":"2026-12-05"}',
    );
    const { container } = renderGantt(rowsWith(task));

    expect(screen.getByLabelText("表示開始日")).toHaveValue("2026-11-25");
    expect(container.querySelectorAll(".gantt-scale-day")).toHaveLength(11);

    fireEvent.change(screen.getByLabelText("表示終了日"), {
      target: { value: "2026-11-01" },
    });

    expect(
      screen.getByText("終了日は開始日以降にしてください"),
    ).toBeInTheDocument();
    expect(container.querySelectorAll(".gantt-scale-day")).toHaveLength(11);
    expect(window.localStorage.getItem(GANTT_PERIOD_STORAGE_KEY)).toContain(
      "2026-12-05",
    );
  });
});
