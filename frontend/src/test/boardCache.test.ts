import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import type { BoardSearchResult } from "../api/board";
import { queryKeys } from "../api/queryKeys";
import { updateSearchRows } from "../hooks/useBoard/boardCache";
import type { Row } from "../types";

const row = (id: number): Row => ({
  id,
  title: `行${id}`,
  position: id * 1000,
  user_id: 1,
  owner_username: "alice",
  member_count: 0,
  permission: "edit",
  columns: [],
});

describe("updateSearchRows", () => {
  it("検索結果キャッシュの rows だけを更新し、truncated を保つ", () => {
    const queryClient = new QueryClient();
    const key = queryKeys.board.search("a");
    queryClient.setQueryData<BoardSearchResult>(key, {
      rows: [row(1), row(2)],
      truncated: true,
    });

    updateSearchRows(queryClient, (rows) => rows.filter((r) => r.id !== 1));

    expect(queryClient.getQueryData<BoardSearchResult>(key)).toEqual({
      rows: [row(2)],
      truncated: true,
    });
  });

  it("検索結果キャッシュがなければ何もしない", () => {
    const queryClient = new QueryClient();

    updateSearchRows(queryClient, () => {
      throw new Error("呼ばれないはず");
    });

    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  });
});
