import { describe, expect, it } from "vitest";
import type { RowSummary } from "@kando/types";
import {
  applyFetchedRows,
  applyRowSummaries,
  buildBoardCache,
  keepLoadedTaskDetails,
} from "../hooks/useBoard/boardRefresh";
import type { Row, Task } from "../types";
import { baseTask } from "./testUtils";

/**
 * id だけを変えた空の行を作る。
 * @param id - 行 ID
 * @returns 行
 */
const makeRow = (id: number): Row => ({
  id,
  title: `行${id}`,
  position: id * 1000,
  user_id: 1,
  owner_username: "alice",
  member_count: 0,
  permission: "edit",
  columns: [],
});

/**
 * 1 タスクだけを持つ行を作る。
 * @param task - タスク
 * @returns 行
 */
const rowWithTask = (task: Task): Row => ({
  id: 1,
  title: "行1",
  position: 1000,
  user_id: 1,
  owner_username: "alice",
  member_count: 0,
  permission: "edit",
  columns: [
    { id: 10, row_id: 1, title: "カラム", position: 1000, tasks: [task] },
  ],
});

/**
 * 目次を作る。
 * @param id - 行 ID
 * @param title - タイトル
 * @returns 行の目次
 */
const summary = (id: number, title = `行${id}`): RowSummary => ({
  id,
  title,
  position: id * 1000,
  user_id: 1,
  owner_username: "alice",
  member_count: 0,
  permission: "edit",
  column_count: 1,
  task_count: 2,
});

const loadedRow = (id: number): Row => ({
  ...makeRow(id),
  columns: [
    { id: id * 10, row_id: id, title: "カラム", position: 1000, tasks: [] },
  ],
});

describe("buildBoardCache", () => {
  it("中身の無い行は未取得の枠にし、目次に無い行は捨てる", () => {
    const cache = buildBoardCache(
      [summary(1), summary(2)],
      [loadedRow(1), loadedRow(9)],
    );

    expect(cache.rows).toEqual([loadedRow(1), makeRow(2)]);
    expect(cache.pending).toEqual({ 2: "unloaded" });
    expect(cache.counts[2]).toEqual({ column_count: 1, task_count: 2 });
  });
});

describe("applyRowSummaries", () => {
  it("所有者と共有人数の変化を取得済みの行へ反映する", () => {
    const cache = buildBoardCache([summary(1)], [loadedRow(1)]);

    const next = applyRowSummaries(cache, [
      { ...summary(1), user_id: 2, owner_username: "bob", member_count: 3 },
    ]);

    expect(next.rows[0]).toMatchObject({
      user_id: 2,
      owner_username: "bob",
      member_count: 3,
      permission: "edit",
    });
    expect(next.rows[0].columns).toEqual(loadedRow(1).columns);
  });

  it("目次に合わせて並べ替え・追加・削除し、取得済みの行を古いとする", () => {
    const cache = buildBoardCache(
      [summary(1), summary(2), summary(3)],
      [loadedRow(1), loadedRow(3)],
    );

    const next = applyRowSummaries(cache, [
      summary(3, "名前変更"),
      summary(1),
      summary(4),
    ]);

    expect(next.rows.map((r) => r.id)).toEqual([3, 1, 4]);
    expect(next.rows[0].title).toBe("名前変更");
    expect(next.rows[0].columns).toEqual(loadedRow(3).columns);
    expect(next.rows[2]).toEqual(makeRow(4));
    expect(next.pending).toEqual({ 3: "stale", 1: "stale", 4: "unloaded" });
  });

  it("未取得の行は未取得のままにする", () => {
    const cache = buildBoardCache([summary(1)], []);

    expect(applyRowSummaries(cache, [summary(1)]).pending).toEqual({
      1: "unloaded",
    });
  });
});

describe("applyFetchedRows", () => {
  it("取得した行を差し替え、返らなかった行は取り除く", () => {
    const cache = buildBoardCache([summary(1), summary(2), summary(3)], []);

    const next = applyFetchedRows(cache, [1, 2], [loadedRow(1)]);

    expect(next.rows).toEqual([loadedRow(1), makeRow(3)]);
    expect(next.pending).toEqual({ 3: "unloaded" });
  });

  it("古い行は revision が同じタスクの読み込み済みの子要素を引き継ぐ", () => {
    const comment = {
      id: 5,
      task_id: 1,
      content: "コメント",
      created_at: "2026-01-01T00:00:00.000Z",
    } as Task["comments"][number];
    const cache = applyRowSummaries(
      buildBoardCache(
        [summary(1)],
        [rowWithTask({ ...baseTask, comments: [comment] })],
      ),
      [summary(1)],
    );

    const next = applyFetchedRows(
      cache,
      [1],
      [rowWithTask({ ...baseTask, comment_count: 1 })],
    );

    expect(next.rows[0].columns[0].tasks[0].comments).toEqual([comment]);
    expect(next.pending).toEqual({});
  });
});

describe("keepLoadedTaskDetails", () => {
  const comment = {
    id: 5,
    task_id: 1,
    content: "コメント",
    created_at: "2026-01-01T00:00:00.000Z",
  };
  const detailed: Task = {
    ...baseTask,
    comments: [comment] as Task["comments"],
  };
  const summary: Task = { ...baseTask, content: "変更後", comment_count: 1 };

  it("revision が同じタスクには読み込み済みの子要素を引き継ぐ", () => {
    const [row] = keepLoadedTaskDetails(
      [rowWithTask(detailed)],
      [rowWithTask(summary)],
    );
    const task = row.columns[0].tasks[0];

    expect(task.content).toBe("変更後");
    expect(task.comments).toEqual([comment]);
  });

  it("revision が変わったタスクはサマリーのままにする", () => {
    const [row] = keepLoadedTaskDetails(
      [rowWithTask(detailed)],
      [rowWithTask({ ...summary, revision: 2 })],
    );

    expect(row.columns[0].tasks[0].comments).toEqual([]);
  });
});
