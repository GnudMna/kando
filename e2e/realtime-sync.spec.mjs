/** 複数のブラウザで開いたときに、ほかのブラウザの変更が反映されることの E2E テスト。 */
import { test, expect } from "@playwright/test";
import {
  addRow,
  addTaskInRow,
  authFile,
  createNewMemo,
  editMemoDraft,
  ensureBoardVisible,
  memoDialog,
  openMemoPanel,
  rowByTitle,
  uniqueLabel,
} from "./helpers.mjs";

test.describe("複数ブラウザの同期", () => {
  /** 2 つ目のブラウザ (別のコンテキスト。同じユーザーでログイン済み) */
  let otherContext;
  let other;

  test.beforeEach(async ({ browser, page }) => {
    await ensureBoardVisible(page);
    otherContext = await browser.newContext({ storageState: authFile });
    other = await otherContext.newPage();
  });

  test.afterEach(async () => {
    await otherContext?.close();
  });

  test("ほかのブラウザで追加したタスクが再読み込みせずに表示される", async ({
    page,
  }) => {
    const rowTitle = uniqueLabel("E2E同期行");
    await addRow(page, rowTitle);

    await ensureBoardVisible(other);
    const otherRowButton = other.getByRole("button", {
      name: rowTitle,
      exact: true,
    });
    await other.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await otherRowButton.scrollIntoViewIfNeeded();
    await expect(otherRowButton).toBeVisible({ timeout: 15_000 });

    await addTaskInRow(page, rowTitle);

    await expect(
      rowByTitle(other, rowTitle).getByRole("button", {
        name: "タスク「新しいタスク」を編集",
        exact: true,
      }),
    ).toBeVisible({ timeout: 10_000 });
  });

  test("ほかのブラウザで作成したメモがメモ帳に表示される", async ({ page }) => {
    const memoTitle = uniqueLabel("E2E同期メモ");
    await ensureBoardVisible(other);
    await openMemoPanel(other);

    await openMemoPanel(page);
    await createNewMemo(page);
    await editMemoDraft(page, {
      title: memoTitle,
      content: uniqueLabel("E2E同期本文"),
    });

    await expect(
      memoDialog(other)
        .getByRole("list", { name: "メモ一覧" })
        .getByText(memoTitle, { exact: true }),
    ).toBeVisible({ timeout: 10_000 });
  });
});
