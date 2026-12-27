/**
 * 自動保存の未送信・未完了分の追跡。
 * ログアウトでセッションが消えると保存が 401 で失敗するため、その前に保存し終えるのに使う。
 * 画面を閉じたあとも順番待ちの保存は残るので、コンポーネントの外で保持する。
 */
const flushers = new Set<() => void>();
const saves = new Set<Promise<void>>();
// 最後の保存が失敗した入力(対象ごとの入力 ID)。画面を閉じたり切り替えたりした後も、ログアウト前に知らせるために残す
const failed = new Map<number, Set<number>>();
let lastDraftId = 0;

/**
 * 編集中の入力を区別する ID を発行する。入力を破棄して読み込み直すたびに取り直し、
 * 破棄した入力の失敗が、後の入力の保存で消えないようにする。
 * @returns 画面を開き直しても重複しない ID
 */
export function createDraftId(): number {
  lastDraftId += 1;
  return lastDraftId;
}

/**
 * 保存を待っている入力をすぐに送る関数を登録する。
 * @param flush - 未保存の入力の保存を始め、`trackPendingSave` に渡す関数
 * @returns 登録を解除する関数
 */
export function registerPendingSaveFlusher(flush: () => void): () => void {
  flushers.add(flush);
  return () => {
    flushers.delete(flush);
  };
}

/**
 * 保存を記録する。失敗は、同じ入力の後の保存が成功するか、記録を消すまで残る。
 * @param key - 保存対象 (メモ ID)
 * @param draftId - 保存する入力の ID (`createDraftId`)
 * @param save - 保存の完了を表す Promise。失われる入力がある失敗なら `false`
 */
export function trackPendingSave(
  key: number,
  draftId: number,
  save: Promise<boolean>,
): void {
  const done: Promise<void> = save
    .catch(() => false)
    .then((ok) => {
      if (ok) removeFailure(key, draftId);
      else failed.set(key, (failed.get(key) ?? new Set()).add(draftId));
      saves.delete(done);
    });
  saves.add(done);
}

/**
 * 失敗の記録を消す。
 * @param key - 保存対象
 * @param draftId - 消す入力の ID。省略すると対象の記録をすべて消す
 */
function removeFailure(key: number, draftId?: number): void {
  const drafts = failed.get(key);
  if (draftId !== undefined) drafts?.delete(draftId);
  if (draftId === undefined || drafts?.size === 0) failed.delete(key);
}

/**
 * 失われる入力がなくなった失敗の記録を消す。進行中の保存があれば、その結果を記録した後に消す。
 * @param key - 保存対象 (メモ ID)
 * @param draftId - 消す入力の ID。対象を削除した場合は省略してすべて消す
 */
export function forgetPendingSave(key: number, draftId?: number): void {
  void Promise.all(saves).then(() => removeFailure(key, draftId));
}

/** すべての失敗の記録を消す。セッションが終わったときに呼ぶ。 */
export function resetPendingSaves(): void {
  failed.clear();
}

/**
 * 保存を待っている入力を送り、すべての保存の完了を待つ。
 * @returns すべて保存できていれば `true`。保存に失敗した入力が残っていれば `false`
 */
export async function flushPendingSaves(): Promise<boolean> {
  for (const flush of flushers) flush();
  await Promise.all(saves);
  return failed.size === 0;
}
