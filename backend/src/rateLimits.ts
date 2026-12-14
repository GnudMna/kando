// レートリミットの設定。server.ts から切り出し、単体でテストできるようにしている
import type { Express, Request } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { verifyAuthToken } from "./authToken.js";

const WINDOW_MS = 15 * 60 * 1000;
const TOO_MANY_REQUESTS = {
  error: "Too many requests, please try again later",
};

/**
 * 認証済みユーザー 1 人あたりの全 API 共通の上限(15 分間)。
 * メモ自動保存(800ms)やドラッグ操作の連続を許容する。
 * 未認証のリクエストは IP ごとに同じ上限で数える
 */
export const API_LIMIT = 3000;

/**
 * 1 ユーザー名・1 IP の組(パスワード変更は 1 ユーザー)あたりの認証失敗回数の上限(15 分間)。
 * 他人のユーザー名で失敗を重ねても、止まるのは自分の IP からのそのユーザー名だけにする
 */
export const AUTH_FAILURE_LIMIT = 10;

/**
 * 1 ユーザー名あたりの認証失敗回数の上限(15 分間。IP は問わない)。
 * IP を分散した総当たりを止める。他人のユーザー名で失敗を重ねてログインを妨げる攻撃にも
 * 多くの失敗(複数 IP が必要)を要するよう、組ごとの上限より大きくする
 */
export const AUTH_FAILURE_LIMIT_PER_USERNAME = 100;

/**
 * 1 IP あたりの認証失敗回数の上限(15 分間)。
 * 同じ NAT 内の複数人の失敗を足し合わせても止まらないよう、ユーザー名単位より大きくする。
 * ユーザー名を変えながら試す総当たりを止める
 */
export const AUTH_FAILURE_LIMIT_PER_IP = 30;

/** ユーザー名のキーに使う最大文字数(入力検証の上限に合わせる) */
const MAX_USERNAME_KEY_LENGTH = 100;

/**
 * リクエスト元の IP をキーにする。IPv6 は同一サブネットをまとめる。
 * @param req - Express リクエスト
 * @returns `ip:` から始まるキー
 */
function ipKey(req: Request): string {
  return `ip:${ipKeyGenerator(req.ip ?? "unknown")}`;
}

/**
 * 署名検証済みの JWT があればユーザー単位、なければ IP 単位のキーを返す。
 * 偽造したトークンは検証で弾かれ IP 単位に戻るため、トークンを変えて上限を逃れることはできない。
 * @param req - Express リクエスト
 * @returns `user:` または `ip:` から始まるキー
 */
async function userOrIpKey(req: Request): Promise<string> {
  const verified = await verifyAuthToken(req);
  return verified ? `user:${verified.userId}` : ipKey(req);
}

/**
 * リクエスト本文のユーザー名をキーにする。ログイン処理と同じく前後の空白は除く。
 * ユーザー名が文字列でなければ(入力検証で 400 になる)IP 単位に戻す。
 * @param req - Express リクエスト
 * @returns `name:` または `ip:` から始まるキー
 */
function usernameKey(req: Request): string {
  const username = (req.body as { username?: unknown } | undefined)?.username;
  if (typeof username !== "string") return ipKey(req);
  // 大文字小文字違いの名前でログイン対象が同じになるため、キーも小文字にそろえる
  const normalized = username
    .trim()
    .slice(0, MAX_USERNAME_KEY_LENGTH)
    .toLowerCase();
  return normalized ? `name:${normalized}` : ipKey(req);
}

/**
 * リクエスト本文のユーザー名と IP の組をキーにする。
 * @param req - Express リクエスト
 * @returns `name:` から始まるキー。ユーザー名が取れなければ IP 単位
 */
function usernameIpKey(req: Request): string {
  const key = usernameKey(req);
  return key.startsWith("name:") ? `${key}|${ipKey(req)}` : key;
}

/**
 * 失敗したリクエストだけを数えるリミッターを作る。
 * @param limit - 15 分間に許す失敗回数
 * @param keyGenerator - 数える単位を決めるキー
 * @returns Express ミドルウェア
 */
function failureLimiter(
  limit: number,
  keyGenerator: (req: Request) => string | Promise<string>,
) {
  return rateLimit({
    windowMs: WINDOW_MS,
    limit,
    skipSuccessfulRequests: true,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: TOO_MANY_REQUESTS,
    keyGenerator,
  });
}

/**
 * API のレートリミットを登録する。
 * - 全 API 共通: 15 分間に {@link API_LIMIT} リクエストまで。認証済みならユーザーごと、未認証なら IP ごと
 * - login / register: ブルートフォース対策として、失敗を IP ごとに {@link AUTH_FAILURE_LIMIT_PER_IP} 回、
 *   ユーザー名と IP の組ごとに {@link AUTH_FAILURE_LIMIT} 回、ユーザー名ごとに {@link AUTH_FAILURE_LIMIT_PER_USERNAME} 回まで(15 分間)。成功したリクエストは数えない
 * - password: 失敗を IP ごとに {@link AUTH_FAILURE_LIMIT_PER_IP} 回、ユーザーごとに {@link AUTH_FAILURE_LIMIT} 回まで
 * - status は画面を開くたびに呼ばれるため、認証専用リミッターの対象外とする
 * @param app - リミッターを登録する Express アプリ
 * @param options - `disableAuthLimit` が true の場合、認証専用リミッターを登録しない(E2E 用)
 */
export function applyRateLimits(
  app: Express,
  options: { disableAuthLimit?: boolean } = {},
): void {
  app.use(
    "/api",
    rateLimit({
      windowMs: WINDOW_MS,
      limit: API_LIMIT,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      message: TOO_MANY_REQUESTS,
      keyGenerator: userOrIpKey,
    }),
  );

  if (options.disableAuthLimit) return;

  const ipLimiter = failureLimiter(AUTH_FAILURE_LIMIT_PER_IP, ipKey);
  const usernameIpLimiter = failureLimiter(AUTH_FAILURE_LIMIT, usernameIpKey);
  const usernameLimiter = failureLimiter(
    AUTH_FAILURE_LIMIT_PER_USERNAME,
    usernameKey,
  );
  app.use("/api/auth/login", ipLimiter, usernameIpLimiter, usernameLimiter);
  app.use("/api/auth/register", ipLimiter, usernameIpLimiter, usernameLimiter);
  // 現在のパスワードの総当たりを防ぐ (失敗は 400 で数えられる)
  app.use(
    "/api/auth/password",
    ipLimiter,
    failureLimiter(AUTH_FAILURE_LIMIT, userOrIpKey),
  );
}
