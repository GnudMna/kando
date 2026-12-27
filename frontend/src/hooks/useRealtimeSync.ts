import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { fetchRowSummaries } from "../api/board";
import { API_URL, apiClient } from "../api/client";
import { CLIENT_ID } from "../api/clientId";
import { watchLocalWrites } from "../api/localWrites";
import { queryKeys } from "../api/queryKeys";
import { fetchMe, type CurrentUser } from "../api/users";
import type { BoardCache } from "./useBoard/boardCache";
import { applyRowSummaries } from "./useBoard/boardRefresh";

/** サーバーが通知する変更範囲。 */
type ChangeScope = "board" | "memos";

/** 変更通知をまとめて反映するまでの待ち時間 (ms)。連続した操作の通知を 1 回の再取得にまとめる */
export const REFRESH_DEBOUNCE_MS = 300;
/**
 * 取り直しの最短間隔 (ms)。ほかのブラウザで連続して更新されても (メモの自動保存など)、
 * 取り直しのリクエストが API のレートリミット (同じユーザーで共有) を使い切らないようにする
 */
export const REFRESH_MIN_INTERVAL_MS = 2_000;
/** 接続が閉じられたあと、再接続するまでの最初の待ち時間 (ms) */
export const RECONNECT_INITIAL_DELAY_MS = 5_000;
/** 再接続の待ち時間の上限 (ms) */
export const RECONNECT_MAX_DELAY_MS = 60_000;

/**
 * SSE の `change` イベントの data を解釈する。
 * @param data - イベントの data 文字列
 * @returns 変更範囲と送信元。解釈できなければ `null`
 */
function parseChangeEvent(
  data: string,
): { scope: ChangeScope; origin: string | null } | null {
  try {
    const parsed = JSON.parse(data) as { scope?: unknown; origin?: unknown };
    if (parsed.scope !== "board" && parsed.scope !== "memos") return null;
    return {
      scope: parsed.scope,
      origin: typeof parsed.origin === "string" ? parsed.origin : null,
    };
  } catch {
    return null;
  }
}

/**
 * 同じユーザーがほかのブラウザで行った変更を受け取り、表示中のデータを取り直す。
 *
 * - `GET /api/events` (Server-Sent Events) に接続し、`change` イベントで再取得する
 * - ボードは行の目次だけを取り直し、取得済みの行を「古い」とする。中身はボード側が表示範囲の行だけ取り直す
 * - 自分のタブの変更 (`origin` が自分の ID) は、楽観的更新で反映済みのため無視する
 * - このタブで更新が進行中の間は再取得を待ち、楽観的更新を古いデータで上書きしない
 * - 取り直しは {@link REFRESH_MIN_INTERVAL_MS} に 1 回までにする
 * - 非表示のタブは切断し、表示されたら接続し直す。HTTP/1.1 ではブラウザが 1 ホストあたり 6 接続までのため、
 *   タブごとに接続を持ち続けると、ほかのタブの API まで応答しなくなる
 * - 接続し直したときは、切断中の変更を取りこぼしていないよう全体を取り直す。切断中に別のタブで利用者が
 *   切り替わっていた場合は、前の利用者の画面に別の利用者のデータを混ぜないよう、ページを読み込み直す。
 *   離脱確認で読み込み直しが取り消されても、前の利用者の画面からの更新は送らない
 */
export function useRealtimeSync(): void {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (typeof EventSource === "undefined") return;

    const pending = new Set<ChangeScope>();
    let disposed = false;
    let running = false;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let reconnectDelay = RECONNECT_INITIAL_DELAY_MS;
    // 次に接続できたときに全体を取り直すか。一度接続したか、非表示で接続を見送ったら true
    let needsResync = false;
    // 取り直す前に、ログイン中の利用者が変わっていないかを確かめるか
    let needsUserCheck = false;
    let source: EventSource | null = null;
    let lastRefreshAt = Number.NEGATIVE_INFINITY;

    const scheduleRefresh = (delay = REFRESH_DEBOUNCE_MS) => {
      if (disposed) return;
      if (refreshTimer !== undefined) clearTimeout(refreshTimer);
      const wait = Math.max(
        delay,
        lastRefreshAt + REFRESH_MIN_INTERVAL_MS - Date.now(),
      );
      refreshTimer = setTimeout(() => {
        refreshTimer = undefined;
        void refresh();
      }, wait);
    };

    // このタブの更新が終わったら、待たせていた取り直しを行う
    const writes = watchLocalWrites(queryClient, () => {
      if (pending.size > 0) scheduleRefresh();
    });

    const refresh = async () => {
      if (disposed || running || pending.size === 0) return;
      // 更新の完了後に watchLocalWrites から呼び直す
      if (writes.isBusy()) return;
      running = true;
      lastRefreshAt = Date.now();
      const scopes = new Set(pending);
      pending.clear();
      const generation = writes.generation();
      try {
        const shownUser = queryClient.getQueryData<CurrentUser>(queryKeys.me);
        if (needsUserCheck && shownUser) {
          const currentUser = await fetchMe();
          if (disposed) return;
          const userChanged = currentUser.id !== shownUser.id;
          apiClient.setUserChanged(userChanged);
          if (userChanged) {
            // 開いている編集画面などの状態も前の利用者のものなので、キャッシュの破棄では足りない
            window.location.reload();
            return;
          }
        }
        needsUserCheck = false;
        if (scopes.has("board")) {
          const current = queryClient.getQueryData<BoardCache>(
            queryKeys.board.list(),
          );
          // 未取得ならボードのクエリ自身が取得するので、ここでは取らない
          if (current) {
            const summaries = await fetchRowSummaries();
            if (disposed) return;
            if (generation !== writes.generation() || writes.isBusy()) {
              // 取得中に始まった更新の楽観的更新を消さないよう、結果を捨てて取り直す
              pending.add("board");
            } else {
              queryClient.setQueryData<BoardCache>(
                queryKeys.board.list(),
                (old) => (old ? applyRowSummaries(old, summaries) : old),
              );
            }
          }
          // 使っていないタスク詳細は古い内容で反映されないよう捨て、使用中のものは取り直す
          queryClient.removeQueries({
            queryKey: queryKeys.tasks.all,
            type: "inactive",
          });
          void queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all });
          void queryClient.invalidateQueries({
            queryKey: queryKeys.board.searchAll(),
          });
        }
        // タスクの削除などでメモの関連付けも変わるため、ボードの変更でもメモを取り直す
        void queryClient.invalidateQueries({ queryKey: queryKeys.memos.all });
      } catch {
        // 取得の失敗は次の通知か再接続で取り直す
      } finally {
        running = false;
        if (pending.size > 0) scheduleRefresh();
      }
    };

    const connect = () => {
      if (disposed) return;
      const es = new EventSource(`${API_URL}/events`, {
        withCredentials: true,
      });
      source = es;
      es.addEventListener("open", () => {
        reconnectDelay = RECONNECT_INITIAL_DELAY_MS;
        if (needsResync) {
          // 切断中の変更を取りこぼしている可能性があるため全体を取り直す
          pending.add("board");
          pending.add("memos");
          needsUserCheck = true;
          scheduleRefresh(0);
        }
        needsResync = true;
      });
      es.addEventListener("change", (event) => {
        const change = parseChangeEvent((event as MessageEvent<string>).data);
        if (!change || change.origin === CLIENT_ID) return;
        pending.add(change.scope);
        scheduleRefresh();
      });
      es.addEventListener("error", () => {
        // CONNECTING の間はブラウザが自動で再接続する。CLOSED (401・429 など) は自分で再接続する
        if (es.readyState !== EventSource.CLOSED || disposed) return;
        es.close();
        // セッション切れならログイン画面へ戻す (apiClient が 401 で onUnauthorized を呼ぶ)
        void apiClient.request(`${API_URL}/auth/verify`).catch(() => undefined);
        reconnectTimer = setTimeout(connect, reconnectDelay);
        reconnectDelay = Math.min(reconnectDelay * 2, RECONNECT_MAX_DELAY_MS);
      });
    };

    const disconnect = () => {
      source?.close();
      source = null;
      if (reconnectTimer !== undefined) clearTimeout(reconnectTimer);
      // 切断中や接続を見送った間の変更は通知されない
      needsResync = true;
    };

    const syncWithVisibility = () => {
      if (document.visibilityState === "hidden") {
        disconnect();
      } else if (source === null) {
        connect();
      }
    };

    document.addEventListener("visibilitychange", syncWithVisibility);
    syncWithVisibility();

    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", syncWithVisibility);
      disconnect();
      writes.dispose();
      if (refreshTimer !== undefined) clearTimeout(refreshTimer);
    };
  }, [queryClient]);
}
