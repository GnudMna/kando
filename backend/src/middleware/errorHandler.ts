import { STATUS_CODES } from "node:http";
import { Request, Response, NextFunction } from "express";
import { HttpError } from "../errors.js";

/**
 * ミドルウェアが付与した `status` / `statusCode` から 4xx ステータスを取り出す。
 * @param err - スローされたエラーオブジェクト
 * @returns 4xx のステータスコード。該当しなければ null
 */
function getClientErrorStatus(err: Error): number | null {
  const { status, statusCode } = err as {
    status?: unknown;
    statusCode?: unknown;
  };
  for (const value of [status, statusCode]) {
    if (typeof value === "number" && value >= 400 && value < 500) {
      return value;
    }
  }
  return null;
}

/**
 * クライアント向けエラーメッセージを決める。
 * body-parser のメッセージにはリクエスト内容の断片が含まれるため、既知の種別は固定文言にする。
 * @param err - スローされたエラーオブジェクト
 * @param status - 4xx のステータスコード
 * @returns レスポンスに含めるメッセージ
 */
function clientErrorMessage(err: Error, status: number): string {
  const type = (err as { type?: unknown }).type;
  if (type === "entity.parse.failed") return "Invalid JSON";
  if (type === "entity.too.large" || status === 413) {
    return "Request body too large";
  }
  return STATUS_CODES[status] ?? "Bad request";
}

/**
 * 開始日が期限日より後になる更新を拒否した DB の CHECK 制約違反か判定する。
 * 片方の日付だけを送る部分更新は Zod では検証できないため、DB の制約違反を 400 として返す。
 * @param err - スローされたエラーオブジェクト
 * @returns 開始日・期限日の制約違反なら `true`
 */
function isDateRangeViolation(err: Error): boolean {
  const { code, constraint } = err as { code?: unknown; constraint?: unknown };
  return (
    code === "23514" &&
    typeof constraint === "string" &&
    constraint.endsWith("_start_date_before_due_date")
  );
}

/**
 * Express のグローバルエラーハンドラーミドルウェア。
 * `HttpError` はそのステータスコードで返す。
 * body-parser 等が付与した 4xx(不正 JSON は 400、巨大ボディは 413)もそのステータスで返す。
 * 開始日が期限日より後になる CHECK 制約違反は 400 で返す。
 * それ以外は本番環境では汎用メッセージ、開発環境ではエラー詳細を 500 で返す。
 * @param err - スローされたエラーオブジェクト
 * @param _req - Express リクエスト(使用しない)
 * @param res - Express レスポンス
 * @param _next - 次のミドルウェア(使用しない)
 */
export function errorHandler(
  err: Error,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }

  if (isDateRangeViolation(err)) {
    res
      .status(400)
      .json({ error: "'start_date' must be on or before 'due_date'" });
    return;
  }

  // body-parser 等が付与する 4xx は、クライアント起因のエラーとしてそのまま返す
  const clientStatus = getClientErrorStatus(err);
  if (clientStatus !== null) {
    res
      .status(clientStatus)
      .json({ error: clientErrorMessage(err, clientStatus) });
    return;
  }

  console.error(err);
  // 本番環境では詳細なエラーメッセージを返さず、汎用メッセージを返す
  const isProduction = process.env.NODE_ENV === "production";
  res
    .status(500)
    .json({ error: isProduction ? "Internal server error" : err.message });
}
