/** メモ帳の作成・編集・永続化の E2E テスト。 */
import { test, expect } from "@playwright/test";
import {
  closeMemoPanel,
  createNewMemo,
  editMemoDraft,
  ensureBoardVisible,
  memoDialog,
  openMemoPanel,
  selectMemoFromList,
  uniqueLabel,
} from "./helpers.mjs";

test.describe("メモ帳", () => {
  test.beforeEach(async ({ page }) => {
    await ensureBoardVisible(page);
  });

  test("メモを作成・編集して一覧に反映される", async ({ page }) => {
    const memoTitle = uniqueLabel("E2Eメモ");
    const memoContent = uniqueLabel("E2Eメモ本文");

    await openMemoPanel(page);
    await createNewMemo(page);
    await editMemoDraft(page, { title: memoTitle, content: memoContent });

    await expect(memoDialog(page).getByLabel("メモ内容")).toHaveValue(
      memoContent,
    );
  });

  test("メモ帳を閉じて再度開いても内容が保持される", async ({ page }) => {
    const memoTitle = uniqueLabel("E2E永続メモ");
    const memoContent = uniqueLabel("E2E永続本文");

    await openMemoPanel(page);
    await createNewMemo(page);
    await editMemoDraft(page, { title: memoTitle, content: memoContent });
    await closeMemoPanel(page);

    await openMemoPanel(page);
    await selectMemoFromList(page, memoTitle);

    await expect(memoDialog(page).getByLabel("メモ内容")).toHaveValue(
      memoContent,
    );
  });

  test("メモを削除すると一覧から消えエラーが表示されない", async ({ page }) => {
    const memoTitle = uniqueLabel("E2E削除メモ");

    await openMemoPanel(page);
    await createNewMemo(page);
    await editMemoDraft(page, {
      title: memoTitle,
      content: uniqueLabel("E2E削除本文"),
    });

    const dialog = memoDialog(page);
    const deleted = page.waitForResponse(
      (response) =>
        /\/api\/memos\/\d+$/.test(response.url()) &&
        response.request().method() === "DELETE",
    );
    await dialog
      .getByRole("button", { name: `「${memoTitle}」を削除` })
      .click();
    await page.getByRole("button", { name: "削除する" }).click();
    expect((await deleted).status()).toBe(204);

    await expect(
      dialog
        .getByRole("list", { name: "メモ一覧" })
        .getByText(memoTitle, { exact: true }),
    ).toHaveCount(0);
    await expect(dialog.getByRole("alert")).toHaveCount(0);
  });
});
