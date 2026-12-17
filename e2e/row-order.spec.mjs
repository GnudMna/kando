/** 行の並べ替えの E2E テスト。 */
import { test, expect } from "@playwright/test";
import { addRow, ensureBoardVisible, uniqueLabel } from "./helpers.mjs";

test.describe("行の並べ替え", () => {
  test("矢印ボタンで行を動かすと、再読み込み後も順序が保たれる", async ({
    page,
  }) => {
    await ensureBoardVisible(page);
    const first = uniqueLabel("E2E 並び1");
    const second = uniqueLabel("E2E 並び2");
    await addRow(page, first);
    await addRow(page, second);

    const order = async () =>
      (await page.locator(".board-row-title").allTextContents()).filter(
        (title) => title === first || title === second,
      );
    await expect.poll(order).toEqual([first, second]);

    const saved = page.waitForResponse(
      (res) => res.url().endsWith("/move") && res.ok(),
    );
    await page
      .getByRole("button", { name: `行「${second}」を上へ移動` })
      .click();
    await saved;
    await expect.poll(order).toEqual([second, first]);

    await page.reload();
    await expect.poll(order).toEqual([second, first]);
  });
});
