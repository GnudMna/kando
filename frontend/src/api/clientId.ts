/**
 * このブラウザタブを識別する ID。更新系 API に `X-Client-Id` ヘッダーで付け、
 * サーバーからの変更通知のうち自分が行った変更を見分けるのに使う。
 * タブごとに別の値にするため、ストレージには保存しない。
 */
export const CLIENT_ID: string =
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
