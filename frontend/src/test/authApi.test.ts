// 認証 API のユニットテスト
import { afterEach, describe, expect, it, vi } from "vitest";
import { login, register } from "../api/auth";
import { apiClient, UserChangedError } from "../api/client";

describe("認証 API", () => {
  afterEach(() => {
    apiClient.setUserChanged(false);
    vi.unstubAllGlobals();
  });

  const save = () => apiClient.request("/api/tasks/1", { method: "PUT" });

  it.each([
    ["ログイン", login],
    ["登録", register],
  ])(
    "%sに成功すると、利用者の切り替えによる更新の停止を解除する",
    async (_, auth) => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => new Response("{}", { status: 200 })),
      );
      apiClient.setUserChanged(true);

      await auth("alice", "password");

      await expect(save()).resolves.toEqual({});
    },
  );

  it.each([
    ["ログイン", login],
    ["登録", register],
  ])("%sに失敗した場合は、更新を止めたままにする", async (_, auth) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 401 })),
    );
    apiClient.setUserChanged(true);

    await expect(auth("alice", "wrong")).rejects.toThrow();

    await expect(save()).rejects.toThrow(UserChangedError);
  });
});
