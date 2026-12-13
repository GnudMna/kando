import type { JWTPayload } from "jose";
import { SignJWT, jwtVerify } from "jose";
import type { CookieOptions, Request } from "express";
import { isCookieSecure } from "./productionEnv.js";

/** JWT に載せるトークン世代のクレーム名。 */
export const TOKEN_VERSION_CLAIM = "tv";

/** JWT の有効期限。 */
const TOKEN_EXPIRY = "7d";

/**
 * JWT ペイロードからトークン世代を読む。
 * 未設定や不正値は 0 とみなす。導入前に発行したトークンを既存セッションとして扱う。
 * @param payload - 検証済み JWT ペイロード
 * @returns 0 以上のトークン世代
 */
export function readTokenVersion(payload: JWTPayload): number {
  const value = payload[TOKEN_VERSION_CLAIM];
  if (typeof value === "number" && Number.isInteger(value) && value >= 0) {
    return value;
  }
  return 0;
}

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
 * ユーザー ID とトークン世代を含む JWT を署名する。
 * @param userId - JWT の subject
 * @param tokenVersion - 失効判定に使う世代
 * @returns 署名済み JWT
 */
export async function signAuthToken(
  userId: number,
  tokenVersion: number,
): Promise<string> {
  const secret = process.env.AUTH_SECRET;
  if (!secret) {
    throw new Error("AUTH_SECRET is not set");
  }
  return new SignJWT({ [TOKEN_VERSION_CLAIM]: tokenVersion })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(String(userId))
    .setIssuedAt()
    .setExpirationTime(TOKEN_EXPIRY)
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

/**
 * リクエストの JWT を取り出して署名・有効期限・subject を検証する。
 * トークン世代の照合は呼び出し側が DB で行う。
 * @param req - Express リクエスト
 * @returns 検証済みのペイロードとユーザー ID。トークンなし・不正・シークレット未設定は `null`
 */
export async function verifyAuthToken(
  req: Request,
): Promise<{ payload: JWTPayload; userId: number } | null> {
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
  return { payload, userId };
}
