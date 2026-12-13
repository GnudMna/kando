/** ガントチャート（表示切替・バーのドラッグでの日付変更・表示期間の選択）の E2E テスト。 */
import { test, expect } from "@playwright/test";
import { ensureBoardVisible, uniqueLabel } from "./helpers.mjs";

/** ガントチャートの 1 日分の幅 (px)。`GANTT_DAY_WIDTH` と同じ値 */
const DAY_WIDTH = 28;

/**
 * 今日から `offset` 日後の日付を `YYYY-MM-DD` で返す (ブラウザと同じローカル暦)。
 * @param {number} offset - 今日からの日数
 * @returns {string} 日付文字列
 */
function dayFromToday(offset) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toLocaleDateString("sv-SE");
}

/**
 * API で行とタスク (開始日・期限・サブタスク付き) を作成する。
 * @param {import('@playwright/test').APIRequestContext} request - 認証済みの API コンテキスト
 * @param {string} rowTitle - 行タイトル
 * @param {string} taskContent - タスク本文
 * @returns {Promise<{ taskId: number }>} 作成したタスクの ID
 */
async function createScheduledTask(request, rowTitle, taskContent) {
  const rowRes = await request.post("/api/rows/with-default-columns", {
    data: { title: rowTitle, position: Date.now() },
  });
  expect(rowRes.ok()).toBeTruthy();
  const row = await rowRes.json();
  const taskRes = await request.post("/api/tasks", {
    data: {
      column_id: row.columns[0].id,
      content: taskContent,
      position: 1000,
      start_date: dayFromToday(0),
      due_date: dayFromToday(4),
      subtasks: [
        {
          content: `${taskContent}のサブ`,
          start_date: dayFromToday(1),
          due_date: dayFromToday(2),
          checklists: [],
        },
      ],
    },
  });
  expect(taskRes.ok()).toBeTruthy();
  return { taskId: (await taskRes.json()).id };
}

/**
 * ガントチャートに切り替える。
 * @param {import('@playwright/test').Page} page - 操作対象のページ
 */
async function switchToGantt(page) {
  const ganttTab = page
    .getByRole("tablist", { name: "表示モード" })
    .getByRole("button", { name: "ガント", exact: true });
  await ganttTab.click();
  await expect(ganttTab).toHaveAttribute("aria-pressed", "true");
}

test.describe("ガントチャート", () => {
  test.beforeEach(async ({ page }) => {
    await ensureBoardVisible(page);
  });

  test("タスクとサブタスクをバーで表示し、ドラッグで日付を変更できる", async ({
    page,
  }) => {
    const taskContent = uniqueLabel("E2Eガント");
    const { taskId } = await createScheduledTask(
      page.request,
      uniqueLabel("E2Eガント行"),
      taskContent,
    );
    await page.reload();
    await switchToGantt(page);

    const taskLine = page.locator(".gantt-line-task", {
      has: page.getByText(taskContent, { exact: true }),
    });
    await expect(taskLine.locator(".gantt-bar")).toBeVisible();
    await expect(
      page.getByText(`${taskContent}のサブ`, { exact: true }),
    ).toBeVisible();

    // バー全体を 2 日分右へドラッグすると、開始日と期限が 2 日ずれて保存される
    const bar = taskLine.locator(".gantt-bar");
    await bar.scrollIntoViewIfNeeded();
    const box = await bar.boundingBox();
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width / 2, y);
    await page.mouse.down();
    for (let step = 1; step <= 4; step++) {
      await page.mouse.move(
        box.x + box.width / 2 + (2 * DAY_WIDTH * step) / 4,
        y,
      );
    }
    await page.mouse.up();

    await expect
      .poll(async () => {
        const res = await page.request.get(`/api/tasks/${taskId}`);
        const task = await res.json();
        return [task.start_date, task.due_date];
      })
      .toEqual([dayFromToday(2), dayFromToday(6)]);
  });

  test("表示期間を選ぶと保存され、再読み込み後も保持される", async ({
    page,
  }) => {
    await createScheduledTask(
      page.request,
      uniqueLabel("E2Eガント期間行"),
      uniqueLabel("E2Eガント期間"),
    );
    await page.reload();
    await switchToGantt(page);

    const periods = page.getByRole("group", { name: "表示期間" });
    await periods.getByRole("button", { name: "期間指定" }).click();
    await page.getByLabel("表示開始日").fill(dayFromToday(-3));
    await page.getByLabel("表示終了日").fill(dayFromToday(10));
    await expect(
      page.locator(".gantt-scroll").first().locator(".gantt-scale-day"),
    ).toHaveCount(14);

    await page.reload();
    await switchToGantt(page);
    await expect(
      periods.getByRole("button", { name: "期間指定" }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByLabel("表示開始日")).toHaveValue(dayFromToday(-3));

    // 後続のテストに影響しないよう「すべて」に戻す
    await periods.getByRole("button", { name: "すべて" }).click();
  });
});
