// KanbanBoard コンポーネントのユニットテスト
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  act,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { KanbanBoard } from "../components/kanban/KanbanBoard";
import { useBoard } from "../hooks/useBoard";
import { fetchBoard, fetchBoardSearch } from "../api/board";
import { useAppNavigation } from "../context/useAppNavigation";
import { createQueryClient } from "../api/queryClient";
import { queryKeys } from "../api/queryKeys";
import {
  createMockUseBoardReturn,
  createQueryWrapper,
  sampleBoardRows,
} from "./testUtils";
import type { Task } from "../types";

const sampleTask = (): Task => sampleBoardRows[0].columns[0].tasks[0];

vi.mock("../hooks/useBoard");
vi.mock("../api/board");

vi.mock("../components/TaskEditModal", () => ({
  TaskEditModal: ({
    task,
    onClose,
    onCreate,
  }: {
    task: Task;
    onClose: (reason: "saved" | "dismiss") => void;
    onCreate?: (payload: unknown, memoIds: number[]) => Promise<Task>;
  }) => (
    <div role="dialog" aria-label="タスク編集モーダル">
      <span>{task.content}</span>
      {onCreate && (
        <button
          type="button"
          onClick={() => void onCreate({ content: "作成内容" }, [])}
        >
          モーダルで作成
        </button>
      )}
      <button type="button" onClick={() => onClose("dismiss")}>
        モーダルを閉じる
      </button>
    </div>
  ),
}));

vi.mock("../components/list/ListView", () => ({
  // canAddTask の既定値は実物の ListView に合わせる
  ListView: ({
    rows,
    canAddTask = true,
  }: {
    rows: unknown[];
    canAddTask?: boolean;
  }) => (
    <div>
      <div data-testid="list-view">{rows.length} rows in list</div>
      {canAddTask && <button type="button">リストでタスクを追加</button>}
    </div>
  ),
}));

vi.mock("../components/gantt/GanttView", () => ({
  GanttView: ({ rows }: { rows: unknown[] }) => (
    <div data-testid="gantt-view">{rows.length} rows in gantt</div>
  ),
}));

describe("KanbanBoard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchBoard).mockResolvedValue(structuredClone(sampleBoardRows));
    vi.mocked(fetchBoardSearch).mockResolvedValue({
      rows: structuredClone(sampleBoardRows),
      truncated: false,
    });
    vi.mocked(useBoard).mockReturnValue(
      createMockUseBoardReturn() as ReturnType<typeof useBoard>,
    );
  });

  it("読み込み中はローディング表示になること", () => {
    vi.mocked(useBoard).mockReturnValue(
      createMockUseBoardReturn({
        isLoading: true,
        rows: [],
      }) as ReturnType<typeof useBoard>,
    );

    render(<KanbanBoard />, { wrapper: createQueryWrapper() });
    expect(screen.getByText("読み込み中…")).toBeInTheDocument();
  });

  it("行・カラム・タスクが表示されること", () => {
    render(<KanbanBoard />, { wrapper: createQueryWrapper() });
    expect(screen.getByText("行1")).toBeInTheDocument();
    expect(screen.getByText("行2")).toBeInTheDocument();
    expect(screen.getByText("カラム1")).toBeInTheDocument();
    expect(screen.getByText("テストタスク")).toBeInTheDocument();
  });

  it("ボード統計が表示されること", () => {
    render(<KanbanBoard />, { wrapper: createQueryWrapper() });
    const stats = screen.getByLabelText("ボード統計");
    expect(stats).toHaveTextContent("2");
    expect(stats).toHaveTextContent("3");
    expect(stats).toHaveTextContent("1");
  });

  it("行がない場合は空状態を表示すること", () => {
    vi.mocked(useBoard).mockReturnValue(
      createMockUseBoardReturn({ rows: [] }) as ReturnType<typeof useBoard>,
    );

    render(<KanbanBoard />, { wrapper: createQueryWrapper() });
    expect(screen.getByText("まだ行がありません")).toBeInTheDocument();
  });

  it("読み込みに失敗した場合は空状態ではなく再試行ボタンを表示すること", async () => {
    const reload = vi.fn();
    vi.mocked(useBoard).mockReturnValue(
      createMockUseBoardReturn({
        rows: [],
        loadFailed: true,
        reload,
      }) as ReturnType<typeof useBoard>,
    );
    const user = userEvent.setup();

    render(<KanbanBoard />, { wrapper: createQueryWrapper() });

    expect(screen.getByRole("alert")).toHaveTextContent(
      "ボードの読み込みに失敗しました",
    );
    expect(screen.queryByText("まだ行がありません")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("ボード統計")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "再試行" }));
    expect(reload).toHaveBeenCalled();
  });

  it("operationError は KanbanBoard では表示しない(App ヘッダー下で表示)", () => {
    vi.mocked(useBoard).mockReturnValue(
      createMockUseBoardReturn({
        operationError: "ボードの読み込みに失敗しました",
      }) as ReturnType<typeof useBoard>,
    );

    render(<KanbanBoard />, { wrapper: createQueryWrapper() });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("検索入力でリストビューに切り替わること", async () => {
    const user = userEvent.setup();
    render(<KanbanBoard />, { wrapper: createQueryWrapper() });

    await user.type(
      screen.getByPlaceholderText("タスク名・サブタスク・コメントで検索"),
      "テスト",
    );

    await waitFor(() => {
      expect(screen.getByTestId("list-view")).toBeInTheDocument();
    });
    expect(screen.getByLabelText("ボード統計")).toHaveTextContent("件ヒット");
    expect(screen.queryByText(/一部のみ表示/)).not.toBeInTheDocument();
  });

  it("検索に失敗した場合は該当なしではなく再試行ボタンを表示すること", async () => {
    vi.mocked(fetchBoardSearch).mockRejectedValueOnce(new Error("失敗"));
    const user = userEvent.setup();
    render(<KanbanBoard />, { wrapper: createQueryWrapper() });

    await user.type(
      screen.getByPlaceholderText("タスク名・サブタスク・コメントで検索"),
      "テ",
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "検索に失敗しました",
    );
    expect(
      screen.queryByText("該当するタスクがありません"),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText("ボード統計")).not.toHaveTextContent(
      "件ヒット",
    );

    await user.click(screen.getByRole("button", { name: "再試行" }));

    expect(await screen.findByTestId("list-view")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("再取得に失敗しても前回の検索結果を表示し続けること", async () => {
    const queryClient = createQueryClient();
    const user = userEvent.setup();
    render(<KanbanBoard />, { wrapper: createQueryWrapper(queryClient) });
    await user.type(
      screen.getByPlaceholderText("タスク名・サブタスク・コメントで検索"),
      "テ",
    );
    await waitFor(() => {
      expect(screen.getByLabelText("ボード統計")).toHaveTextContent("件ヒット");
    });

    vi.mocked(fetchBoardSearch).mockRejectedValue(new Error("失敗"));
    await act(() =>
      queryClient.invalidateQueries({ queryKey: queryKeys.board.searchAll() }),
    );

    await waitFor(() => {
      expect(
        queryClient.getQueryState(queryKeys.board.search("テ"))?.status,
      ).toBe("error");
    });
    expect(screen.getByTestId("list-view")).toBeInTheDocument();
    expect(screen.getByLabelText("ボード統計")).toHaveTextContent("件ヒット");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("検索の失敗表示で検索をクリアすると通常の表示に戻ること", async () => {
    vi.mocked(fetchBoardSearch).mockRejectedValue(new Error("失敗"));
    const user = userEvent.setup();
    render(<KanbanBoard />, { wrapper: createQueryWrapper() });
    const search =
      screen.getByPlaceholderText("タスク名・サブタスク・コメントで検索");
    await user.type(search, "テ");
    await screen.findByRole("alert");

    await user.click(screen.getByRole("button", { name: "検索をクリア" }));

    expect(search).toHaveValue("");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText("テストタスク")).toBeInTheDocument();
  });

  it("検索結果が件数上限で打ち切られたときは、その旨を表示すること", async () => {
    vi.mocked(fetchBoardSearch).mockResolvedValue({
      rows: structuredClone(sampleBoardRows),
      truncated: true,
    });
    const user = userEvent.setup();
    render(<KanbanBoard />, { wrapper: createQueryWrapper() });

    await user.type(
      screen.getByPlaceholderText("タスク名・サブタスク・コメントで検索"),
      "テ",
    );

    expect(await screen.findByText(/一部のみ表示/)).toBeInTheDocument();
  });

  it("中身を未取得の行は読み込み中の枠で表示し、表示範囲を useBoard へ知らせること", async () => {
    const loadVisibleRows = vi.fn();
    vi.mocked(useBoard).mockReturnValue(
      createMockUseBoardReturn({
        unloadedRowIds: new Set([2]),
        loadVisibleRows,
      }) as ReturnType<typeof useBoard>,
    );

    render(<KanbanBoard />, { wrapper: createQueryWrapper() });

    expect(
      screen.getByRole("group", { name: "行「行2」を読み込み中" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "行2" })).toBeNull();
    expect(screen.queryByRole("button", { name: /さらに読み込む/ })).toBeNull();
    await waitFor(() => expect(loadVisibleRows).toHaveBeenCalledWith([1, 2]));
  });

  it("統計は未取得の行の件数も含めること", () => {
    vi.mocked(useBoard).mockReturnValue(
      createMockUseBoardReturn({
        unloadedCounts: { columns: 2, tasks: 5 },
      }) as ReturnType<typeof useBoard>,
    );

    render(<KanbanBoard />, { wrapper: createQueryWrapper() });

    const stats = screen.getByLabelText("ボード統計");
    expect(stats).toHaveTextContent("5 列");
    expect(stats).toHaveTextContent("6 タスク");
  });

  it("タスククリックで編集モーダルが開くこと", async () => {
    render(<KanbanBoard />, { wrapper: createQueryWrapper() });
    fireEvent.click(screen.getByText("テストタスク"));

    await waitFor(() => {
      expect(
        screen.getByRole("dialog", { name: "タスク編集モーダル" }),
      ).toBeInTheDocument();
    });
  });

  it("openTask で編集モーダルが開くこと", async () => {
    function OpenTaskButton() {
      const { openTask } = useAppNavigation();
      return (
        <button type="button" onClick={() => openTask(1)}>
          タスクを開く
        </button>
      );
    }

    render(
      <>
        <OpenTaskButton />
        <KanbanBoard />
      </>,
      { wrapper: createQueryWrapper() },
    );
    fireEvent.click(screen.getByRole("button", { name: "タスクを開く" }));

    await waitFor(() => {
      expect(
        screen.getByRole("dialog", { name: "タスク編集モーダル" }),
      ).toBeInTheDocument();
    });
  });

  it("行追加フォームで入力したタイトルが addRow に渡されること", async () => {
    const addRow = vi.fn().mockResolvedValue(undefined);
    vi.mocked(useBoard).mockReturnValue(
      createMockUseBoardReturn({ addRow }) as ReturnType<typeof useBoard>,
    );

    render(<KanbanBoard />, { wrapper: createQueryWrapper() });
    fireEvent.click(screen.getByRole("button", { name: /行を追加/ }));
    fireEvent.change(screen.getByLabelText("行のタイトル"), {
      target: { value: "新しい行" },
    });
    fireEvent.click(screen.getByRole("button", { name: "追加" }));

    await waitFor(() => {
      expect(addRow).toHaveBeenCalledWith("新しい行");
    });
  });

  it("ステータス追加フォームで入力した名前が addColumn に渡されること", async () => {
    const addColumn = vi.fn().mockResolvedValue(undefined);
    vi.mocked(useBoard).mockReturnValue(
      createMockUseBoardReturn({ addColumn }) as ReturnType<typeof useBoard>,
    );

    render(<KanbanBoard />, { wrapper: createQueryWrapper() });
    fireEvent.click(
      screen.getAllByRole("button", { name: /ステータスを追加/ })[0],
    );
    fireEvent.change(screen.getByLabelText("ステータス名"), {
      target: { value: "新ステータス" },
    });
    fireEvent.click(screen.getByRole("button", { name: "追加" }));

    await waitFor(() => {
      expect(addColumn).toHaveBeenCalledWith(1, "新ステータス");
    });
  });

  it("行削除の確認ダイアログで removeRow が呼ばれること", () => {
    const removeRow = vi.fn().mockResolvedValue(undefined);
    vi.mocked(useBoard).mockReturnValue(
      createMockUseBoardReturn({ removeRow }) as ReturnType<typeof useBoard>,
    );

    render(<KanbanBoard />, { wrapper: createQueryWrapper() });
    fireEvent.click(screen.getByLabelText("行「行1」を削除"));
    fireEvent.click(screen.getByText("削除する"));

    expect(removeRow).toHaveBeenCalledWith(1);
  });

  it("リストビューに切り替えできること", () => {
    render(<KanbanBoard />, { wrapper: createQueryWrapper() });
    fireEvent.click(screen.getByRole("button", { name: /リスト/ }));

    expect(screen.getByTestId("list-view")).toBeInTheDocument();
    expect(screen.getByText("2 rows in list")).toBeInTheDocument();
  });

  it("リスト表示の追加ボタンは検索中だけ出さないこと", async () => {
    const user = userEvent.setup();
    render(<KanbanBoard />, { wrapper: createQueryWrapper() });
    fireEvent.click(screen.getByRole("button", { name: /リスト/ }));
    const addButton = () =>
      screen.queryByRole("button", { name: "リストでタスクを追加" });
    expect(addButton()).toBeInTheDocument();

    const search =
      screen.getByPlaceholderText("タスク名・サブタスク・コメントで検索");
    await user.type(search, "テスト");
    await waitFor(() => {
      expect(screen.getByLabelText("ボード統計")).toHaveTextContent("件ヒット");
    });
    expect(screen.getByTestId("list-view")).toBeInTheDocument();
    expect(addButton()).not.toBeInTheDocument();

    await user.clear(search);
    await waitFor(() => expect(addButton()).toBeInTheDocument());
  });

  it("ガントチャートに切り替えできること", async () => {
    render(<KanbanBoard />, { wrapper: createQueryWrapper() });
    fireEvent.click(screen.getByRole("button", { name: /ガント/ }));

    expect(await screen.findByTestId("gantt-view")).toHaveTextContent(
      "2 rows in gantt",
    );
    expect(screen.getByRole("button", { name: /ガント/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("「タスクを追加」ではサーバーへ作成せず下書きのモーダルを開くこと", () => {
    const createTaskFromSnapshot = vi.fn();
    const removeTask = vi.fn().mockResolvedValue(undefined);
    vi.mocked(useBoard).mockReturnValue(
      createMockUseBoardReturn({
        createTaskFromSnapshot,
        removeTask,
      }) as ReturnType<typeof useBoard>,
    );

    render(<KanbanBoard />, { wrapper: createQueryWrapper() });
    fireEvent.click(screen.getAllByRole("button", { name: "タスクを追加" })[0]);

    expect(screen.getByRole("dialog")).toHaveTextContent("新しいタスク");
    expect(createTaskFromSnapshot).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText("モーダルを閉じる"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(createTaskFromSnapshot).not.toHaveBeenCalled();
    expect(removeTask).not.toHaveBeenCalled();
  });

  it("下書きモーダルの保存で追加先の行・カラムを指定して作成すること", async () => {
    const createTaskFromSnapshot = vi.fn().mockResolvedValue(sampleTask());
    vi.mocked(useBoard).mockReturnValue(
      createMockUseBoardReturn({ createTaskFromSnapshot }) as ReturnType<
        typeof useBoard
      >,
    );

    render(<KanbanBoard />, { wrapper: createQueryWrapper() });
    fireEvent.click(screen.getAllByRole("button", { name: "タスクを追加" })[0]);
    fireEvent.click(screen.getByText("モーダルで作成"));

    await waitFor(() => {
      expect(createTaskFromSnapshot).toHaveBeenCalledWith(
        sampleBoardRows[0].columns[0].id,
        sampleBoardRows[0].id,
        { content: "作成内容" },
      );
    });
  });

  it("既存タスクの編集では onCreate を渡さないこと", async () => {
    render(<KanbanBoard />, { wrapper: createQueryWrapper() });
    fireEvent.click(screen.getByText("テストタスク"));

    await waitFor(() => {
      expect(screen.getByRole("dialog")).toBeInTheDocument();
    });
    expect(screen.queryByText("モーダルで作成")).not.toBeInTheDocument();
  });
});
