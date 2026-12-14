import type { Request } from "express";
import { SignJWT } from "jose";
import { describe, expect, it, vi } from "vitest";
import { verifyAuthToken } from "../src/authToken.js";

vi.hoisted(() => {
  process.env.AUTH_SECRET = "test-auth-secret-for-token-tests";
});

/** テスト用のセッション ID。 */
const SESSION_ID = "11111111-1111-4111-8111-111111111111";

/**
 * テスト用 JWT を生成する。
 * @param userId - subject となるユーザー ID
 * @returns 署名済み JWT 文字列
 */
async function signToken(userId: number): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(String(userId))
    .setJti(SESSION_ID)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(new TextEncoder().encode("test-auth-secret-for-token-tests"));
}

/**
 * Cookie に JWT を持つ最小のリクエストを作る。
 * @param token - Cookie に入れる JWT
 * @returns リクエストの代わりに使うオブジェクト
 */
function requestWith(token: string): Request {
  return { cookies: { token }, headers: {} } as unknown as Request;
}

describe("verifyAuthToken", () => {
  it("検証結果を返す", async () => {
    const req = requestWith(await signToken(7));
    expect(await verifyAuthToken(req)).toEqual({
      userId: 7,
      sessionId: SESSION_ID,
    });
  });

  it("同じリクエストでは検証を 1 回だけ行い、同じ結果を返す", async () => {
    const req = requestWith(await signToken(7));
    const first = verifyAuthToken(req);
    const second = verifyAuthToken(req);
    expect(second).toBe(first);
    expect(await second).toEqual(await first);
  });

  it("別のリクエストはそれぞれ検証する", async () => {
    const a = requestWith(await signToken(1));
    const b = requestWith(await signToken(2));
    expect((await verifyAuthToken(a))?.userId).toBe(1);
    expect((await verifyAuthToken(b))?.userId).toBe(2);
  });

  it("不正なトークンは null を返す", async () => {
    expect(await verifyAuthToken(requestWith("invalid"))).toBeNull();
  });
});
