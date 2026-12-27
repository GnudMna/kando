import { describe, expect, it } from "vitest";
import {
  buildListEntries,
  DEFAULT_LIST_SORT,
  parseListSort,
  toggleListSort,
  type ListSort,
} from "../utils/listSort";
import type { Column, Task } from "../types";
import { baseTask, sampleBoardRows } from "./testUtils";

const task = (id: number, overrides: Partial<Task>): Task => ({
  ...baseTask,
  id,
  ...overrides,
});

const columns: Column[] = [
  {
    ...sampleBoardRows[0].columns[0],
    id: 10,
    title: "未着手",
    tasks: [
      task(1, { content: "項目 10", due_date: null }),
      task(2, { content: "項目 2", due_date: "2026-06-10" }),
    ],
  },
  {
    ...sampleBoardRows[0].columns[0],
    id: 11,
    title: "完了",
    tasks: [
      task(3, { content: "あ", due_date: "2026-05-01", completed: true }),
      task(4, { content: "項目 1", due_date: "2026-06-01" }),
    ],
  },
];

const sortedIds = (key: ListSort["key"], direction: ListSort["direction"]) =>
  buildListEntries(columns, { key, direction }).map((entry) => entry.task.id);

describe("buildListEntries", () => {
  it("既定ではステータスの順・カードの順に並べ、ステータスを添える", () => {
    const entries = buildListEntries(columns, DEFAULT_LIST_SORT);
    expect(entries.map((e) => [e.task.id, e.columnId, e.status])).toEqual([
      [1, 10, "未着手"],
      [2, 10, "未着手"],
      [3, 11, "完了"],
      [4, 11, "完了"],
    ]);
  });

  it("ステータスの降順でも、同じステータスの中のカードの順は変えない", () => {
    expect(sortedIds("status", "desc")).toEqual([3, 4, 1, 2]);
  });

  it("タスク名の数字は値の大きさで比べる", () => {
    expect(sortedIds("title", "asc")).toEqual([3, 4, 2, 1]);
  });

  it("期限順では昇順・降順とも、期限なしと完了済みを後ろに置く", () => {
    expect(sortedIds("due", "asc")).toEqual([4, 2, 1, 3]);
    expect(sortedIds("due", "desc")).toEqual([2, 4, 1, 3]);
  });

  it("元の配列を変更しない", () => {
    const before = structuredClone(columns);
    sortedIds("due", "desc");
    sortedIds("status", "desc");
    expect(columns).toEqual(before);
  });
});

describe("toggleListSort", () => {
  it("同じ列なら向きを入れ替え、別の列なら昇順から始める", () => {
    const asc = toggleListSort(DEFAULT_LIST_SORT, "due");
    expect(asc).toEqual({ key: "due", direction: "asc" });
    const desc = toggleListSort(asc, "due");
    expect(desc).toEqual({ key: "due", direction: "desc" });
    expect(toggleListSort(desc, "title")).toEqual({
      key: "title",
      direction: "asc",
    });
  });
});

describe("parseListSort", () => {
  it("保存した並び順を読み込む", () => {
    const sort: ListSort = { key: "due", direction: "desc" };
    expect(parseListSort(JSON.stringify(sort))).toEqual(sort);
  });

  it.each([null, "", "null", "{", '{"key":"x","direction":"asc"}'])(
    "壊れた値 %s は既定の並び順に戻す",
    (stored) => {
      expect(parseListSort(stored)).toEqual(DEFAULT_LIST_SORT);
    },
  );
});
