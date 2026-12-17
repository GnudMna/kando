import { useCallback, useRef } from "react";
import type { Task } from "../types";
import { fetchTask } from "../api";
import { applyReloadedTask } from "../utils/taskRevision";

/**
 * 保存後にタスクの詳細を取り直し、手元より新しければ子要素ごと置き換える。
 * 同じタスクへの要求が重なった場合は、最後に出した要求の応答だけを反映する。
 * 先の応答は後の保存を含まないことがあり、反映すると画面が巻き戻るため。
 * 保存自体は成功済みなので、取得に失敗してもエラーは出さない。revision が古いまま残り、
 * 次のスナップショット保存が 409 になる。
 *
 * @param onTaskPatched - 最新のタスクへ差分更新を適用するコールバック
 * @returns タスク ID を受け取り、反映処理の完了時に解決される関数
 */
export function useTaskReload(
  onTaskPatched: (taskId: number, updater: (prev: Task) => Task) => void,
) {
  // タスク ID → 最後に出した要求の連番
  const latestRef = useRef(new Map<number, number>());

  return useCallback(
    async (taskId: number) => {
      const sequence = (latestRef.current.get(taskId) ?? 0) + 1;
      latestRef.current.set(taskId, sequence);
      try {
        const fetched = await fetchTask(taskId);
        if (latestRef.current.get(taskId) !== sequence) return;
        onTaskPatched(taskId, (prev) => applyReloadedTask(prev, fetched));
      } catch {
        // 上記のとおり握りつぶす
      }
    },
    [onTaskPatched],
  );
}
