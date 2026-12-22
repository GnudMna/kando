import type { LocalTask, LocalSubtask, TempId } from "../types";
import { isTemp, tempId } from "./localId";

type Id = number | TempId;

/** マージ中に集計する値。 */
interface Context {
  /** 他者に削除されていたため、新規項目として残した編集済み項目の数 */
  revived: number;
}

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * 並び順の違いを除いて同じ内容かを調べる。
 * 並べ替えは項目の編集には数えないため、振り直される `position` と、
 * 配下の `checklists` の配列順を無視する(並び順は別に反映する)。
 */
const sameExceptOrder = (a: unknown, b: unknown) => {
  const normalize = (key: string, value: unknown) => {
    if (key === "position") return undefined;
    if (key === "checklists" && Array.isArray(value)) {
      return [...(value as { id: Id }[])].sort((x, y) =>
        String(x.id).localeCompare(String(y.id)),
      );
    }
    return value;
  };
  return JSON.stringify(a, normalize) === JSON.stringify(b, normalize);
};

/**
 * 編集者が変えたスカラー値だけを採用する。
 * @param base - 編集開始時の値
 * @param mine - 編集中の値
 * @param latest - サーバーの最新値
 * @returns 編集者が変更していれば `mine`、それ以外は `latest`(両方が変更した場合は `mine` を優先)
 */
function pick<T>(base: T | undefined, mine: T, latest: T): T {
  return same(base, mine) ? latest : mine;
}

/**
 * ID を持つ配列を 3 者マージする。
 * - 最新に存在する項目: 編集者が変更していれば編集者の版、していなければ最新の版
 * - 編集者が削除した項目(編集開始時にあり、編集中に無い): 削除する
 * - 他者が追加した項目: 残す
 * - 編集者が追加した項目(一時 ID): 末尾に足す
 * - 編集者が編集したが、他者が削除した項目: 新しい項目(一時 ID)として残し、`ctx.revived` を数える
 * - 編集者が既存項目の並びを変えていれば、その並びを優先する
 * @param base - 編集開始時の配列
 * @param mine - 編集中の配列
 * @param latest - サーバーの最新の配列
 * @param mergeItem - 両方に存在する項目の統合方法
 * @param revive - 他者に削除された項目を、新規項目として作り直す方法
 * @returns マージ後の配列
 */
function mergeList<T extends { id: Id }>(
  ctx: Context,
  base: T[],
  mine: T[],
  latest: T[],
  mergeItem: (base: T | undefined, mine: T, latest: T) => T,
  revive: (item: T) => T,
): T[] {
  const baseById = new Map<Id, T>(base.map((item) => [item.id, item]));
  const mineById = new Map<Id, T>(mine.map((item) => [item.id, item]));
  const latestIds = new Set<Id>(latest.map((item) => item.id));
  const merged: T[] = [];
  for (const item of latest) {
    const mineItem = mineById.get(item.id);
    if (mineItem) {
      merged.push(mergeItem(baseById.get(item.id), mineItem, item));
    } else if (!baseById.has(item.id)) {
      merged.push(item);
    }
  }

  const existingOrder = (items: T[]) =>
    items.filter((item) => !isTemp(item.id)).map((item) => item.id);
  const reordered = !same(
    existingOrder(base).filter((id) => mineById.has(id)),
    existingOrder(mine).filter((id) => baseById.has(id)),
  );
  if (reordered) {
    const rank = new Map<Id, number>(mine.map((item, i) => [item.id, i]));
    const mineKept = merged.filter((item) => rank.has(item.id));
    const others = merged.filter((item) => !rank.has(item.id));
    mineKept.sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
    merged.length = 0;
    merged.push(...mineKept, ...others);
  }

  merged.push(...mine.filter((item) => isTemp(item.id)));

  for (const item of mine) {
    const baseItem = baseById.get(item.id);
    if (
      !isTemp(item.id) &&
      !latestIds.has(item.id) &&
      baseItem &&
      !sameExceptOrder(baseItem, item)
    ) {
      merged.push(revive(item));
      ctx.revived++;
    }
  }
  return merged;
}

const mergeLeaf = <T>(base: T | undefined, mine: T, latest: T): T =>
  same(base, mine) ? latest : mine;

const reviveLeaf = <T extends { id: Id }>(item: T): T => ({
  ...item,
  id: tempId(),
});

const reviveSubtask = (item: LocalSubtask): LocalSubtask => {
  const id = tempId();
  return {
    ...item,
    id,
    checklists: item.checklists.map((c) => ({
      ...c,
      id: tempId(),
      subtask_id: id,
    })),
  };
};

function mergeSubtask(
  ctx: Context,
  base: LocalSubtask | undefined,
  mine: LocalSubtask,
  latest: LocalSubtask,
): LocalSubtask {
  return {
    ...latest,
    content: pick(base?.content, mine.content, latest.content),
    start_date: pick(base?.start_date, mine.start_date, latest.start_date),
    due_date: pick(base?.due_date, mine.due_date, latest.due_date),
    completed: pick(base?.completed, mine.completed, latest.completed),
    checklists: mergeList(
      ctx,
      base?.checklists ?? [],
      mine.checklists,
      latest.checklists,
      mergeLeaf,
      reviveLeaf,
    ),
  };
}

/** 再適用の結果。 */
export interface ReapplyResult {
  /** 再適用後のタスク */
  task: LocalTask;
  /**
   * 他者に削除されていたが、編集済みだったため新規項目として残した項目の数。
   * 0 でなければ、利用者へ知らせる。
   */
  revived: number;
}

/**
 * 保存が競合(409)したとき、最新のタスクへ編集内容を再適用する。
 * 編集者が変更していない部分は最新の内容を取り込み、変更した部分は編集内容を残す。
 * 編集した項目を他者が削除していた場合は、編集を失わないよう新規項目として残す。
 * `revision` などサーバー管理の値は最新を使うため、返り値のタスクはそのまま再保存できる。
 * @param base - 編集開始時のタスク
 * @param mine - 編集中のタスク
 * @param latest - サーバーの最新のタスク
 * @returns 再適用後のタスクと、新規項目として残した件数
 */
export function reapplyTaskEdits(
  base: LocalTask,
  mine: LocalTask,
  latest: LocalTask,
): ReapplyResult {
  const ctx: Context = { revived: 0 };
  const task: LocalTask = {
    ...latest,
    content: pick(base.content, mine.content, latest.content),
    start_date: pick(base.start_date, mine.start_date, latest.start_date),
    due_date: pick(base.due_date, mine.due_date, latest.due_date),
    completed: pick(base.completed, mine.completed, latest.completed),
    checklists: mergeList(
      ctx,
      base.checklists,
      mine.checklists,
      latest.checklists,
      mergeLeaf,
      reviveLeaf,
    ),
    comments: mergeList(
      ctx,
      base.comments,
      mine.comments,
      latest.comments,
      mergeLeaf,
      reviveLeaf,
    ),
    subtasks: mergeList(
      ctx,
      base.subtasks,
      mine.subtasks,
      latest.subtasks,
      (b, m, l) => mergeSubtask(ctx, b, m, l),
      reviveSubtask,
    ),
  };
  return { task, revived: ctx.revived };
}
