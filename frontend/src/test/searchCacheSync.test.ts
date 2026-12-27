import { renderHook, act } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardSearchResult } from "../api/board";
import { queryKeys } from "../api/queryKeys";
import { createQueryClient } from "../api/queryClient";
import { deleteColumn, updateColumn } from "../api/columns";
import { deleteRow, updateRow } from "../api/rows";
import { useColumnActions } from "../hooks/useBoard/useColumnActions";
import { useRowActions } from "../hooks/useBoard/useRowActions";
import { createQueryWrapper, sampleBoardRows } from "./testUtils";

vi.mock("../api/columns");
vi.mock("../api/rows");

const searchKey = queryKeys.board.search("テスト");

/** 検索結果がキャッシュ済みの状態で 行とステータスの操作を描画する。 */
function renderActions() {
  const queryClient = createQueryClient();
  queryClient.setQueryData<BoardSearchResult>(searchKey, {
    rows: structuredClone(sampleBoardRows),
    truncated: false,
  });
  const { result } = renderHook(
    () => {
      const ctx = {
        rowsRef: { current: sampleBoardRows },
        boardIndexesRef: {
          current: {
            rowIndexById: new Map(),
            columnLocationByDroppableId: new Map(),
          },
        },
        setRows: vi.fn(),
      };
      return { ...useRowActions(ctx), ...useColumnActions(ctx) };
    },
    { wrapper: createQueryWrapper(queryClient) },
  );
  const searchRows = () =>
    queryClient.getQueryData<BoardSearchResult>(searchKey)?.rows;
  return { result, searchRows };
}

describe("行とステータスの操作の検索結果への反映", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("行を削除すると検索結果からも行が消えること", async () => {
    vi.mocked(deleteRow).mockResolvedValue(undefined);
    const { result, searchRows } = renderActions();

    await act(() => result.current.removeRow(1));

    expect(searchRows()?.map((r) => r.id)).toEqual([2]);
  });

  it("行名を変更すると検索結果の行名も変わること", async () => {
    vi.mocked(updateRow).mockResolvedValue({
      ...sampleBoardRows[0],
      title: "変更後",
    });
    const { result, searchRows } = renderActions();

    await act(() => result.current.renameRow(1, "変更後"));

    expect(searchRows()?.map((r) => r.title)).toEqual(["変更後", "行2"]);
  });

  it("ステータスを削除すると検索結果からもタスクごと消えること", async () => {
    vi.mocked(deleteColumn).mockResolvedValue(undefined);
    const { result, searchRows } = renderActions();

    await act(() => result.current.removeColumn(10));

    expect(searchRows()?.[0].columns.map((c) => c.id)).toEqual([11]);
  });

  it("ステータス名を変更すると検索結果の名前も変わること", async () => {
    vi.mocked(updateColumn).mockResolvedValue({
      ...sampleBoardRows[0].columns[0],
      title: "変更後",
    });
    const { result, searchRows } = renderActions();

    await act(() => result.current.renameColumn(10, "変更後"));

    expect(searchRows()?.[0].columns[0].title).toBe("変更後");
  });
});
