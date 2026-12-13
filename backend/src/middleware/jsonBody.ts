import express, { NextFunction, Request, Response } from "express";

/** メモ API 以外の JSON ボディ上限。DoS 対策。 */
export const DEFAULT_JSON_LIMIT = "100kb";

/**
 * メモ API の JSON ボディ上限。
 * 本文は 50,000 文字まで許容し、UTF-8 で最大 3 バイト/文字(JSON エスケープ時は最大 6 バイト)のため広げる。
 */
export const MEMO_JSON_LIMIT = "512kb";

/**
 * タスク一括保存 (`PUT /api/tasks/:id/snapshot`) とタスク作成 (`POST /api/tasks`) の JSON ボディ上限。
 * コメント・サブタスク・チェックリストを全件送るため、件数が増えても保存できるよう広げる。
 * コメント 1 件は最大 2,000 文字 (UTF-8 で最大 6 KB) で、約 300 件まで収まる。
 * `frontend/nginx.conf` の `client_max_body_size` と揃えること。
 */
export const TASK_JSON_LIMIT = "2mb";

const defaultJsonParser = express.json({ limit: DEFAULT_JSON_LIMIT });

/** タスク用の大きなボディを解析するパーサー。認証後の tasks ルーターで使う。 */
export const taskJsonBody = express.json({ limit: TASK_JSON_LIMIT });

/** メモ API のパス。Express のルーティングと同様に大文字小文字を区別しない。 */
const MEMO_PATH = /^\/api\/memos(\/|$)/i;

/** タスク作成・一括保存のパス。Express のルーティングと同様に大文字小文字を区別しない。 */
const TASK_DETAIL_PATH = /^\/api\/tasks(\/[^/]+\/snapshot)?\/?$/i;

/**
 * 全体の JSON ボディ解析ミドルウェア。
 * `/api/memos` 配下とタスクの作成・一括保存は上限が大きいため除外し、認証後のルーター側で解析する。
 * これにより未ログインの要求で大きなボディを解析しない。
 * @param req - Express リクエスト
 * @param res - Express レスポンス
 * @param next - 次のミドルウェアへ進むコールバック
 */
export function defaultJsonBody(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (
    MEMO_PATH.test(req.path) ||
    ((req.method === "POST" || req.method === "PUT") &&
      TASK_DETAIL_PATH.test(req.path))
  ) {
    next();
    return;
  }
  defaultJsonParser(req, res, next);
}
