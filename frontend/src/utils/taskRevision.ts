import type { Task } from "../types";

/** `PUT /api/tasks/:id` の応答。子要素は含まない。 */
type SavedTask = Partial<Task> & Pick<Task, "revision">;

/**
 * 保存の応答が、手元のタスクに無い他の更新を含みうるかを返す。
 * @param task - 保存を始めた時点のタスク
 * @param saved - 保存の応答
 * @returns `revision` が「手元の値 + 1」でなく、詳細の取り直しが必要なら `true`
 */
export function needsTaskReload(task: Task, saved: SavedTask): boolean {
  return saved.revision !== task.revision + 1;
}

/**
 * 保存の応答を手元のタスクへマージする。
 * `revision` は直前の値からだけ進める。間に他の更新があると子要素が古いため、
 * `revision` を古いままにして、次のスナップショット保存が 409 になるようにする。
 * @param prev - 手元の最新タスク
 * @param saved - 保存の応答
 * @returns マージ後のタスク。手元が応答以上に新しい場合は `prev`
 */
export function applySavedTask(prev: Task, saved: SavedTask): Task {
  if (saved.revision <= prev.revision) return prev;
  const revision =
    saved.revision === prev.revision + 1 ? saved.revision : prev.revision;
  return { ...prev, ...saved, revision };
}

/**
 * 取り直した詳細が手元より新しければ、子要素を含めて置き換える。
 * 件数などのサマリー項目が残らないようマージはしない。
 * カラムと並び順は移動の反映に任せるため、手元の値を保つ。
 * @param prev - 手元の最新タスク
 * @param fetched - 取り直したタスクの詳細
 * @returns 置き換え後のタスク。新しくなければ `prev`
 */
export function applyReloadedTask(prev: Task, fetched: Task): Task {
  if (fetched.revision <= prev.revision) return prev;
  return { ...fetched, column_id: prev.column_id, position: prev.position };
}
