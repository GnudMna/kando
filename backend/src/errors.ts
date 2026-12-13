/** HTTP ステータス付きで呼び出し元へ返す業務エラー。 */
export class HttpError extends Error {
  /**
   * HTTP ステータス付き業務エラーを生成する。
   * @param status - HTTP ステータスコード
   * @param message - エラーメッセージ
   */
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

/** 404 Not Found エラー。 */
export class NotFoundError extends HttpError {
  /**
   * 404 Not Found エラーを生成する。
   * @param message - エラーメッセージ
   */
  constructor(message: string) {
    super(404, message);
    this.name = "NotFoundError";
  }
}

/** 403 Forbidden エラー。対象は見えるが操作の権限がないときに使う。 */
export class ForbiddenError extends HttpError {
  /**
   * 403 Forbidden エラーを生成する。
   * @param message - エラーメッセージ
   */
  constructor(message: string) {
    super(403, message);
    this.name = "ForbiddenError";
  }
}

/** 409 Conflict エラー。 */
export class ConflictError extends HttpError {
  /**
   * 409 Conflict エラーを生成する。
   * @param message - エラーメッセージ
   */
  constructor(message: string) {
    super(409, message);
    this.name = "ConflictError";
  }
}
