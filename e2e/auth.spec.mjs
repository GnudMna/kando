/** 認証フロー（セッション再利用・ログアウト・再ログイン）の E2E テスト。 */
import { test, expect } from "@playwright/test";
import {
  ensureBoardVisible,
  loadAuthCredentials,
  loginWithCredentials,
  refreshSharedSession,
} from "./helpers.mjs";

test.describe("認証フロー", () => {
  // ログアウトで共有セッションが失効するため、各テスト後に保存し直す
  test.afterEach(async ({ request }) => {
    await refreshSharedSession(request);
  });

  test("セットアップ済みセッションでかんばんボードが表示される", async ({
    page,
  }) => {
    await ensureBoardVisible(page);

    await expect(page.getByRole("heading", { name: "Kando" })).toBeVisible();
    await expect(
      page.getByRole("button", { name: "行を追加", exact: true }),
    ).toBeVisible();
    await expect(page.getByLabel("ボード統計")).toBeVisible();
  });

  test("ログアウト後にログイン画面へ戻る", async ({ page }) => {
    await ensureBoardVisible(page);

    await page.getByRole("button", { name: "ログアウト" }).click();
    await expect(
      page.getByRole("button", { name: "ログイン" }),
    ).toBeVisible({ timeout: 15_000 });
  });

  test("ログアウト後に再ログインしてボードに戻れる", async ({ page }) => {
    const { username, password } = loadAuthCredentials();

    await ensureBoardVisible(page);
    await page.getByRole("button", { name: "ログアウト" }).click();
    await expect(
      page.getByRole("button", { name: "ログイン" }),
    ).toBeVisible({ timeout: 15_000 });

    await loginWithCredentials(page, username, password);

    await expect(page.getByRole("heading", { name: "Kando" })).toBeVisible();
    await expect(
      page.getByRole("button", { name: "行を追加", exact: true }),
    ).toBeVisible();
    await expect(page.getByLabel("ボード統計")).toBeVisible();
  });
});
