import { Router } from "express";
import {
  countSubscribers,
  MAX_SUBSCRIBERS_PER_USER,
  subscribeChanges,
  type ChangeEvent,
} from "../changeEvents.js";
import { isSessionActive } from "../middleware/authenticate.js";

const router = Router();

/**
 * 接続維持のコメントを送る間隔 (ms)。nginx の `proxy_read_timeout` (既定 60 秒) より短くし、
 * 無通信で切られないようにする。送るたびにセッションの有効性も確かめる
 */
export const HEARTBEAT_INTERVAL_MS = 25_000;

/** 切断後にブラウザ (EventSource) が再接続するまでの待ち時間 (ms) */
const RECONNECT_DELAY_MS = 5_000;

/**
 * GET /api/events
 * Server-Sent Events で、同じユーザーのほかのブラウザでのデータ変更を通知する。
 * `change` イベントの data は `{ scope: "board" | "memos", origin: string | null }`。
 * ログアウト・パスワード変更・ユーザー削除でセッションを消すときは、その場で接続を閉じる
 * (`closeSessionSubscribers` / `closeUserSubscribers`)。期限切れは次の接続確認で閉じる。
 */
router.get("/", (req, res) => {
  const userId = req.userId;
  const sessionId = req.sessionId;
  if (userId === undefined || sessionId === undefined) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  if (countSubscribers(userId) >= MAX_SUBSCRIBERS_PER_USER) {
    res.status(429).json({ error: "Too many open connections" });
    return;
  }

  res.status(200);
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  // nginx のレスポンスバッファリングを止め、イベントをすぐに届ける
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();
  res.write(`retry: ${RECONNECT_DELAY_MS}\n\n`);

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    unsubscribe();
    res.end();
  };

  const unsubscribe = subscribeChanges({
    userId,
    sessionId,
    send: (event: ChangeEvent) => {
      res.write(`event: change\ndata: ${JSON.stringify(event)}\n\n`);
    },
    close,
  });

  const heartbeat = setInterval(() => {
    isSessionActive(userId, sessionId)
      .then((active) => {
        if (closed) return;
        if (active) {
          res.write(": ping\n\n");
        } else {
          close();
        }
      })
      .catch((err: unknown) => {
        // DB の一時的な障害では接続を切らない (次の確認で判定し直す)
        const message = err instanceof Error ? err.message : String(err);
        console.error(`Event stream session check failed: ${message}`);
      });
  }, HEARTBEAT_INTERVAL_MS);

  res.on("close", close);
});

/** 変更通知 (Server-Sent Events) の Express ルーター。 */
export default router;
