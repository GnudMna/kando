// ユーザー管理 API クライアントのユニットテスト
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as users from "../api/users";
import { createFetchMock, respondWithJson } from "./testUtils";

describe("usersApi", () => {
  const fetchMock = createFetchMock();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    ["fetchMe", () => users.fetchMe(), "GET", "/api/auth/me", undefined],
    [
      "changePassword",
      () => users.changePassword("old", "new"),
      "PUT",
      "/api/auth/password",
      { current_password: "old", new_password: "new" },
    ],
    ["fetchUsers", () => users.fetchUsers(), "GET", "/api/users", undefined],
    [
      "fetchAdminUsers",
      () => users.fetchAdminUsers(),
      "GET",
      "/api/admin/users",
      undefined,
    ],
    [
      "createUser",
      () => users.createUser("bob", "pw", true),
      "POST",
      "/api/admin/users",
      { username: "bob", password: "pw", is_admin: true },
    ],
    [
      "resetUserPassword",
      () => users.resetUserPassword(2, "pw"),
      "PUT",
      "/api/admin/users/2/password",
      { password: "pw" },
    ],
    [
      "setUserAdmin",
      () => users.setUserAdmin(2, false),
      "PUT",
      "/api/admin/users/2/admin",
      { is_admin: false },
    ],
    [
      "deleteUser",
      () => users.deleteUser(2),
      "DELETE",
      "/api/admin/users/2",
      undefined,
    ],
  ])("%s は %s %s を呼ぶ", async (_name, call, method, url, body) => {
    respondWithJson(fetchMock, {});

    await call();

    const [calledUrl, init] = fetchMock.mock.calls[0];
    expect(calledUrl).toBe(url);
    expect(init?.method ?? "GET").toBe(method);
    expect(init?.body ? JSON.parse(init.body as string) : undefined).toEqual(
      body,
    );
    expect(init?.credentials).toBe("include");
  });
});
