import { describe, expect, it } from "vitest";
import type { Row, Task } from "../types";
import {
  buildGanttScale,
  computeGanttRange,
  dateToUtcMs,
  formatGanttPeriod,
  getGanttBar,
  getSubtaskSchedule,
  isGanttOverdue,
  MAX_GANTT_PERIOD_DAYS,
  parseGanttPeriod,
  rangeToDates,
  resolveGanttRange,
  shiftGanttDates,
  validateGanttPeriod,
  weekdayOffset,
  todayUtcMs,
} from "../utils/gantt";
import { baseTask, sampleBoardRows, taskWithSubtasks } from "./testUtils";

const DAY_MS = 24 * 60 * 60 * 1000;
// 2026-12-16 (水)
const today = Date.UTC(2026, 11, 16);

/** 1 行目の先頭カラムにタスクを置いた行データを作る。 */
const rowsWith = (...tasks: Task[]): Row[] => {
  const rows = structuredClone(sampleBoardRows);
  rows[0].columns[0].tasks = tasks;
  return rows;
};

describe("todayUtcMs", () => {
  it("ローカル暦の日付を UTC 0 時で返す", () => {
    expect(todayUtcMs(new Date(2026, 11, 16, 23, 59))).toBe(today);
  });
});

describe("computeGanttRange", () => {
  it("日付が無ければ今日を含み、開始日を月曜日にそろえる", () => {
    const range = computeGanttRange(rowsWith(baseTask), today);

    expect(new Date(range.startMs).getUTCDay()).toBe(1);
    expect(range.startMs).toBeLessThanOrEqual(today - 7 * DAY_MS);
    expect(range.startMs + (range.days - 1) * DAY_MS).toBe(today + 21 * DAY_MS);
  });

  it("タスクとサブタスクの日付を含める", () => {
    const task: Task = {
      ...baseTask,
      start_date: "2026-10-01",
      subtask_schedule: [
        {
          id: 1,
          content: "サブ",
          start_date: null,
          due_date: "2027-03-01",
          completed: false,
        },
      ],
    };
    const range = computeGanttRange(rowsWith(task), today);

    expect(range.startMs).toBeLessThanOrEqual(Date.UTC(2026, 9, 1));
    expect(range.startMs + (range.days - 1) * DAY_MS).toBe(
      Date.UTC(2027, 2, 1) + 21 * DAY_MS,
    );
  });
});

describe("computeGanttRange (上限を超える日付)", () => {
  const endOf = (range: { startMs: number; days: number }) =>
    range.startMs + (range.days - 1) * DAY_MS;

  it.each([
    ["遠い未来", { due_date: "9999-12-31" }],
    ["遠い過去", { due_date: "1000-01-01" }],
    ["両側", { start_date: "1000-01-01", due_date: "9999-12-31" }],
  ])("%sの日付があっても最大日数に収め、今日を含む", (_, dates) => {
    const range = computeGanttRange(rowsWith({ ...baseTask, ...dates }), today);

    expect(range.truncated).toBe(true);
    expect(range.days).toBe(MAX_GANTT_PERIOD_DAYS);
    expect(new Date(range.startMs).getUTCDay()).toBe(1);
    expect(range.startMs).toBeLessThanOrEqual(today);
    expect(endOf(range)).toBeGreaterThanOrEqual(today);
  });

  it("余白を除けば全部の日付が入るなら、絞った扱いにしない", () => {
    const range = computeGanttRange(
      rowsWith({
        ...baseTask,
        start_date: "2026-12-16",
        due_date: "2029-11-20",
      }),
      today,
    );

    expect(range.truncated).toBeUndefined();
    expect(range.days).toBeLessThanOrEqual(MAX_GANTT_PERIOD_DAYS);
    expect(range.startMs).toBeLessThanOrEqual(today);
    expect(endOf(range)).toBeGreaterThanOrEqual(Date.UTC(2029, 10, 20));
  });

  it("先の日付が遠ければ、過去は約 1 年分を残す", () => {
    const range = computeGanttRange(
      rowsWith(
        { ...baseTask, start_date: "2020-01-01" },
        { ...baseTask, id: 2, due_date: "9999-12-31" },
      ),
      today,
    );

    expect(range.startMs).toBeLessThanOrEqual(today - 365 * DAY_MS);
    expect(range.startMs).toBeGreaterThan(today - 372 * DAY_MS);
  });

  it("過去だけが遠ければ、先の日付を残して過去側を切る", () => {
    const range = computeGanttRange(
      rowsWith(
        { ...baseTask, start_date: "2000-01-01" },
        { ...baseTask, id: 2, due_date: "2027-02-01" },
      ),
      today,
    );

    // 月曜日にそろえる分、末尾の余白は最大 6 日短くなる
    expect(endOf(range)).toBeGreaterThanOrEqual(Date.UTC(2027, 1, 1));
  });
});

describe("getGanttBar", () => {
  const range = { startMs: Date.UTC(2026, 11, 14), days: 30 };

  it("開始日と期限日があれば期間のバーにする", () => {
    expect(getGanttBar(range, "2026-12-15", "2026-12-18")).toEqual({
      kind: "range",
      start: 1,
      end: 4,
    });
  });

  it("期限日だけならマイルストーン、開始日だけなら終わりの無いバーにする", () => {
    expect(getGanttBar(range, null, "2026-12-20")).toEqual({
      kind: "milestone",
      at: 6,
    });
    expect(getGanttBar(range, "2026-12-14", null)).toEqual({
      kind: "open",
      start: 0,
    });
  });

  it("どちらも無ければ null を返す", () => {
    expect(getGanttBar(range, null, undefined)).toBeNull();
  });
});

describe("getSubtaskSchedule", () => {
  it("読み込み済みのサブタスクがあればそれを使う", () => {
    const task: Task = {
      ...taskWithSubtasks,
      subtask_schedule: [],
    };
    expect(getSubtaskSchedule(task)).toBe(task.subtasks);
  });

  it("サマリーではサーバーが返した日程を使う", () => {
    const schedule = [
      {
        id: 9,
        content: "サブ",
        start_date: "2026-12-01",
        due_date: null,
        completed: false,
      },
    ];
    expect(
      getSubtaskSchedule({ ...baseTask, subtask_schedule: schedule }),
    ).toBe(schedule);
    expect(getSubtaskSchedule(baseTask)).toEqual([]);
  });
});

describe("isGanttOverdue", () => {
  it("期限を過ぎた未完了の項目だけを期限切れにする", () => {
    expect(isGanttOverdue("2026-12-15", false, today)).toBe(true);
    expect(isGanttOverdue("2026-12-16", false, today)).toBe(false);
    expect(isGanttOverdue("2026-12-15", true, today)).toBe(false);
    expect(isGanttOverdue(null, false, today)).toBe(false);
  });
});

describe("buildGanttScale", () => {
  it("月の変わり目で見出しを分け、土日を印付けする", () => {
    const { months, days } = buildGanttScale({
      startMs: Date.UTC(2026, 11, 28),
      days: 7,
    });

    expect(months).toEqual([
      { key: "2026-11", label: "2026年12月", start: 0, days: 4 },
      { key: "2027-0", label: "2027年1月", start: 4, days: 3 },
    ]);
    expect(days.map((d) => d.date)).toEqual([28, 29, 30, 31, 1, 2, 3]);
    expect(days.filter((d) => d.weekend).map((d) => d.date)).toEqual([2, 3]);
  });
});

describe("formatGanttPeriod / dateToUtcMs", () => {
  it("設定されている日付に応じて期間を表示する", () => {
    expect(formatGanttPeriod("2026-12-01", "2026-12-10")).toBe("12/1 – 12/10");
    expect(formatGanttPeriod(null, "2026-12-10")).toBe("期限 12/10");
    expect(formatGanttPeriod("2026-12-01", null)).toBe("12/1 –");
    expect(formatGanttPeriod(null, null)).toBe("日付なし");
  });

  it("不正な日付は null にする", () => {
    expect(dateToUtcMs("2026-02-30")).toBeNull();
    expect(dateToUtcMs("2026-12-01")).toBe(Date.UTC(2026, 11, 1));
  });
});

describe("shiftGanttDates", () => {
  const dates = { start_date: "2026-12-30", due_date: "2027-01-02" };

  it("全体の移動では開始日と期限日を同じ日数ずらす (月・年をまたぐ)", () => {
    expect(shiftGanttDates(dates, "move", 3)).toEqual({
      start_date: "2027-01-02",
      due_date: "2027-01-05",
    });
    expect(
      shiftGanttDates({ start_date: null, due_date: "2026-12-01" }, "move", -1),
    ).toEqual({ start_date: null, due_date: "2026-11-30" });
  });

  it("端の操作では片方だけを変え、開始日が期限日を越えないようにする", () => {
    expect(shiftGanttDates(dates, "start", 1)).toEqual({
      start_date: "2026-12-31",
      due_date: "2027-01-02",
    });
    expect(shiftGanttDates(dates, "start", 10)).toEqual({
      start_date: "2027-01-02",
      due_date: "2027-01-02",
    });
    expect(shiftGanttDates(dates, "end", -10)).toEqual({
      start_date: "2026-12-30",
      due_date: "2026-12-30",
    });
  });
});

describe("resolveGanttRange", () => {
  it("今月・3か月・半年は今月 1 日から月単位で表示する", () => {
    const rows = rowsWith(baseTask);
    expect(
      rangeToDates(resolveGanttRange({ mode: "month" }, rows, today)),
    ).toEqual({
      from: "2026-12-01",
      to: "2026-12-31",
    });
    expect(
      rangeToDates(resolveGanttRange({ mode: "quarter" }, rows, today)),
    ).toEqual({ from: "2026-12-01", to: "2027-02-28" });
    expect(
      rangeToDates(resolveGanttRange({ mode: "half" }, rows, today)),
    ).toEqual({
      from: "2026-12-01",
      to: "2027-05-31",
    });
  });

  it("期間指定は指定した日付どおりに表示し、すべては自動で求める", () => {
    const rows = rowsWith(baseTask);
    expect(
      rangeToDates(
        resolveGanttRange(
          { mode: "custom", from: "2026-11-05", to: "2026-11-20" },
          rows,
          today,
        ),
      ),
    ).toEqual({ from: "2026-11-05", to: "2026-11-20" });
    expect(resolveGanttRange({ mode: "all" }, rows, today)).toEqual(
      computeGanttRange(rows, today),
    );
  });

  it("表示開始日の曜日から土日の網掛けの位置を求める", () => {
    // 2026-12-01 は火曜日
    expect(weekdayOffset({ startMs: Date.UTC(2026, 11, 1), days: 1 })).toBe(1);
    expect(weekdayOffset({ startMs: Date.UTC(2026, 10, 30), days: 1 })).toBe(0);
  });
});

describe("validateGanttPeriod / parseGanttPeriod", () => {
  it("未入力・逆転・長すぎる期間を拒否する", () => {
    expect(validateGanttPeriod("", "2026-12-01")).toBe(
      "開始日と終了日を入力してください",
    );
    expect(validateGanttPeriod("2026-12-02", "2026-12-01")).toBe(
      "終了日は開始日以降にしてください",
    );
    expect(validateGanttPeriod("2026-01-01", "2029-12-31")).toBe(
      "表示できる期間は最大 3 年です",
    );
    expect(validateGanttPeriod("2026-12-01", "2026-12-01")).toBeNull();
  });

  it("保存値を読み込み、壊れた値は「すべて」に戻す", () => {
    expect(parseGanttPeriod('{"mode":"quarter"}')).toEqual({ mode: "quarter" });
    expect(
      parseGanttPeriod(
        '{"mode":"custom","from":"2026-12-01","to":"2026-12-31"}',
      ),
    ).toEqual({ mode: "custom", from: "2026-12-01", to: "2026-12-31" });
    expect(
      parseGanttPeriod(
        '{"mode":"custom","from":"2026-12-31","to":"2026-12-01"}',
      ),
    ).toEqual({ mode: "all" });
    expect(parseGanttPeriod("{broken")).toEqual({ mode: "all" });
    expect(parseGanttPeriod(null)).toEqual({ mode: "all" });
  });
});
