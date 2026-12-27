import { CLIENT_ID } from "./clientId.js";
import { beginLocalWrite } from "./localWrites.js";

/** バックエンド API のベース URL(`VITE_API_URL` で上書き可能)。 */
export const API_URL = import.meta.env.VITE_API_URL ?? "/api";

/** API が非 2xx を返したときに投げるエラー。HTTP ステータスで分岐できるようにする。 */
export class ApiError extends Error {
  /**
   * @param message - サーバーが返したエラーメッセージ
   * @param status - HTTP ステータスコード
   */
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** 画面の利用者とログイン中の利用者が違うため、更新を送らなかったときに投げるエラー。 */
export class UserChangedError extends Error {
  constructor() {
    super(
      "別のタブでログインユーザーが切り替わったため、保存できません。入力内容を控えてから、ページを再読み込みしてください。",
    );
    this.name = "UserChangedError";
  }
}

/**
 * バックエンド API クライアント。
 * - 認証は HttpOnly Cookie で行う(トークンを JS で保持しない)
 * - 401 受信時にコールバックを呼ぶ(ログアウト処理)
 */
class ApiClient {
  private onUnauthorized: (() => void) | null = null;
  private userChanged = false;

  /** 画面の利用者とログイン中の利用者が違うかを設定する。違う間は更新系のリクエストを送らない。
   * @param changed - 利用者が違うなら `true`
   */
  setUserChanged(changed: boolean): void {
    this.userChanged = changed;
  }

  /** 401 受信時に呼び出すコールバックを登録する。
   * @param callback - 401 受信時に実行するコールバック
   */
  setOnUnauthorized(callback: () => void): void {
    this.onUnauthorized = callback;
  }

  /** 認証 Cookie 付きで HTTP リクエストを送信し、JSON レスポンスを返す。
   * @param url - リクエスト URL
   * @param options - `fetch` オプション
   * @returns パース済み JSON レスポンス
   */
  async request<T>(url: string, options?: RequestInit): Promise<T> {
    return (await this.requestWithHeaders<T>(url, options)).data;
  }

  /** `request` と同じ処理で、レスポンスヘッダーも合わせて返す。
   * @param url - リクエスト URL
   * @param options - `fetch` オプション
   * @returns パース済み JSON レスポンスとレスポンスヘッダー
   */
  async requestWithHeaders<T>(
    url: string,
    options?: RequestInit,
  ): Promise<{ data: T; headers: Headers }> {
    const method = (options?.method ?? "GET").toUpperCase();
    const isWrite = method !== "GET" && method !== "HEAD";
    // Cookie は切り替わった後の利用者のものなので、送るとその利用者の操作になる
    if (isWrite && this.userChanged) throw new UserChangedError();
    // 更新の進行中は、ほかのブラウザの変更による取り直しを待たせる (localWrites.ts)
    const endWrite = isWrite ? beginLocalWrite() : undefined;
    try {
      return await this.send<T>(url, options, isWrite);
    } finally {
      endWrite?.();
    }
  }

  /** `requestWithHeaders` の送信と応答の解釈。
   * @param url - リクエスト URL
   * @param options - `fetch` オプション
   * @param isWrite - 更新系のリクエストか
   * @returns パース済み JSON レスポンスとレスポンスヘッダー
   */
  private async send<T>(
    url: string,
    options: RequestInit | undefined,
    isWrite: boolean,
  ): Promise<{ data: T; headers: Headers }> {
    const res = await fetch(url, {
      ...options,
      credentials: "include",
      headers: {
        // 更新系だけに付け、サーバーからの変更通知で自分のタブの変更を見分ける。
        // 読み取りに付けると、別オリジン構成で GET にも preflight が要るようになる
        ...(isWrite ? { "X-Client-Id": CLIENT_ID } : {}),
        ...((options?.headers as Record<string, string>) ?? {}),
      },
    });
    if (!res.ok) {
      if (res.status === 401 && this.onUnauthorized) {
        this.onUnauthorized();
      }
      const body = await res.json().catch(() => ({}));
      throw new ApiError(body?.error ?? `HTTP ${res.status}`, res.status);
    }
    // 204 No Content など本文なしのレスポンスは JSON パースしない
    if (res.status === 204 || res.status === 205) {
      return { data: undefined as T, headers: res.headers };
    }
    return { data: (await res.json()) as T, headers: res.headers };
  }

  /** JSON ボディ付きリクエスト用の `RequestInit` を生成する。
   * @param method - HTTP メソッド
   * @param body - JSON シリアライズするリクエストボディ
   * @returns `fetch` に渡す `RequestInit`
   */
  json(method: string, body: unknown): RequestInit {
    return {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    };
  }

  /** 認証フロー専用の raw fetch(401 時に onUnauthorized を発火しない)。
   * @param url - リクエスト URL
   * @param options - `fetch` オプション
   * @returns パース済み JSON レスポンス
   */
  async authRequest<T>(url: string, options?: RequestInit): Promise<T> {
    const res = await fetch(url, {
      ...options,
      credentials: "include",
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new ApiError(body?.error ?? `HTTP ${res.status}`, res.status);
    }
    return body as T;
  }
}

/** 共有 API クライアントインスタンス。 */
export const apiClient = new ApiClient();

/**
 * 401 Unauthorized 受信時のコールバックを登録する。
 * @param callback - 401 受信時に実行するコールバック
 */
export function setOnUnauthorized(callback: () => void): void {
  apiClient.setOnUnauthorized(callback);
}
