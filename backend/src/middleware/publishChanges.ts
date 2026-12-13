import type { NextFunction, Request, Response } from "express";
import {
  hasSubscribersOtherThan,
  publishChange,
  type ChangeEvent,
  type ChangeScope,
} from "../changeEvents.js";
import { pool } from "../db.js";
import { fetchCollaboratorIds } from "../repositories/collaboratorsRepository.js";

/** 読み取り専用のメソッド。これらのリクエストでは通知しない */
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** `X-Client-Id` として受け付ける形式。ログや SSE にそのまま載せるため、短い英数字とハイフンに限る */
const CLIENT_ID_PATTERN = /^[A-Za-z0-9-]{1,64}$/;

/** `res.locals` に置く、共有相手のほかに通知するユーザー ID の配列のキー */
const EXTRA_RECIPIENTS_KEY = "changeRecipients";

/**
 * リクエストパスから変更範囲を決める。
 * @param path - `/api` からのパス (`req.originalUrl`)
 * @returns 変更範囲。通知対象外のパスは `null`
 */
export function changeScopeForPath(path: string): ChangeScope | null {
  const pathname = path.split("?")[0];
  if (/^\/api\/memos(\/|$)/.test(pathname)) return "memos";
  if (
    /^\/api\/(board|rows|columns|tasks|subtasks|checklist-items|task-comments|admin\/users)(\/|$)/.test(
      pathname,
    )
  ) {
    return "board";
  }
  return null;
}

/**
 * 変更の通知先に、共有相手として求まらないユーザーを加える。
 * 共有から外したユーザー・削除した行のメンバーなど、処理後には共有関係が残らない相手に使う。
 * @param res - Express レスポンス
 * @param userIds - 加えるユーザー ID
 */
export function addChangeRecipients(res: Response, userIds: number[]): void {
  const current =
    (res.locals[EXTRA_RECIPIENTS_KEY] as number[] | undefined) ?? [];
  res.locals[EXTRA_RECIPIENTS_KEY] = [...current, ...userIds];
}

/**
 * 通知先 (操作したユーザー・共有相手・明示した相手) へ変更を送る。
 * 共有相手は、操作したユーザー以外の購読者がいるときだけ DB に問い合わせる。
 * @param userId - 操作したユーザーの ID
 * @param extra - 明示した通知先
 * @param event - 変更通知
 * @returns 送り終えたら解決される Promise
 */
async function notify(
  userId: number,
  extra: number[],
  event: ChangeEvent,
): Promise<void> {
  // 共有相手の取得に失敗しても自分のほかのブラウザには届くよう、先に送る
  const notified = new Set<number>([userId, ...extra]);
  for (const id of notified) publishChange(id, event);
  if (!hasSubscribersOtherThan(userId)) return;
  for (const id of await fetchCollaboratorIds(pool, userId)) {
    if (notified.has(id)) continue;
    notified.add(id);
    publishChange(id, event);
  }
}

/**
 * 更新系 API が成功したあと、同じユーザーのほかのブラウザと、行を共有している
 * ほかのユーザーへ変更を通知するミドルウェア。共有相手には共有していない行・メモの変更も
 * 通知するが、受け取った側は読み直すだけなので内容は漏れない。
 * レスポンス送信後 (`finish`) に通知するため、サービス層のトランザクションはコミット済み。
 * `authenticate` のあとに登録する。
 * @param req - Express リクエスト
 * @param res - Express レスポンス
 * @param next - 次のミドルウェアへ進むコールバック
 */
export function publishChanges(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (SAFE_METHODS.has(req.method)) {
    next();
    return;
  }
  const scope = changeScopeForPath(req.originalUrl);
  if (scope === null) {
    next();
    return;
  }
  res.on("finish", () => {
    const userId = req.userId;
    if (userId === undefined) return;
    if (res.statusCode < 200 || res.statusCode >= 300) return;
    const clientId = req.get("X-Client-Id");
    const extra =
      (res.locals[EXTRA_RECIPIENTS_KEY] as number[] | undefined) ?? [];
    notify(userId, extra, {
      scope,
      origin:
        clientId !== undefined && CLIENT_ID_PATTERN.test(clientId)
          ? clientId
          : null,
    }).catch((err: unknown) => {
      // 通知の失敗は操作の結果に影響させない (相手は次の再接続・操作で読み直す)
      const message = err instanceof Error ? err.message : String(err);
      console.error(`Failed to publish change: ${message}`);
    });
  });
  next();
}
