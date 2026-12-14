import { purgeExpiredSessions } from "./services/usersService.js";

/** 期限切れセッションを掃除する間隔 (ミリ秒)。 */
export const SESSION_CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

/**
 * 期限切れセッションの定期削除を始める。起動直後に 1 回実行し、以降は一定間隔で繰り返す。
 * 失敗してもログだけ出して次回に任せる。タイマーはプロセスの終了を妨げない。
 * @param intervalMs - 実行間隔 (ミリ秒)
 * @returns 定期削除を止める関数
 */
export function startSessionCleanup(
  intervalMs = SESSION_CLEANUP_INTERVAL_MS,
): () => void {
  const run = async (): Promise<void> => {
    try {
      const count = await purgeExpiredSessions();
      if (count > 0) {
        console.log(`Purged ${count} expired session(s)`);
      }
    } catch (err) {
      console.error("Failed to purge expired sessions:", err);
    }
  };

  void run();
  const timer = setInterval(() => void run(), intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
