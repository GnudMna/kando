// データ変更の通知を、同じユーザーや共有相手が開いているほかのブラウザ (SSE 接続) へ配る
// プロセス内のハブ。backend は 1 プロセスで動かす前提のため、外部のメッセージブローカーは使わない

/** 変更されたデータの範囲。`board` は行・カラム・タスクとその子要素、`memos` はメモ */
export type ChangeScope = "board" | "memos";

/** SSE で送る変更通知。 */
export interface ChangeEvent {
  /** 変更されたデータの範囲 */
  scope: ChangeScope;
  /** 変更を行ったブラウザタブの ID (`X-Client-Id`)。送信元が自分の変更を読み直さないために使う */
  origin: string | null;
}

/** 変更通知の購読者 (SSE 接続 1 本)。 */
export interface ChangeSubscriber {
  /** 購読するユーザーの ID */
  userId: number;
  /** 接続を開いたセッションの ID。セッションを失効させたときに該当の接続を閉じるために使う */
  sessionId: string;
  /** 変更通知を送る */
  send: (event: ChangeEvent) => void;
  /** 接続を閉じる (シャットダウンやセッションの失効時に使う) */
  close: () => void;
}

/** 1 ユーザーあたりの同時接続数の上限。タブを開き続けたときの資源の消費を抑える */
export const MAX_SUBSCRIBERS_PER_USER = 20;

const subscribers = new Set<ChangeSubscriber>();

/**
 * 変更通知を購読する。
 * @param subscriber - 購読者
 * @returns 購読を解除する関数
 */
export function subscribeChanges(subscriber: ChangeSubscriber): () => void {
  subscribers.add(subscriber);
  return () => {
    subscribers.delete(subscriber);
  };
}

/**
 * ユーザーの購読者数を返す。
 * @param userId - ユーザー ID
 * @returns 購読者数
 */
export function countSubscribers(userId: number): number {
  let count = 0;
  for (const subscriber of subscribers) {
    if (subscriber.userId === userId) count += 1;
  }
  return count;
}

/**
 * 指定ユーザー以外の購読者がいるかを返す。共有相手への通知先を DB に問い合わせる前に、
 * 届ける相手がいない場合を省くために使う。
 * @param userId - ユーザー ID
 * @returns ほかのユーザーの購読者がいれば `true`
 */
export function hasSubscribersOtherThan(userId: number): boolean {
  for (const subscriber of subscribers) {
    if (subscriber.userId !== userId) return true;
  }
  return false;
}

/**
 * ユーザーの全購読者へ変更を通知する。送信に失敗した購読者は無視する
 * (切断済みの接続は `close` イベントで購読を解除する)。
 * @param userId - データを変更したユーザーの ID
 * @param event - 変更通知
 */
export function publishChange(userId: number, event: ChangeEvent): void {
  for (const subscriber of subscribers) {
    if (subscriber.userId !== userId) continue;
    try {
      subscriber.send(event);
    } catch (err) {
      console.error("Failed to send change event:", err);
    }
  }
}

/**
 * 条件に合う購読者の登録を外して接続を閉じる。
 * @param predicate - 閉じる購読者の条件
 */
function closeSubscribersWhere(
  predicate: (subscriber: ChangeSubscriber) => boolean,
): void {
  for (const subscriber of [...subscribers]) {
    if (!predicate(subscriber)) continue;
    subscribers.delete(subscriber);
    try {
      subscriber.close();
    } catch (err) {
      console.error("Failed to close change event stream:", err);
    }
  }
}

/**
 * 全購読者の接続を閉じる。graceful shutdown で、SSE 接続が `server.close` を
 * 待たせ続けないようにするために使う。
 */
export function closeAllSubscribers(): void {
  closeSubscribersWhere(() => true);
}

/**
 * 1 つのセッションの購読者の接続を閉じる。ログアウトの直後に使う。
 * @param userId - ユーザー ID
 * @param sessionId - 失効させたセッションの ID
 */
export function closeSessionSubscribers(
  userId: number,
  sessionId: string,
): void {
  closeSubscribersWhere(
    (subscriber) =>
      subscriber.userId === userId && subscriber.sessionId === sessionId,
  );
}

/**
 * ユーザーの購読者の接続を閉じる。そのユーザーのセッションを失効させた直後に使う。
 * @param userId - ユーザー ID
 * @param exceptSessionId - 閉じずに残すセッションの ID。省略時はすべて閉じる
 */
export function closeUserSubscribers(
  userId: number,
  exceptSessionId?: string,
): void {
  closeSubscribersWhere(
    (subscriber) =>
      subscriber.userId === userId && subscriber.sessionId !== exceptSessionId,
  );
}
