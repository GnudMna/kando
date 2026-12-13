import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, apiClient } from "../api/client";

describe("apiClient.request", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("204 No Content は JSON パースせず undefined を返す", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(null, { status: 204 })),
    );

    await expect(
      apiClient.request<void>("/api/memos/1", { method: "DELETE" }),
    ).resolves.toBeUndefined();
  });

  it("200 の JSON ボディをパースして返す", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ success: true }), { status: 200 }),
        ),
    );

    await expect(apiClient.request("/api/x")).resolves.toEqual({
      success: true,
    });
  });

  it("非 2xx は status とサーバーのメッセージを持つ ApiError を投げる", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: "競合しました" }), {
          status: 409,
        }),
      ),
    );

    const err = await apiClient.request("/api/x").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 409, message: "競合しました" });
  });

  it("エラー本文が JSON でなければ `HTTP <status>` をメッセージにする", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("oops", { status: 500 })),
    );

    const err = await apiClient.request("/api/x").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 500, message: "HTTP 500" });
  });

  it("401 では onUnauthorized を呼んだうえで ApiError を投げる", async () => {
    const onUnauthorized = vi.fn();
    apiClient.setOnUnauthorized(onUnauthorized);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("{}", { status: 401 })),
    );

    await expect(apiClient.request("/api/x")).rejects.toMatchObject({
      status: 401,
    });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });
});

describe("apiClient.authRequest", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("非 2xx は status を持つ ApiError を投げ、onUnauthorized は呼ばない", async () => {
    const onUnauthorized = vi.fn();
    apiClient.setOnUnauthorized(onUnauthorized);
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ error: "認証失敗" }), { status: 401 }),
        ),
    );

    const err = await apiClient.authRequest("/api/x").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 401, message: "認証失敗" });
    expect(onUnauthorized).not.toHaveBeenCalled();
  });
});
