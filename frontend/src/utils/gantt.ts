import type { DateRange, SubtaskSchedule } from "@kando/types";
import type { Row, Task } from "../types";
import { normalizeDueDateValue } from "./dueDate";

const DAY_MS = 24 * 60 * 60 * 1000;

/** 表示範囲の前後に取る余白の日数。 */
const RANGE_PADDING_BEFORE_DAYS = 7;
const RANGE_PADDING_AFTER_DAYS = 21;

/** ガントチャートの表示期間。`days` 日分を `startMs` (UTC 0 時) から並べる。 */
export interface GanttRange {
  /** 表示開始日の UTC 0 時の時刻。自動 (`all`) のときは月曜日にそろえる */
  startMs: number;
  /** 表示する日数 */
  days: number;
  /** 自動 (`all`) で全タスクの日付が上限に収まらず、一部を表示期間の外にしたか */
  truncated?: boolean;
}

/**
 * バーの形。日付は表示開始日からの日数 (0 始まり) で表す。
 * - `range`: 開始日から期限日まで
 * - `milestone`: 期限日だけ
 * - `open`: 開始日だけ (終わりが決まっていない)
 */
export type GanttBar =
  | { kind: "range"; start: number; end: number }
  | { kind: "milestone"; at: number }
  | { kind: "open"; start: number };

/**
 * `YYYY-MM-DD` を UTC 0 時の時刻に変換する。
 * @param value - 日付文字列
 * @returns UTC の時刻。不正な値や未設定は `null`
 */
export function dateToUtcMs(value: string | null | undefined): number | null {
  const normalized = normalizeDueDateValue(value ?? null);
  if (normalized === null) return null;
  const [y, m, d] = normalized.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

/**
 * ローカル暦の今日を UTC 0 時の時刻で返す。期限の判定 (`getDueHighlight`) と同じ考え方にそろえる。
 * @param now - 基準日時
 * @returns 今日の UTC 0 時の時刻
 */
export function todayUtcMs(now: Date = new Date()): number {
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
}

/**
 * タスクのサブタスク日程を返す。詳細を読み込み済みならそれを、サマリーならサーバーが返した日程を使う。
 * @param task - 対象タスク
 * @returns サブタスクの日程 (ID 順)
 */
export function getSubtaskSchedule(task: Task): SubtaskSchedule[] {
  if (task.subtasks.length > 0) return task.subtasks;
  return task.subtask_schedule ?? [];
}

/** 表示できる最大の日数 (約 3 年)。目盛りの要素が増えすぎて重くならないよう抑える。 */
export const MAX_GANTT_PERIOD_DAYS = 1096;

/** 全タスクが上限に収まらないとき、今日より前に残す日数。 */
const TRUNCATED_PAST_DAYS = 365;

/** その日を含む週の月曜日の時刻を返す。 */
function toMonday(ms: number): number {
  // getUTCDay: 日曜 0 〜 土曜 6。月曜まで戻す日数を求める
  return ms - ((new Date(ms).getUTCDay() + 6) % 7) * DAY_MS;
}

/**
 * 読み込み済みの全タスク・サブタスクの日付と今日を含む表示期間を求める。
 * 週の区切りが見やすいよう、開始日は月曜日にそろえる。
 * 遠い日付があっても固まらないよう、長さは `MAX_GANTT_PERIOD_DAYS` までにする。
 * 超える場合は今日を含む範囲に絞り、今日より前は約 1 年分を残す (先の日付が少なければ過去を広げる)。
 * @param rows - 表示する行
 * @param today - 今日の UTC 0 時の時刻
 * @returns 表示期間
 */
export function computeGanttRange(rows: Row[], today: number): GanttRange {
  let min = today;
  let max = today;
  const include = (value: string | null | undefined) => {
    const ms = dateToUtcMs(value);
    if (ms === null) return;
    if (ms < min) min = ms;
    if (ms > max) max = ms;
  };
  for (const row of rows) {
    for (const column of row.columns) {
      for (const task of column.tasks) {
        include(task.start_date);
        include(task.due_date);
        for (const subtask of getSubtaskSchedule(task)) {
          include(subtask.start_date);
          include(subtask.due_date);
        }
      }
    }
  }
  const startMs = toMonday(min - RANGE_PADDING_BEFORE_DAYS * DAY_MS);
  const endMs = max + RANGE_PADDING_AFTER_DAYS * DAY_MS;
  const days = Math.round((endMs - startMs) / DAY_MS) + 1;
  if (days <= MAX_GANTT_PERIOD_DAYS) return { startMs, days };

  // 余白を削れば全部の日付が入る場合は、範囲外が無いので絞った扱いにしない
  const fitStart = toMonday(min);
  if (max - fitStart <= (MAX_GANTT_PERIOD_DAYS - 1) * DAY_MS) {
    return {
      startMs: fitStart,
      days: Math.min(
        MAX_GANTT_PERIOD_DAYS,
        Math.round((endMs - fitStart) / DAY_MS) + 1,
      ),
    };
  }

  const latestStart = Math.min(
    today - TRUNCATED_PAST_DAYS * DAY_MS,
    endMs - (MAX_GANTT_PERIOD_DAYS - 1) * DAY_MS,
  );
  const truncatedStart = Math.max(startMs, toMonday(latestStart));
  return {
    startMs: truncatedStart,
    days: Math.min(
      MAX_GANTT_PERIOD_DAYS,
      Math.round((endMs - truncatedStart) / DAY_MS) + 1,
    ),
    truncated: true,
  };
}

/**
 * 表示期間の選び方。
 * - `all`: 読み込み済みの全タスクの日付と今日が収まる範囲 (自動)
 * - `month` / `quarter` / `half`: 今月の 1 日から 1・3・6 か月分
 * - `custom`: 開始日〜終了日を指定
 */
export type GanttPeriod =
  | { mode: "all" }
  | { mode: "month" | "quarter" | "half" }
  | { mode: "custom"; from: string; to: string };

/** 今月から何か月分を表示するか。 */
const PRESET_MONTHS = { month: 1, quarter: 3, half: 6 } as const;

/**
 * 指定期間 (`from`〜`to`) が有効か検証する。
 * @param from - 開始日
 * @param to - 終了日
 * @returns 問題があれば利用者向けの文言、無ければ `null`
 */
export function validateGanttPeriod(from: string, to: string): string | null {
  const start = dateToUtcMs(from);
  const end = dateToUtcMs(to);
  if (start === null || end === null) return "開始日と終了日を入力してください";
  if (start > end) return "終了日は開始日以降にしてください";
  if ((end - start) / DAY_MS + 1 > MAX_GANTT_PERIOD_DAYS) {
    return "表示できる期間は最大 3 年です";
  }
  return null;
}

/**
 * localStorage に保存した表示期間を読み込む。壊れた値や古い形式は「すべて」に戻す。
 * @param raw - 保存されていた文字列
 * @returns 表示期間
 */
export function parseGanttPeriod(raw: string | null): GanttPeriod {
  if (!raw) return { mode: "all" };
  try {
    const value = JSON.parse(raw) as Partial<{
      mode: string;
      from: string;
      to: string;
    }>;
    if (
      value.mode === "month" ||
      value.mode === "quarter" ||
      value.mode === "half"
    ) {
      return { mode: value.mode };
    }
    if (
      value.mode === "custom" &&
      typeof value.from === "string" &&
      typeof value.to === "string" &&
      validateGanttPeriod(value.from, value.to) === null
    ) {
      return { mode: "custom", from: value.from, to: value.to };
    }
  } catch {
    // 壊れた値は既定に戻す
  }
  return { mode: "all" };
}

/**
 * 選んだ表示期間から実際に描画する範囲を求める。
 * @param period - 表示期間の選び方
 * @param rows - 表示する行 (`all` のときに使う)
 * @param today - 今日の UTC 0 時の時刻
 * @returns 表示期間
 */
export function resolveGanttRange(
  period: GanttPeriod,
  rows: Row[],
  today: number,
): GanttRange {
  if (period.mode === "all") return computeGanttRange(rows, today);
  if (period.mode === "custom") {
    // 保存時に検証済みだが、念のため不正なら自動に戻す
    const start = dateToUtcMs(period.from);
    const end = dateToUtcMs(period.to);
    if (start === null || end === null || start > end) {
      return computeGanttRange(rows, today);
    }
    return { startMs: start, days: Math.round((end - start) / DAY_MS) + 1 };
  }
  const now = new Date(today);
  const startMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const endMs = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth() + PRESET_MONTHS[period.mode],
    1,
  );
  return { startMs, days: Math.round((endMs - startMs) / DAY_MS) };
}

/**
 * 範囲の日付を `YYYY-MM-DD` で返す。期間指定の初期値に使う。
 * @param range - 表示期間
 * @returns 開始日と終了日
 */
export function rangeToDates(range: GanttRange): { from: string; to: string } {
  const fmt = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  return {
    from: fmt(range.startMs),
    to: fmt(range.startMs + (range.days - 1) * DAY_MS),
  };
}

/**
 * 表示開始日が週の何日目 (月曜 0 〜 日曜 6) かを返す。土日の網掛けの位置合わせに使う。
 * @param range - 表示期間
 * @returns 月曜からの日数
 */
export function weekdayOffset(range: GanttRange): number {
  return (new Date(range.startMs).getUTCDay() + 6) % 7;
}

/**
 * 時刻を表示開始日からの日数に変換する。
 * @param range - 表示期間
 * @param ms - UTC 0 時の時刻
 * @returns 表示開始日からの日数
 */
export function dayIndex(range: GanttRange, ms: number): number {
  return Math.round((ms - range.startMs) / DAY_MS);
}

/**
 * 開始日・期限日からバーの形を決める。
 * @param range - 表示期間
 * @param startDate - 開始日
 * @param dueDate - 期限日
 * @returns バーの形。どちらも未設定なら `null`
 */
export function getGanttBar(
  range: GanttRange,
  startDate: string | null | undefined,
  dueDate: string | null | undefined,
): GanttBar | null {
  const start = dateToUtcMs(startDate);
  const due = dateToUtcMs(dueDate);
  if (start !== null && due !== null) {
    // 制約で開始日 <= 期限日だが、古いデータでも描画が崩れないよう入れ替える
    const [from, to] = start <= due ? [start, due] : [due, start];
    return {
      kind: "range",
      start: dayIndex(range, from),
      end: dayIndex(range, to),
    };
  }
  if (due !== null) return { kind: "milestone", at: dayIndex(range, due) };
  if (start !== null) return { kind: "open", start: dayIndex(range, start) };
  return null;
}

/**
 * 期限を過ぎた未完了の項目か判定する。
 * @param dueDate - 期限日
 * @param completed - 完了済みか
 * @param today - 今日の UTC 0 時の時刻
 * @returns 期限切れなら `true`
 */
export function isGanttOverdue(
  dueDate: string | null | undefined,
  completed: boolean,
  today: number,
): boolean {
  if (completed) return false;
  const due = dateToUtcMs(dueDate);
  return due !== null && due < today;
}

/** 目盛りの月見出し。`start` 日目から `days` 日分を占める。 */
export interface GanttMonth {
  key: string;
  label: string;
  start: number;
  days: number;
}

/** 目盛りの 1 日分。 */
export interface GanttDay {
  index: number;
  /** 日 (1〜31) */
  date: number;
  /** 土日か */
  weekend: boolean;
}

/**
 * 表示期間の目盛り (月と日) を作る。
 * @param range - 表示期間
 * @returns 月見出しと日の一覧
 */
export function buildGanttScale(range: GanttRange): {
  months: GanttMonth[];
  days: GanttDay[];
} {
  const months: GanttMonth[] = [];
  const days: GanttDay[] = [];
  for (let index = 0; index < range.days; index++) {
    const date = new Date(range.startMs + index * DAY_MS);
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth();
    const weekday = date.getUTCDay();
    days.push({
      index,
      date: date.getUTCDate(),
      weekend: weekday === 0 || weekday === 6,
    });
    const key = `${year}-${month}`;
    const last = months[months.length - 1];
    if (last?.key === key) {
      last.days++;
    } else {
      months.push({
        key,
        label: `${year}年${month + 1}月`,
        start: index,
        days: 1,
      });
    }
  }
  return { months, days };
}

const shortDateFormatter = new Intl.DateTimeFormat("ja-JP", {
  month: "numeric",
  day: "numeric",
  timeZone: "UTC",
});

/**
 * 名前欄に添える期間の表示文字列を作る。
 * @param startDate - 開始日
 * @param dueDate - 期限日
 * @returns `12/1 – 12/10` のような文字列。どちらも未設定なら「日付なし」
 */
export function formatGanttPeriod(
  startDate: string | null | undefined,
  dueDate: string | null | undefined,
): string {
  const start = dateToUtcMs(startDate);
  const due = dateToUtcMs(dueDate);
  const fmt = (ms: number) => shortDateFormatter.format(ms);
  if (start !== null && due !== null) return `${fmt(start)} – ${fmt(due)}`;
  if (due !== null) return `期限 ${fmt(due)}`;
  if (start !== null) return `${fmt(start)} –`;
  return "日付なし";
}

/**
 * バーのドラッグの種類。
 * - `move`: バー全体を動かす (開始日と期限日を同じ日数ずらす)
 * - `start`: 左端をつかんで開始日だけを変える
 * - `end`: 右端をつかんで期限日だけを変える
 */
export type GanttDragMode = "move" | "start" | "end";

/**
 * `YYYY-MM-DD` を指定日数ずらす。
 * @param value - 日付。未設定や不正な値はそのまま `null` を返す
 * @param days - ずらす日数
 * @returns ずらした日付
 */
function shiftDate(value: string | null, days: number): string | null {
  const ms = dateToUtcMs(value);
  if (ms === null) return null;
  return new Date(ms + days * DAY_MS).toISOString().slice(0, 10);
}

/**
 * ドラッグした日数に応じて開始日・期限日を求める。
 * 端をつかむ操作では、開始日が期限日を越えないようそろえる (1 日の期間までは縮められる)。
 * @param dates - ドラッグ前の開始日と期限日
 * @param mode - ドラッグの種類
 * @param days - ずらした日数
 * @returns ドラッグ後の開始日と期限日
 */
export function shiftGanttDates(
  dates: DateRange,
  mode: GanttDragMode,
  days: number,
): DateRange {
  const start_date = normalizeDueDateValue(dates.start_date);
  const due_date = normalizeDueDateValue(dates.due_date);
  if (mode === "move") {
    return {
      start_date: shiftDate(start_date, days),
      due_date: shiftDate(due_date, days),
    };
  }
  if (mode === "start") {
    const shifted = shiftDate(start_date, days);
    return {
      start_date:
        shifted !== null && due_date !== null && shifted > due_date
          ? due_date
          : shifted,
      due_date,
    };
  }
  const shifted = shiftDate(due_date, days);
  return {
    start_date,
    due_date:
      shifted !== null && start_date !== null && shifted < start_date
        ? start_date
        : shifted,
  };
}
