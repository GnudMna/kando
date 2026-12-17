import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createMemo,
  deleteMemo,
  fetchMemo,
  fetchMemos,
  linkMemoTask,
  setMemoShared,
  unlinkMemoTask,
  updateMemo,
} from "../api/memos";
import { queryKeys } from "../api/queryKeys";
import type { Memo, MemoPermission, MemoSummary } from "@kando/types";

/**
 * メモ一覧(本文なし)の取得・更新を React Query で管理する。
 * @returns メモ一覧クエリ結果(`data`, `isLoading`, `error` 等)
 */
export function useMemosQuery() {
  return useQuery({
    queryKey: queryKeys.memos.list(),
    queryFn: fetchMemos,
    staleTime: 60_000,
  });
}

/**
 * メモ1件(本文付き)を取得する。
 * @param id - メモ ID。`null` の場合は取得しない
 * @returns メモ詳細クエリ結果
 */
export function useMemoDetailQuery(id: number | null) {
  return useQuery({
    queryKey: queryKeys.memos.detail(id ?? -1),
    queryFn: () => fetchMemo(id as number),
    enabled: id !== null,
    staleTime: 60_000,
  });
}

/**
 * 本文付きメモから一覧用の概要を作る。
 * @param memo - 本文付きメモ
 * @returns 本文を除いたメモ概要
 */
function toSummary(memo: Memo): MemoSummary {
  const { content: _content, ...summary } = memo;
  return summary;
}

/**
 * メモの作成・更新・削除・共有設定のミューテーション。
 * @returns `create` / `update` / `remove` / `setShared` ミューテーションとキャッシュ操作関数
 */
export function useMemoMutations() {
  const queryClient = useQueryClient();

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: queryKeys.memos.list() });

  const setMemosCache = (updater: (memos: MemoSummary[]) => MemoSummary[]) => {
    queryClient.setQueryData<MemoSummary[]>(queryKeys.memos.list(), (old) =>
      updater(old ?? []),
    );
  };

  const create = useMutation({
    mutationFn: ({ title, content }: { title: string; content: string }) =>
      createMemo(title, content),
    onSuccess: (memo) => {
      queryClient.setQueryData(queryKeys.memos.detail(memo.id), memo);
      // サーバーは更新日時の新しい順で返すため、再取得後と同じ先頭に置く
      setMemosCache((memos) => [toSummary(memo), ...memos]);
    },
  });

  const update = useMutation({
    mutationFn: ({
      id,
      patch,
    }: {
      id: number;
      patch: { title?: string; content?: string; revision: number };
    }) => updateMemo(id, patch),
    onSuccess: (memo) => {
      queryClient.setQueryData(queryKeys.memos.detail(memo.id), memo);
      // 更新日時が新しくなるため、再取得後と同じ先頭へ移す
      setMemosCache((memos) => [
        toSummary(memo),
        ...memos.filter((m) => m.id !== memo.id),
      ]);
    },
  });

  const remove = useMutation({
    mutationFn: (id: number) => deleteMemo(id),
    onSuccess: (_result, id) => {
      queryClient.removeQueries({ queryKey: queryKeys.memos.detail(id) });
      setMemosCache((memos) => memos.filter((m) => m.id !== id));
    },
  });

  const setShared = useMutation({
    mutationFn: ({
      id,
      shared,
      permission,
    }: {
      id: number;
      shared: boolean;
      permission?: MemoPermission;
    }) => setMemoShared(id, shared, permission),
    onSuccess: (memo) => {
      // 共有設定は本文と revision を変えないため、表示中の下書きと競合しない
      const { shared, shared_permission } = memo;
      queryClient.setQueryData<Memo>(queryKeys.memos.detail(memo.id), (old) =>
        old ? { ...old, shared, shared_permission } : memo,
      );
      setMemosCache((memos) =>
        memos.map((m) =>
          m.id === memo.id ? { ...m, shared, shared_permission } : m,
        ),
      );
    },
  });

  /**
   * タスクとメモの関連付けを一括で追加・解除し、メモ一覧キャッシュを無効化する。
   * 一部が失敗しても残りは実行し、最初の失敗を返す。
   * @param taskId - 対象タスク ID
   * @param changes - 関連付けるメモ ID と解除するメモ ID
   * @returns 最初の失敗結果。すべて成功(または変更なし)の場合は `undefined`
   */
  const syncTaskLinks = async (
    taskId: number,
    changes: { link: number[]; unlink: number[] },
  ): Promise<PromiseRejectedResult | undefined> => {
    const results = await Promise.allSettled([
      ...changes.link.map((memoId) => linkMemoTask(memoId, taskId)),
      ...changes.unlink.map((memoId) => unlinkMemoTask(memoId, taskId)),
    ]);
    if (results.length === 0) return undefined;
    void invalidate();
    return results.find(
      (r): r is PromiseRejectedResult => r.status === "rejected",
    );
  };

  return {
    create,
    update,
    remove,
    setShared,
    invalidate,
    setMemosCache,
    syncTaskLinks,
  };
}
