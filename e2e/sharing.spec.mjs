/** 複数ユーザー (管理者によるユーザー作成・行の共有・共有相手への反映) の E2E テスト。 */
import { test, expect } from "@playwright/test";
import {
  addRow,
  addTaskInRow,
  ensureBoardVisible,
  loginWithCredentials,
  rowByTitle,
  uniqueLabel,
} from "./helpers.mjs";

test.describe("複数ユーザーと行の共有", () => {
  /** 共有相手としてログインする 2 つ目のブラウザ (Cookie を持たない別のコンテキスト) */
  let memberContext;
  let member;

  test.afterEach(async () => {
    await memberContext?.close();
  });

  test("管理者が作ったユーザーと行を共有し、互いの変更が反映される", async ({
    browser,
    page,
  }) => {
    // セットアップで登録した最初のユーザーは管理者
    await ensureBoardVisible(page);
    const username = uniqueLabel("e2e_member");
    const password = "e2e_member_password";

    await page.getByRole("button", { name: "ユーザー管理を開く" }).click();
    const adminDialog = page.getByRole("dialog", { name: "ユーザー管理" });
    await adminDialog.getByLabel("ユーザー名").fill(username);
    await adminDialog.getByLabel("初期パスワード").fill(password);
    await adminDialog
      .getByRole("button", { name: "作成", exact: true })
      .click();
    await expect(
      adminDialog.getByText(`「${username}」を作成しました`),
    ).toBeVisible();
    await adminDialog.getByRole("button", { name: "閉じる" }).click();

    const rowTitle = uniqueLabel("E2E共有行");
    await addRow(page, rowTitle);
    await rowByTitle(page, rowTitle)
      .getByRole("button", { name: `行「${rowTitle}」の共有` })
      .click();
    const shareDialog = page.getByRole("dialog", {
      name: `「${rowTitle}」の共有`,
    });
    await shareDialog.getByLabel("メンバーを追加").selectOption(username);
    await shareDialog
      .getByRole("button", { name: "追加", exact: true })
      .click();
    await expect(
      shareDialog.getByRole("button", {
        name: `「${username}」を共有から外す`,
      }),
    ).toBeVisible();
    // 追加した直後は閲覧だけのため、編集できるようにする
    const permission = shareDialog.getByRole("combobox", {
      name: `「${username}」の権限`,
    });
    await expect(permission).toHaveValue("view");
    await permission.selectOption("edit");
    await expect(permission).toHaveValue("edit");
    await expect(permission).toBeEnabled();
    await shareDialog.getByRole("button", { name: "閉じる" }).click();
    await expect(
      rowByTitle(page, rowTitle).getByRole("button", {
        name: `行「${rowTitle}」の共有`,
      }),
    ).toHaveText(/共有中 2人/);

    // 共有されたユーザーでログインすると、行が所有者名付きで表示される
    memberContext = await browser.newContext({
      storageState: { cookies: [], origins: [] },
    });
    member = await memberContext.newPage();
    await member.goto("/");
    await loginWithCredentials(member, username, password);
    const memberRow = rowByTitle(member, rowTitle);
    await member.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await memberRow.scrollIntoViewIfNeeded();
    await expect(memberRow.getByText("さんから共有")).toBeVisible({
      timeout: 15_000,
    });
    // 名前の変更と削除は所有者だけ
    await expect(
      memberRow.getByRole("button", { name: `行「${rowTitle}」を削除` }),
    ).toHaveCount(0);

    // メンバーが追加したタスクが、所有者の画面に再読み込みせずに表示される
    await addTaskInRow(member, rowTitle);
    await expect(
      rowByTitle(page, rowTitle).getByRole("button", {
        name: "タスク「新しいタスク」を編集",
        exact: true,
      }),
    ).toBeVisible({ timeout: 10_000 });

    // メンバーが共有から抜けると、その行はメンバーのボードから消える
    await memberRow
      .getByRole("button", { name: `行「${rowTitle}」の共有` })
      .click();
    await member.getByRole("button", { name: "共有から抜ける" }).click();
    await member.getByRole("button", { name: "抜ける", exact: true }).click();
    await expect(rowByTitle(member, rowTitle)).toHaveCount(0);
  });
});
