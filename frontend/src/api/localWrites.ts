import type { QueryClient } from "@tanstack/react-query";

/**
 * このタブが送った更新系リクエスト (POST・PUT・DELETE など) の追跡。
 * サーバーからの取り直しの結果で、進行中の更新の楽観的更新や応答の反映を上書きしないために使う。
 * React Query の mutation を通らない更新 (カードの完了切り替えや編集画面の保存など) も対象にするため、
 * API クライアントで数える。
 */
let inFlight = 0;
let started = 0;
const idleListeners = new Set<() => void>();

/**
 * 更新系リクエストの開始を記録する。
 * @returns 完了時に呼ぶ関数 (2 回目以降の呼び出しは無視する)
 */
export function beginLocalWrite(): () => void {
  inFlight += 1;
  started += 1;
  let finished = false;
  return () => {
    if (finished) return;
    finished = true;
    inFlight -= 1;
    if (inFlight === 0) {
      for (const listener of [...idleListeners]) listener();
    }
  };
}

/** 取り直しの結果を反映してよいかを判定するための監視。 */
export interface LocalWriteWatcher {
  /** 更新 (mutation または更新系リクエスト) が進行中か */
  isBusy: () => boolean;
  /** 開始された更新の通し番号。取得の前後で比べ、取得中に始まった更新を検出する */
  generation: () => number;
  /** 監視をやめる */
  dispose: () => void;
}

/**
 * このタブの更新を監視する。すべての更新が終わったら `onIdle` を呼ぶ。
 * mutation も数えるのは、楽観的更新 (`onMutate`) がリクエストの送信より先に行われるため。
 * @param queryClient - React Query クライアント
 * @param onIdle - 進行中の更新がなくなったときに呼ぶ関数
 * @returns 監視
 */
export function watchLocalWrites(
  queryClient: QueryClient,
  onIdle: () => void,
): LocalWriteWatcher {
  let mutationsAdded = 0;
  const isBusy = () => inFlight > 0 || queryClient.isMutating() > 0;
  const notifyIfIdle = () => {
    if (!isBusy()) onIdle();
  };
  const unsubscribe = queryClient.getMutationCache().subscribe((event) => {
    if (event.type === "added") mutationsAdded += 1;
    if (event.type === "updated") notifyIfIdle();
  });
  idleListeners.add(notifyIfIdle);
  return {
    isBusy,
    generation: () => started + mutationsAdded,
    dispose: () => {
      unsubscribe();
      idleListeners.delete(notifyIfIdle);
    },
  };
}
