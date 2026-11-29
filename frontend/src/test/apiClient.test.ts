import { afterEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "../api/client";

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
});
