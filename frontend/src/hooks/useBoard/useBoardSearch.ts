import { useQuery } from "@tanstack/react-query";
import { fetchBoardSearch } from "../../api/board";
import { queryKeys } from "../../api/queryKeys";

/**
 * サーバー側横断検索の結果を React Query で管理する。
 * @param searchQuery - ユーザー入力の検索文字列。トリム済みを渡す想定
 * @returns 検索結果行・件数上限による打ち切りの有無・読み込みと失敗の状態・再検索の関数
 */
export function useBoardSearch(searchQuery: string) {
  const normalized = searchQuery.trim();
  const enabled = normalized.length > 0;

  const { data, isLoading, isFetching, isError, refetch } = useQuery({
    queryKey: queryKeys.board.search(normalized),
    queryFn: () => fetchBoardSearch(normalized),
    enabled,
    staleTime: 30_000,
  });

  return {
    searchRows: data?.rows ?? [],
    isSearchTruncated: data?.truncated ?? false,
    isSearchLoading: enabled && (isLoading || isFetching),
    isSearchError: enabled && isError,
    retrySearch: () => void refetch(),
  };
}
