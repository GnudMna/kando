// useRowActions (useBoard の行操作) のユニットテスト
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useBoard } from "../hooks/useBoard";
import { fetchBoard, fetchRowSummaries } from "../api/board";
import { moveRow, updateRow } from "../api/rows";
import { createQueryWrapper, sampleBoardRows } from "./testUtils";

vi.mock("../api/board");
vi.mock("../api/rows");

/** ボードを読み込み終えた `useBoard` を返す。 */
async function renderLoadedBoard() {
  const view = renderHook(() => useBoard(), { wrapper: createQueryWrapper() });
  await waitFor(() => expect(view.result.current.rows).toHaveLength(2));
  return view.result;
}

describe("useBoard の行操作", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(fetchBoard).mockResolvedValue(structuredClone(sampleBoardRows));
    vi.mocked(fetchRowSummaries).mockResolvedValue(
      sampleBoardRows.map(({ columns, ...row }) => ({
        ...row,
        column_count: columns.length,
        task_count: columns.reduce((sum, c) => sum + c.tasks.length, 0),
      })),
    );
  });

  it("renameRow は行名だけを置き換える", async () => {
    vi.mocked(updateRow).mockResolvedValue({
      id: 1,
      title: "新しい名前",
      position: 1000,
    } as Awaited<ReturnType<typeof updateRow>>);
    const result = await renderLoadedBoard();

    await act(() => result.current.renameRow(1, "新しい名前"));

    await waitFor(() =>
      expect(result.current.rows[0].title).toBe("新しい名前"),
    );
    expect(result.current.rows[0].columns).toHaveLength(2);
  });

  it("moveRow はサーバーが振り直した position で並べる", async () => {
    vi.mocked(moveRow).mockResolvedValue({
      id: 2,
      position: 500,
      rebalanced: [{ id: 1, position: 1500 }],
    });
    const result = await renderLoadedBoard();

    await act(() => result.current.moveRow(2, "up"));

    expect(moveRow).toHaveBeenCalledWith(2, 500, null);
    await waitFor(() =>
      expect(result.current.rows.map((r) => [r.id, r.position])).toEqual([
        [2, 500],
        [1, 1500],
      ]),
    );
  });

  it("moveRow に失敗したら元の順序に戻してエラーを示す", async () => {
    vi.mocked(moveRow).mockRejectedValue(new Error("network"));
    const result = await renderLoadedBoard();

    await act(() => result.current.moveRow(2, "up"));

    await waitFor(() =>
      expect(result.current.operationError).toContain("行の移動に失敗しました"),
    );
    expect(result.current.rows.map((r) => [r.id, r.position])).toEqual([
      [1, 1000],
      [2, 2000],
    ]);
  });

  it("端の行をさらに外へ動かしても API を呼ばない", async () => {
    const result = await renderLoadedBoard();

    await act(() => result.current.moveRow(1, "up"));
    await act(() => result.current.moveRow(2, "down"));

    expect(moveRow).not.toHaveBeenCalled();
  });
});
