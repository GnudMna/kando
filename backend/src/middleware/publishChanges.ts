import type { NextFunction, Request, Response } from "express";
import {
  hasSubscribersOtherThan,
  publishChange,
  type ChangeEvent,
  type ChangeScope,
} from "../changeEvents.js";
import { pool } from "../db.js";
import {
  fetchCollaboratorIds,
  fetchTargetMemberIds,
  type ChangeTarget,
} from "../repositories/collaboratorsRepository.js";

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
  // Express のルーティングは大文字小文字を区別しないので、ここも区別しない
  const pathname = path.split("?")[0];
  if (/^\/api\/memos(\/|$)/i.test(pathname)) return "memos";
  if (
    /^\/api\/(board|rows|columns|tasks|subtasks|checklist-items|task-comments|admin\/users)(\/|$)/i.test(
      pathname,
    )
  ) {
    return "board";
  }
  return null;
}

/**
 * 正の整数ならそのまま、それ以外は `null` を返す。
 * @param value - 検証する値 (パスの文字列またはボディの値)
 * @returns ID。不正なら `null`
 */
function toId(value: unknown): number | null {
  const id =
    typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  return typeof id === "number" && Number.isSafeInteger(id) && id > 0
    ? id
    : null;
}

/**
 * リクエストから、変更された行を求めるための対象 (行・カラム・タスクなど) を取り出す。
 * パスの ID は処理前から使える。ボディの ID (作成先・移動先) はボディを解析したあとの、
 * 処理後にだけ使える。
 * @param path - `/api` からのパス (`req.originalUrl`)
 * @param body - 解析済みのリクエストボディ。解析前は `undefined`
 * @returns 変更の対象。行を特定できない (範囲を絞れない) パスは `null`
 */
export function changeTargetsForRequest(
  path: string,
  body: unknown,
): ChangeTarget[] | null {
  const [rawResource, idPart, rawSub, subId] = path
    .split("?")[0]
    .replace(/^\/api\//i, "")
    .split("/");
  const resource = rawResource?.toLowerCase();
  // サブリソース名も Express では大文字小文字を区別しない
  const fields = (
    typeof body === "object" && body !== null ? body : {}
  ) as Record<string, unknown>;
  const targets: ChangeTarget[] = [];
  const add = (kind: ChangeTarget["kind"], value: unknown): void => {
    const id = toId(value);
    if (id !== null) targets.push({ kind, id });
  };
  switch (resource) {
    case "rows":
      // 行の並び順はユーザーごとなので、操作したユーザー以外には通知しない
      if (rawSub?.toLowerCase() !== "move") add("row", idPart);
      break;
    case "columns":
      add("column", idPart);
      add("row", fields.row_id);
      break;
    case "tasks":
      add("task", idPart);
      add("column", fields.column_id);
      break;
    case "subtasks":
      add("subtask", idPart);
      add("task", fields.task_id);
      break;
    case "checklist-items":
      add("checklistItem", idPart);
      add("task", fields.task_id);
      add("subtask", fields.subtask_id);
      break;
    case "task-comments":
      add("comment", idPart);
      add("task", fields.task_id);
      break;
    case "memos":
      add("memo", idPart);
      if (rawSub?.toLowerCase() === "tasks") {
        add("task", fields.task_id);
        add("task", subId);
      }
      break;
    case "board":
      break;
    default:
      return null;
  }
  return targets;
}

/**
 * 変更の通知先に、共有相手として求まらないユーザーを加える。
 * 共有から外したユーザー・削除した行のメンバーなど、処理後には共有関係が残らない相手に使う。
 * 通常は処理前に求めた通知先に含まれるため、特別な相手を足したいときだけ使う。
 * @param res - Express レスポンス
 * @param userIds - 加えるユーザー ID
 */
export function addChangeRecipients(res: Response, userIds: number[]): void {
  const current =
    (res.locals[EXTRA_RECIPIENTS_KEY] as number[] | undefined) ?? [];
  res.locals[EXTRA_RECIPIENTS_KEY] = [...current, ...userIds];
}

/**
 * 通知先 (操作したユーザー・変更された行のメンバー・明示した相手) へ変更を送る。
 * 行のメンバーは、操作したユーザー以外の購読者がいるときだけ DB に問い合わせる。
 * @param userId - 操作したユーザーの ID
 * @param extra - 処理前に求めた通知先と、明示した通知先
 * @param targets - 変更の対象。`null` なら行を特定できないため、行を共有している全員に送る
 * @param event - 変更通知
 * @returns 送り終えたら解決される Promise
 */
async function notify(
  userId: number,
  extra: number[],
  targets: ChangeTarget[] | null,
  event: ChangeEvent,
): Promise<void> {
  // 共有相手の取得に失敗しても自分のほかのブラウザには届くよう、先に送る
  const notified = new Set<number>([userId, ...extra]);
  for (const id of notified) publishChange(id, event);
  if (!hasSubscribersOtherThan(userId)) return;
  if (targets !== null && targets.length === 0) return;
  const recipients =
    targets === null
      ? await fetchCollaboratorIds(pool, userId)
      : await fetchTargetMemberIds(pool, targets);
  for (const id of recipients) {
    if (notified.has(id)) continue;
    notified.add(id);
    publishChange(id, event);
  }
}

/**
 * 更新系 API が成功したあと、同じユーザーのほかのブラウザと、変更された行を共有している
 * ほかのユーザーへ変更を通知するミドルウェア。通知先は変更された行のメンバーに絞る。
 * 処理で共有関係が消える (行の削除・メンバーを外す) 場合に備え、パスの ID から求めた
 * メンバーは処理前にも取得する。作成先・移動先などボディの ID から求めたメンバーは処理後に取得する。
 * 行を特定できないパス (ユーザー管理など) は、行を共有している全員へ通知する。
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
  // 処理前に求めたメンバー。求められなかったときは行を絞らず、共有している全員へ通知する
  const before: number[] = [];
  let broad = false;
  res.on("finish", () => {
    const userId = req.userId;
    if (userId === undefined) return;
    if (res.statusCode < 200 || res.statusCode >= 300) return;
    const clientId = req.get("X-Client-Id");
    const extra = [
      ...before,
      ...((res.locals[EXTRA_RECIPIENTS_KEY] as number[] | undefined) ?? []),
    ];
    const targets = broad
      ? null
      : changeTargetsForRequest(req.originalUrl, req.body);
    notify(userId, extra, targets, {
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
  const pathTargets = changeTargetsForRequest(req.originalUrl, undefined);
  if (
    req.userId === undefined ||
    pathTargets === null ||
    pathTargets.length === 0 ||
    !hasSubscribersOtherThan(req.userId)
  ) {
    next();
    return;
  }
  fetchTargetMemberIds(pool, pathTargets)
    .then((ids) => {
      before.push(...ids);
    })
    .catch((err: unknown) => {
      broad = true;
      const message = err instanceof Error ? err.message : String(err);
      console.error(`Failed to resolve change recipients: ${message}`);
    })
    .finally(() => next());
}
