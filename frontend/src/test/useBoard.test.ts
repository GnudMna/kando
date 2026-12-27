// useBoard カスタムフックのユニットテスト
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { useBoard } from "../hooks/useBoard";
import { fetchBoard, fetchRowSummaries } from "../api/board";
import { createRowWithDefaultColumns, deleteRow, updateRow } from "../api/rows";
import {
  createColumn,
  deleteColumn,
  moveColumn,
  updateColumn,
} from "../api/columns";
import {
  copyTask,
  createTask,
  deleteTask,
  moveTask,
  type TaskSnapshotPayload,
} from "../api/tasks";
import { onlineManager, QueryClient } from "@tanstack/react-query";
import { queryKeys } from "../api/queryKeys";
import { createQueryWrapper, sampleBoardRows } from "./testUtils";
import { createQueryClient } from "../api/queryClient";
import type { Row, Task } from "../types";
import type { RowSummary } from "@kando/types";

vi.mock("../api/board");
vi.mock("../api/rows");
vi.mock("../api/columns");
vi.mock("../api/tasks");

/**
 * `useBoard` フックを Testing Library でレンダリングする。
 * @returns `renderHook` の戻り値
 */
const renderBoardHook = () =>
  renderHook(() => useBoard(), { wrapper: createQueryWrapper() });

/** React Query キャッシュ更新後の再レンダーを待つ。 */
async function waitForBoard(
  _result: { current: ReturnType<typeof useBoard> },
  assertion: () => void,
): Promise<void> {
  await waitFor(assertion);
}

const taskA: Task = {
  id: 1,
  column_id: 10,
  content: "タスクA",
  start_date: null,
  due_date: null,
  position: 1000,
  completed: false,
  revision: 1,
  subtasks: [],
  checklists: [],
  comments: [],
};

/**
 * 行から目次を作る。
 * @param row - 行
 * @returns 行の目次
 */
const summaryOf = (row: Row): RowSummary => ({
  id: row.id,
  title: row.title,
  position: row.position,
  user_id: 1,
  owner_username: "alice",
  member_count: 0,
  permission: "edit",
  column_count: row.columns.length,
  task_count: row.columns.reduce((sum, c) => sum + c.tasks.length, 0),
});

describe("useBoard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchBoard).mockResolvedValue(structuredClone(sampleBoardRows));
    vi.mocked(fetchRowSummaries).mockResolvedValue(
      sampleBoardRows.map(summaryOf),
    );
  });

  it("マウント時に全行の目次と先頭ページの中身を読み込むこと", async () => {
    const { result } = await renderBoardHook();
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.rows).toHaveLength(2);
    expect(fetchRowSummaries).toHaveBeenCalledTimes(1);
    expect(fetchBoard).toHaveBeenCalledTimes(1);
    expect(fetchBoard).toHaveBeenCalledWith({
      limit: 20,
      offset: 0,
      detail: "summary",
    });
    expect(result.current.unloadedRowIds.size).toBe(0);
  });

  it("先頭ページに無い行は未取得の枠として目次の順に並べ、件数は目次から数えること", async () => {
    vi.mocked(fetchRowSummaries).mockResolvedValue([
      summaryOf(sampleBoardRows[0]),
      summaryOf(sampleBoardRows[1]),
      {
        id: 3,
        title: "行3",
        position: 3000,
        user_id: 1,
        owner_username: "alice",
        member_count: 0,
        permission: "edit",
        column_count: 2,
        task_count: 5,
      },
    ]);

    const { result } = await renderBoardHook();
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.rows.map((r) => r.id)).toEqual([1, 2, 3]);
    expect(result.current.rows[2]).toEqual({
      id: 3,
      title: "行3",
      position: 3000,
      user_id: 1,
      owner_username: "alice",
      member_count: 0,
      permission: "edit",
      columns: [],
    });
    expect([...result.current.unloadedRowIds]).toEqual([3]);
    expect(result.current.unloadedCounts).toEqual({ columns: 2, tasks: 5 });
  });

  it("loadVisibleRows が表示範囲の未取得の行だけを row_ids で取得すること", async () => {
    vi.mocked(fetchRowSummaries).mockResolvedValue([
      summaryOf(sampleBoardRows[0]),
      {
        id: 3,
        title: "行3",
        position: 3000,
        user_id: 1,
        owner_username: "alice",
        member_count: 0,
        permission: "edit",
        column_count: 0,
        task_count: 0,
      },
      {
        id: 4,
        title: "行4",
        position: 4000,
        user_id: 1,
        owner_username: "alice",
        member_count: 0,
        permission: "edit",
        column_count: 0,
        task_count: 0,
      },
    ]);
    vi.mocked(fetchBoard).mockResolvedValueOnce([sampleBoardRows[0]]);
    const row3: Row = {
      id: 3,
      title: "行3",
      position: 3000,
      user_id: 1,
      owner_username: "alice",
      member_count: 0,
      permission: "edit",
      columns: [],
    };

    const { result } = await renderBoardHook();
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    vi.mocked(fetchBoard).mockResolvedValueOnce([row3]);

    act(() => result.current.loadVisibleRows([1, 3, 4]));

    // 行 4 は要求したのに返らないため、削除済みとして取り除く
    await waitFor(() =>
      expect(result.current.rows.map((r) => r.id)).toEqual([1, 3]),
    );
    expect(fetchBoard).toHaveBeenLastCalledWith({
      row_ids: [3, 4],
      detail: "summary",
    });
    expect(result.current.unloadedRowIds.size).toBe(0);
  });

  it("このタブの更新が進行中の間は行の取得を待ち、完了後に取得すること", async () => {
    vi.mocked(fetchRowSummaries).mockResolvedValue([
      summaryOf(sampleBoardRows[0]),
      {
        id: 3,
        title: "行3",
        position: 3000,
        user_id: 1,
        owner_username: "alice",
        member_count: 0,
        permission: "edit",
        column_count: 0,
        task_count: 0,
      },
    ]);
    vi.mocked(fetchBoard).mockResolvedValueOnce([sampleBoardRows[0]]);
    let finishRename!: (row: Row) => void;
    vi.mocked(updateRow).mockImplementation(
      () =>
        new Promise<Row>((resolve) => {
          finishRename = resolve;
        }),
    );

    const { result } = await renderBoardHook();
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    vi.mocked(fetchBoard).mockClear();
    vi.mocked(fetchBoard).mockResolvedValue([
      {
        id: 3,
        title: "行3",
        position: 3000,
        user_id: 1,
        owner_username: "alice",
        member_count: 0,
        permission: "edit",
        columns: [],
      },
    ]);

    let renaming!: Promise<boolean>;
    act(() => {
      renaming = result.current.renameRow(1, "改名");
    });
    await waitFor(() => expect(updateRow).toHaveBeenCalled());
    act(() => result.current.loadVisibleRows([3]));
    expect(fetchBoard).not.toHaveBeenCalled();

    await act(async () => {
      finishRename({ ...sampleBoardRows[0], title: "改名" });
      await renaming;
    });

    await waitFor(() =>
      expect(fetchBoard).toHaveBeenCalledWith({
        row_ids: [3],
        detail: "summary",
      }),
    );
    await waitFor(() => expect(result.current.unloadedRowIds.size).toBe(0));
  });

  it("行の追加位置は未取得の行も含めた最後の行の後ろにすること", async () => {
    vi.mocked(fetchRowSummaries).mockResolvedValue([
      summaryOf(sampleBoardRows[0]),
      {
        id: 9,
        title: "行9",
        position: 9000,
        user_id: 1,
        owner_username: "alice",
        member_count: 0,
        permission: "edit",
        column_count: 0,
        task_count: 0,
      },
    ]);
    vi.mocked(fetchBoard).mockResolvedValueOnce([sampleBoardRows[0]]);
    const newRow: Row = {
      id: 100,
      title: "新規",
      position: 10000,
      user_id: 1,
      owner_username: "alice",
      member_count: 0,
      permission: "edit",
      columns: [],
    };
    vi.mocked(createRowWithDefaultColumns).mockResolvedValue(newRow);

    const { result } = await renderBoardHook();
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      await result.current.addRow("新規");
    });

    expect(createRowWithDefaultColumns).toHaveBeenCalledWith("新規", 10000);
    await waitFor(() => expect(result.current.lastAddedRowId).toBe(100));
    expect(result.current.rows.map((r) => r.id)).toEqual([1, 9, 100]);
  });

  it("初回の取得に失敗した場合 loadFailed になり、reload で取り直せること", async () => {
    vi.mocked(fetchBoard).mockRejectedValueOnce(new Error("network"));
    const { result } = await renderBoardHook();
    await waitFor(() => expect(result.current.loadFailed).toBe(true));

    act(() => result.current.reload());

    await waitFor(() => expect(result.current.rows.length).toBeGreaterThan(0));
    expect(result.current.loadFailed).toBe(false);
  });

  it("オフラインで初回の取得が止まっている間は読み込み中で、復帰すると取得すること", async () => {
    onlineManager.setOnline(false);
    try {
      const { result } = await renderBoardHook();

      expect(result.current.isLoading).toBe(true);
      expect(result.current.loadFailed).toBe(false);

      act(() => onlineManager.setOnline(true));
      await waitFor(() =>
        expect(result.current.rows.length).toBeGreaterThan(0),
      );
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it("取得済みのあとの再取得が失敗しても、表示中の行を残し loadFailed にならないこと", async () => {
    const queryClient = createQueryClient();
    const { result } = renderHook(() => useBoard(), {
      wrapper: createQueryWrapper(queryClient),
    });
    await waitFor(() => expect(result.current.rows.length).toBeGreaterThan(0));
    const rows = result.current.rows;
    vi.mocked(fetchBoard).mockRejectedValue(new Error("network"));

    await act(async () => {
      await queryClient.refetchQueries({ queryKey: queryKeys.board.list() });
    });

    expect(queryClient.getQueryState(queryKeys.board.list())?.status).toBe(
      "error",
    );
    expect(result.current.loadFailed).toBe(false);
    expect(result.current.rows).toEqual(rows);
  });

  it("addRow が行と 3 つのデフォルトカラムを追加すること", async () => {
    const newRow: Row = {
      id: 99,
      title: "新しい行",
      position: 3000,
      user_id: 1,
      owner_username: "alice",
      member_count: 0,
      permission: "edit",
      columns: [
        { id: 31, row_id: 99, title: "未着手", position: 1000, tasks: [] },
        { id: 32, row_id: 99, title: "進行中", position: 2000, tasks: [] },
        { id: 33, row_id: 99, title: "完了", position: 3000, tasks: [] },
      ],
    };
    vi.mocked(createRowWithDefaultColumns).mockResolvedValue(newRow);

    const { result } = await renderBoardHook();
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      await result.current.addRow("新しい行");
    });

    await waitFor(() => {
      expect(result.current.rows.find((r) => r.id === 99)).toBeDefined();
    });
    const addedRow = result.current.rows.find((r) => r.id === 99);
    expect(addedRow).toBeDefined();
    expect(addedRow?.columns).toHaveLength(3);
    expect(addedRow?.columns[0].title).toBe("未着手");
    expect(createRowWithDefaultColumns).toHaveBeenCalledWith("新しい行", 3000);
    expect(createColumn).not.toHaveBeenCalled();
  });

  it("addRow が失敗した場合 operationError がセットされること", async () => {
    vi.mocked(createRowWithDefaultColumns).mockRejectedValue(new Error("fail"));
    const { result } = await renderBoardHook();
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      await result.current.addRow("エラー行");
    });
    expect(result.current.operationError).toBe("行の追加に失敗しました");
  });

  it("renameRow が rows 内のタイトルを更新すること", async () => {
    vi.mocked(updateRow).mockResolvedValue({
      id: 1,
      title: "行1-改",
      position: 1000,
      user_id: 1,
      owner_username: "alice",
      member_count: 0,
      permission: "edit",
      columns: [],
    });
    const { result } = await renderBoardHook();
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      await result.current.renameRow(1, "行1-改");
    });
    await waitForBoard(result, () =>
      expect(result.current.rows[0].title).toBe("行1-改"),
    );
  });

  it("removeRow が rows から行を削除すること", async () => {
    vi.mocked(deleteRow).mockResolvedValue();
    const { result } = await renderBoardHook();
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      await result.current.removeRow(1);
    });
    await waitForBoard(result, () => {
      expect(result.current.rows.find((r) => r.id === 1)).toBeUndefined();
      expect(result.current.rows).toHaveLength(1);
    });
  });

  it("addColumn が指定行にカラムを追加すること", async () => {
    const newCol = {
      id: 99,
      row_id: 1,
      title: "新カラム",
      position: 3000,
      tasks: [],
    };
    vi.mocked(createColumn).mockResolvedValue(newCol);
    const { result } = await renderBoardHook();
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      await result.current.addColumn(1, "新カラム");
    });
    await waitForBoard(result, () => {
      const row = result.current.rows.find((r) => r.id === 1);
      expect(row?.columns).toHaveLength(3);
      expect(row?.columns[2].title).toBe("新カラム");
    });
  });

  it("renameColumn がカラムタイトルを更新すること", async () => {
    vi.mocked(updateColumn).mockResolvedValue({
      id: 10,
      row_id: 1,
      title: "カラム1-改",
      position: 1000,
      tasks: [],
    });
    const { result } = await renderBoardHook();
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      await result.current.renameColumn(10, "カラム1-改");
    });
    await waitForBoard(result, () => {
      const col = result.current.rows[0].columns.find((c) => c.id === 10);
      expect(col?.title).toBe("カラム1-改");
    });
  });

  it("removeColumn がカラムを削除すること", async () => {
    vi.mocked(deleteColumn).mockResolvedValue();
    const { result } = await renderBoardHook();
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      await result.current.removeColumn(10);
    });
    await waitForBoard(result, () => {
      const row = result.current.rows.find((r) => r.id === 1);
      expect(row?.columns.find((c) => c.id === 10)).toBeUndefined();
      expect(row?.columns).toHaveLength(1);
    });
  });

  it("removeTask がタスクを削除すること", async () => {
    vi.mocked(deleteTask).mockResolvedValue();
    const { result } = await renderBoardHook();
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      await result.current.removeTask(10, 1);
    });
    await waitForBoard(result, () => {
      const col = result.current.rows[0].columns.find((c) => c.id === 10);
      expect(col?.tasks).toHaveLength(0);
    });
  });

  it("updateTask が tasks 内の該当タスクを置き換えること", async () => {
    const { result } = await renderBoardHook();
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    const updated = { ...taskA, content: "更新後のタスク" };
    act(() => result.current.updateTask(updated));
    await waitForBoard(result, () => {
      const col = result.current.rows[0].columns.find((c) => c.id === 10);
      expect(col?.tasks[0].content).toBe("更新後のタスク");
    });
  });

  describe("メモの関連タスクのキャッシュ無効化", () => {
    /**
     * `invalidateQueries` を監視できる QueryClient でフックをレンダリングする。
     * @returns `renderHook` の戻り値と監視対象の spy
     */
    const renderWithSpy = async () => {
      const client: QueryClient = createQueryClient();
      const spy = vi.spyOn(client, "invalidateQueries");
      const hook = renderHook(() => useBoard(), {
        wrapper: createQueryWrapper(client),
      });
      await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
      return { ...hook, spy };
    };
    const memosFilter = { queryKey: queryKeys.memos.all };

    it("タスク削除で memos.all が無効化されること", async () => {
      vi.mocked(deleteTask).mockResolvedValue();
      const { result, spy } = await renderWithSpy();
      await act(async () => {
        await result.current.removeTask(10, 1);
      });
      expect(spy).toHaveBeenCalledWith(memosFilter);
    });

    it("行削除で memos.all が無効化されること", async () => {
      vi.mocked(deleteRow).mockResolvedValue();
      const { result, spy } = await renderWithSpy();
      await act(async () => {
        await result.current.removeRow(1);
      });
      expect(spy).toHaveBeenCalledWith(memosFilter);
    });

    it("カラム削除で memos.all が無効化されること", async () => {
      vi.mocked(deleteColumn).mockResolvedValue();
      const { result, spy } = await renderWithSpy();
      await act(async () => {
        await result.current.removeColumn(10);
      });
      expect(spy).toHaveBeenCalledWith(memosFilter);
    });

    it("updateTask は本文が変わったときだけ memos.all を無効化すること", async () => {
      const { result, spy } = await renderWithSpy();
      const current = result.current.rows[0].columns.find((c) => c.id === 10)!
        .tasks[0];

      act(() => result.current.updateTask({ ...current }));
      expect(spy).not.toHaveBeenCalledWith(memosFilter);

      act(() =>
        result.current.updateTask({ ...current, content: "更新後のタスク" }),
      );
      expect(spy).toHaveBeenCalledWith(memosFilter);
    });
  });

  it("patchTask が連続して適用されても先行する更新を保持すること", async () => {
    const { result } = await renderBoardHook();
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    act(() => {
      result.current.patchTask(taskA.id, (prev) => ({
        ...prev,
        content: "更新1",
      }));
      result.current.patchTask(taskA.id, (prev) => ({
        ...prev,
        completed: true,
      }));
    });
    await waitForBoard(result, () => {
      const col = result.current.rows[0].columns.find((c) => c.id === 10);
      expect(col?.tasks[0]).toMatchObject({
        content: "更新1",
        completed: true,
      });
    });
  });

  it("moveTask が同一カラム内でタスクを並び替えること", async () => {
    const taskB: Task = {
      id: 2,
      column_id: 10,
      content: "タスクB",
      start_date: null,
      due_date: null,
      position: 2000,
      completed: false,
      revision: 1,
      subtasks: [],
      checklists: [],
      comments: [],
    };
    vi.mocked(fetchBoard).mockResolvedValue([
      {
        id: 1,
        title: "行1",
        position: 1000,
        user_id: 1,
        owner_username: "alice",
        member_count: 0,
        permission: "edit",
        columns: [
          {
            id: 10,
            row_id: 1,
            title: "カラム1",
            position: 1000,
            tasks: [taskA, taskB],
          },
        ],
      },
    ]);
    vi.mocked(moveTask).mockResolvedValue({ ...taskA, position: 3000 });
    const { result } = await renderBoardHook();
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      await result.current.moveTask("10", "10", 0, 1, 1);
    });

    await waitForBoard(result, () => {
      const tasks = result.current.rows[0].columns[0].tasks;
      expect(tasks[0].id).toBe(2);
      expect(tasks[1].id).toBe(1);
      expect(tasks[1].position).toBe(3000);
    });
    expect(moveTask).toHaveBeenCalledWith(1, 10, 3000);
  });

  it("moveTask が異なるカラム間でタスクを移動すること", async () => {
    vi.mocked(moveTask).mockResolvedValue({
      ...taskA,
      column_id: 11,
      position: 1000,
    });
    const { result } = await renderBoardHook();
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      await result.current.moveTask("10", "11", 0, 0, 1);
    });

    await waitForBoard(result, () => {
      const srcCol = result.current.rows[0].columns.find((c) => c.id === 10);
      const dstCol = result.current.rows[0].columns.find((c) => c.id === 11);
      expect(srcCol?.tasks).toHaveLength(0);
      expect(dstCol?.tasks).toHaveLength(1);
      expect(dstCol?.tasks[0].id).toBe(1);
      expect(dstCol?.tasks[0].column_id).toBe(11);
      expect(dstCol?.tasks[0].position).toBe(1000);
    });
    expect(moveTask).toHaveBeenCalledWith(1, 11, 1000);
  });

  it("moveTask がサーバーの振り直し結果をキャッシュに反映すること", async () => {
    const taskB: Task = { ...taskA, id: 2, content: "タスクB", position: 2000 };
    vi.mocked(fetchBoard).mockResolvedValue([
      {
        id: 1,
        title: "行1",
        position: 1000,
        user_id: 1,
        owner_username: "alice",
        member_count: 0,
        permission: "edit",
        columns: [
          {
            id: 10,
            row_id: 1,
            title: "カラム1",
            position: 1000,
            tasks: [taskA, taskB],
          },
        ],
      },
    ]);
    vi.mocked(moveTask).mockResolvedValue({
      ...taskA,
      position: 2000,
      rebalanced: [{ id: 2, position: 1000 }],
    });
    const { result } = await renderBoardHook();
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      await result.current.moveTask("10", "10", 0, 1, 1);
    });

    await waitForBoard(result, () => {
      const tasks = result.current.rows[0].columns[0].tasks;
      expect(tasks.map((t) => [t.id, t.position])).toEqual([
        [2, 1000],
        [1, 2000],
      ]);
    });
  });

  describe("createTaskFromSnapshot", () => {
    const snapshotPayload: TaskSnapshotPayload = {
      content: "新規",
      due_date: "2026-01-02",
      completed: false,
      checklists: [],
      subtasks: [],
      comments: [],
      revision: 0,
    };
    const created: Task = {
      id: 99,
      column_id: 10,
      content: "新規",
      start_date: null,
      due_date: "2026-01-02",
      position: 2000,
      completed: false,
      revision: 1,
      subtasks: [],
      checklists: [],
      comments: [],
    };

    it("子要素を含めて 1 リクエストで作成し、結果をカラムへ追加すること", async () => {
      const saved: Task = { ...created, revision: 2 };
      vi.mocked(createTask).mockResolvedValue(saved);
      const { result } = await renderBoardHook();
      await waitFor(() => expect(result.current.isLoading).toBe(false));

      let returned: Task | null = null;
      await act(async () => {
        returned = await result.current.createTaskFromSnapshot(
          10,
          1,
          snapshotPayload,
        );
      });

      expect(returned).toEqual(saved);
      expect(createTask).toHaveBeenCalledWith(10, "新規", 2000, "2026-01-02", {
        completed: false,
        checklists: [],
        subtasks: [],
        comments: [],
      });
      await waitForBoard(result, () => {
        const col = result.current.rows[0].columns.find((c) => c.id === 10);
        expect(col?.tasks).toHaveLength(2);
        expect(col?.tasks[1]).toEqual(saved);
      });
    });

    it("サーバーの振り直し結果をキャッシュに反映し rebalanced を保持しないこと", async () => {
      vi.mocked(createTask).mockResolvedValue({
        ...created,
        rebalanced: [{ id: 1, position: 500 }],
      });
      const { result } = await renderBoardHook();
      await waitFor(() => expect(result.current.isLoading).toBe(false));

      await act(async () => {
        await result.current.createTaskFromSnapshot(10, 1, snapshotPayload);
      });

      await waitForBoard(result, () => {
        const tasks = result.current.rows[0].columns[0].tasks;
        expect(tasks.map((t) => [t.id, t.position])).toEqual([
          [1, 500],
          [99, 2000],
        ]);
        expect(tasks[1]).not.toHaveProperty("rebalanced");
      });
    });

    it("作成に失敗した場合は再スローしボードを変更しないこと", async () => {
      vi.mocked(createTask).mockRejectedValue(new Error("fail"));
      const { result } = await renderBoardHook();
      await waitFor(() => expect(result.current.isLoading).toBe(false));

      await act(async () => {
        await expect(
          result.current.createTaskFromSnapshot(10, 1, snapshotPayload),
        ).rejects.toThrow("fail");
      });

      expect(deleteTask).not.toHaveBeenCalled();
      expect(result.current.rows[0].columns[0].tasks).toHaveLength(1);
    });
  });

  it("copyTask がタスクを複製すること", async () => {
    const copied: Task = {
      ...taskA,
      id: 2,
      content: "タスクA のコピー",
    };
    vi.mocked(copyTask).mockResolvedValue(copied);

    const { result } = await renderBoardHook();
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    let resultTask: Task | null = null;
    await act(async () => {
      resultTask = await result.current.copyTask(10, 1);
    });

    expect(resultTask).toEqual(copied);
    await waitForBoard(result, () => {
      const col = result.current.rows[0].columns.find((c) => c.id === 10);
      expect(col?.tasks).toHaveLength(2);
    });
  });

  it("copyTask が失敗した場合 operationError がセットされること", async () => {
    vi.mocked(copyTask).mockRejectedValue(new Error("fail"));
    const { result } = await renderBoardHook();
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      await result.current.copyTask(10, 1);
    });

    expect(result.current.operationError).toBe("タスクのコピーに失敗しました");
  });

  it("moveColumn がカラムの順序を変更すること", async () => {
    vi.mocked(moveColumn).mockResolvedValue({
      id: 11,
      row_id: 1,
      title: "カラム2",
      position: 500,
      tasks: [],
    });

    const { result } = await renderBoardHook();
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      await result.current.moveColumn(1, 1, 0, 11);
    });

    await waitForBoard(result, () => {
      const row = result.current.rows.find((r) => r.id === 1);
      expect(row?.columns[0].id).toBe(11);
      expect(row?.columns[1].id).toBe(10);
    });
    expect(moveColumn).toHaveBeenCalledWith(11, 500);
  });

  it("moveColumn がサーバーの振り直し結果をキャッシュに反映すること", async () => {
    vi.mocked(moveColumn).mockResolvedValue({
      id: 11,
      row_id: 1,
      title: "カラム2",
      position: 1000,
      tasks: [],
      rebalanced: [{ id: 10, position: 2000 }],
    });
    const { result } = await renderBoardHook();
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      await result.current.moveColumn(1, 1, 0, 11);
    });

    await waitForBoard(result, () => {
      const cols = result.current.rows[0].columns;
      expect(cols.map((c) => [c.id, c.position])).toEqual([
        [11, 1000],
        [10, 2000],
      ]);
    });
  });

  it("moveColumn が API 失敗時に状態をロールバックすること", async () => {
    vi.mocked(moveColumn).mockRejectedValue(new Error("fail"));
    const { result } = await renderBoardHook();
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    const before = structuredClone(result.current.rows);
    await act(async () => {
      await result.current.moveColumn(1, 1, 0, 11);
    });

    expect(result.current.rows).toEqual(before);
    expect(result.current.operationError).toBe("カラムの移動に失敗しました");
  });

  it("moveColumn の失敗時に、通信中に追加したカラムを残すこと", async () => {
    let failMove!: (err: Error) => void;
    vi.mocked(moveColumn).mockReturnValue(
      new Promise((_resolve, reject) => {
        failMove = reject;
      }),
    );
    vi.mocked(createColumn).mockResolvedValue({
      id: 99,
      row_id: 1,
      title: "追加",
      position: 3000,
      tasks: [],
    });
    const { result } = await renderBoardHook();
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    let moving!: Promise<void>;
    act(() => {
      moving = result.current.moveColumn(1, 1, 0, 11);
    });
    await act(async () => {
      await result.current.addColumn(1, "追加");
    });
    await act(async () => {
      failMove(new Error("fail"));
      await moving;
    });

    await waitForBoard(result, () => {
      expect(result.current.rows[0].columns.map((c) => c.id)).toEqual([
        10, 11, 99,
      ]);
    });
  });

  it("moveColumn の失敗後に、行をサーバーの順序へ取り直すこと", async () => {
    vi.mocked(moveColumn).mockRejectedValue(new Error("fail"));
    const { result } = await renderBoardHook();
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    act(() => result.current.loadVisibleRows([1]));
    const server = structuredClone(sampleBoardRows[0]);
    server.columns.reverse();
    vi.mocked(fetchBoard).mockResolvedValue([server]);

    await act(async () => {
      await result.current.moveColumn(1, 1, 0, 11);
    });

    await waitForBoard(result, () => {
      expect(result.current.rows[0].columns.map((c) => c.id)).toEqual([11, 10]);
    });
    expect(fetchBoard).toHaveBeenLastCalledWith({
      row_ids: [1],
      detail: "summary",
    });
  });

  it("moveTask が API 失敗時に状態をロールバックすること", async () => {
    vi.mocked(moveTask).mockRejectedValue(new Error("fail"));
    const { result } = await renderBoardHook();
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    const before = structuredClone(result.current.rows);
    await act(async () => {
      await result.current.moveTask("10", "11", 0, 0, 1);
    });

    expect(result.current.rows).toEqual(before);
    expect(result.current.operationError).toBe("タスクの移動に失敗しました");
  });

  it("removeTask が失敗した場合 operationError がセットされること", async () => {
    vi.mocked(deleteTask).mockRejectedValue(new Error("fail"));
    const { result } = await renderBoardHook();
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      await result.current.removeTask(10, 1);
    });

    expect(result.current.operationError).toBe("タスクの削除に失敗しました");
    expect(result.current.rows[0].columns[0].tasks).toHaveLength(1);
  });

  it("renameColumn が失敗した場合 operationError がセットされること", async () => {
    vi.mocked(updateColumn).mockRejectedValue(new Error("fail"));
    const { result } = await renderBoardHook();
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      await result.current.renameColumn(10, "失敗");
    });

    expect(result.current.operationError).toBe("カラム名の変更に失敗しました");
  });

  it("addColumn が失敗した場合 operationError がセットされること", async () => {
    vi.mocked(createColumn).mockRejectedValue(new Error("fail"));
    const { result } = await renderBoardHook();
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      await result.current.addColumn(1, "失敗カラム");
    });

    expect(result.current.operationError).toBe("カラムの追加に失敗しました");
  });

  it("removeColumn が失敗した場合 operationError がセットされること", async () => {
    vi.mocked(deleteColumn).mockRejectedValue(new Error("fail"));
    const { result } = await renderBoardHook();
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      await result.current.removeColumn(10);
    });

    expect(result.current.operationError).toBe("カラムの削除に失敗しました");
  });
});
