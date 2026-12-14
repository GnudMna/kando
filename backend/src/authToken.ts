import type { JWTPayload } from "jose";
import { SignJWT, jwtVerify } from "jose";
import type { CookieOptions, Request } from "express";
import { isCookieSecure } from "./productionEnv.js";

/** セッション ID(UUID)の形式。DB の UUID 型へ不正値を渡さないための事前検証。 */
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** JWT・認証 Cookie・セッション行の `expires_at` に共通する有効期間(ms)。 */
export const TOKEN_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000;

/** 残り期限がこの値を下回ったリクエストで、セッションと Cookie を `TOKEN_EXPIRY_MS` へ延長する。 */
export const TOKEN_RENEW_THRESHOLD_MS = TOKEN_EXPIRY_MS / 2;

/** セッション作成からこの期間を過ぎると、利用中でも延長せず再ログインを求める。 */
export const SESSION_MAX_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

/** 1 ユーザーが同時に持てるセッション数。超えると古いものから削除する。 */
export const MAX_SESSIONS_PER_USER = 10;

/**
 * 認証 Cookie の属性を返す。
 * @param maxAge - 設定時のみ付与する有効期限(ms)。削除時は省略する
 * @returns Express の Cookie オプション
 */
export function authCookieOptions(maxAge?: number): CookieOptions {
  return {
    httpOnly: true,
    secure: isCookieSecure(process.env),
    sameSite: "lax",
    path: "/",
    ...(maxAge === undefined ? {} : { maxAge }),
  };
}

/**
 * ユーザー ID とセッション ID(jti)を含む JWT を署名する。
 * @param userId - JWT の subject
 * @param sessionId - 端末ごとのセッション ID。失効判定に使う
 * @returns 署名済み JWT
 */
export async function signAuthToken(
  userId: number,
  sessionId: string,
): Promise<string> {
  const secret = process.env.AUTH_SECRET;
  if (!secret) {
    throw new Error("AUTH_SECRET is not set");
  }
  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(String(userId))
    .setJti(sessionId)
    .setIssuedAt()
    .setExpirationTime(new Date(Date.now() + TOKEN_EXPIRY_MS))
    .sign(new TextEncoder().encode(secret));
}

/**
 * JWT 署名用シークレットが設定されているかを返す。
 * 環境変数はモジュール読み込み時ではなく呼び出し時に読む。
 * @returns 設定されていれば `true`
 */
export function isAuthConfigured(): boolean {
  return Boolean(process.env.AUTH_SECRET);
}

/**
 * リクエストから JWT を取り出す。`token` Cookie を優先し、なければ Bearer ヘッダーを使う。
 * @param req - Express リクエスト
 * @returns トークン文字列。見つからなければ `undefined`
 */
function extractAuthToken(req: Request): string | undefined {
  const cookieToken = req.cookies?.token as string | undefined;
  const authHeader = req.headers.authorization;
  return (
    cookieToken ??
    (authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined)
  );
}

type VerifiedToken = { userId: number; sessionId: string } | null;

/**
 * リクエストごとの検証結果。レートリミットと authenticate で JWT 検証を 1 回にする。
 * 最初に呼んだ時点の Cookie / ヘッダーで決まるため、`cookieParser` より前に呼んではいけない
 * (server.ts は cookieParser → レートリミット → authenticate の順)
 */
const verifiedByRequest = new WeakMap<Request, Promise<VerifiedToken>>();

/**
 * リクエストの JWT を取り出して署名・有効期限・subject を検証する。
 * 結果はリクエストごとに保持し、同じリクエストでの再呼び出しは検証をやり直さない。
 * セッションの有効性は呼び出し側が DB で照合する。
 * @param req - Express リクエスト
 * @returns 検証済みのユーザー ID とセッション ID。トークンなし・不正・シークレット未設定は `null`
 */
export function verifyAuthToken(req: Request): Promise<VerifiedToken> {
  let result = verifiedByRequest.get(req);
  if (!result) {
    result = verifyAuthTokenUncached(req);
    verifiedByRequest.set(req, result);
  }
  return result;
}

async function verifyAuthTokenUncached(req: Request): Promise<VerifiedToken> {
  const secret = process.env.AUTH_SECRET;
  const token = extractAuthToken(req);
  if (!secret || !token) return null;

  let payload: JWTPayload;
  try {
    ({ payload } = await jwtVerify(token, new TextEncoder().encode(secret)));
  } catch {
    return null;
  }
  const userId = Number(payload.sub);
  if (!Number.isFinite(userId) || userId <= 0) return null;
  // jti を持たないトークン(セッション導入前に発行したもの)は無効として扱う
  if (typeof payload.jti !== "string" || !UUID_PATTERN.test(payload.jti)) {
    return null;
  }
  return { userId, sessionId: payload.jti };
}
