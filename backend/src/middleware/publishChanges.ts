import type { NextFunction, Request, Response } from "express";
import { publishChange, type ChangeScope } from "../changeEvents.js";

/** 読み取り専用のメソッド。これらのリクエストでは通知しない */
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** `X-Client-Id` として受け付ける形式。ログや SSE にそのまま載せるため、短い英数字とハイフンに限る */
const CLIENT_ID_PATTERN = /^[A-Za-z0-9-]{1,64}$/;

/**
 * リクエストパスから変更範囲を決める。
 * @param path - `/api` からのパス (`req.originalUrl`)
 * @returns 変更範囲。通知対象外のパスは `null`
 */
export function changeScopeForPath(path: string): ChangeScope | null {
  const pathname = path.split("?")[0];
  if (/^\/api\/memos(\/|$)/.test(pathname)) return "memos";
  if (
    /^\/api\/(board|rows|columns|tasks|subtasks|checklist-items|task-comments)(\/|$)/.test(
      pathname,
    )
  ) {
    return "board";
  }
  return null;
}

/**
 * 更新系 API が成功したあと、同じユーザーのほかのブラウザへ変更を通知するミドルウェア。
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
    publishChange(userId, {
      scope,
      origin:
        clientId !== undefined && CLIENT_ID_PATTERN.test(clientId)
          ? clientId
          : null,
    });
  });
  next();
}
