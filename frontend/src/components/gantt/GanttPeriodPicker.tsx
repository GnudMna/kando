import { useId, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { validateGanttPeriod, type GanttPeriod } from "../../utils/gantt";

/** 切り替えボタンの並び。 */
const PERIOD_OPTIONS: Array<{ mode: GanttPeriod["mode"]; label: string }> = [
  { mode: "all", label: "すべて" },
  { mode: "month", label: "今月" },
  { mode: "quarter", label: "3か月" },
  { mode: "half", label: "半年" },
  { mode: "custom", label: "期間指定" },
];

interface GanttPeriodPickerProps {
  period: GanttPeriod;
  onPeriodChange: (period: GanttPeriod) => void;
  /** 「期間指定」に切り替えたときの初期値。今表示している範囲を渡す */
  currentDates: { from: string; to: string };
  /** 「すべて」で一部の日付が表示期間の外になっているか */
  truncated?: boolean;
}

/**
 * ガントチャートの表示期間を選ぶ。プリセットはすぐに反映し、
 * 「期間指定」は開始日・終了日がそろって正しいときだけ反映する。
 * @param props - `GanttPeriodPickerProps`
 * @returns 表示期間の選択欄の JSX 要素
 */
export function GanttPeriodPicker({
  period,
  onPeriodChange,
  currentDates,
  truncated = false,
}: GanttPeriodPickerProps) {
  const fromId = useId();
  const toId = useId();
  // 入力途中の値。正しい組み合わせになったときだけ親へ反映する
  const [draft, setDraft] = useState(() =>
    period.mode === "custom"
      ? { from: period.from, to: period.to }
      : currentDates,
  );
  const [showCustom, setShowCustom] = useState(period.mode === "custom");
  const error = showCustom ? validateGanttPeriod(draft.from, draft.to) : null;

  const selectMode = (mode: GanttPeriod["mode"]) => {
    if (mode === "custom") {
      setShowCustom(true);
      const initial =
        period.mode === "custom"
          ? { from: period.from, to: period.to }
          : currentDates;
      setDraft(initial);
      if (validateGanttPeriod(initial.from, initial.to) === null) {
        onPeriodChange({ mode: "custom", ...initial });
      }
      return;
    }
    setShowCustom(false);
    onPeriodChange({ mode });
  };

  const updateDraft = (next: { from: string; to: string }) => {
    setDraft(next);
    if (validateGanttPeriod(next.from, next.to) === null) {
      onPeriodChange({ mode: "custom", ...next });
    }
  };

  return (
    <div className="gantt-period">
      <div className="view-switch" role="group" aria-label="表示期間">
        {PERIOD_OPTIONS.map((option) => {
          const active = showCustom
            ? option.mode === "custom"
            : option.mode === period.mode;
          return (
            <button
              key={option.mode}
              type="button"
              className={`view-switch-btn${active ? " is-active" : ""}`}
              aria-pressed={active}
              onClick={() => selectMode(option.mode)}
            >
              {option.label}
            </button>
          );
        })}
      </div>

      {truncated && !showCustom && (
        <span className="subtask-due-warning" role="note">
          <TriangleAlert size={12} aria-hidden="true" />
          日付の幅が広いため、3 年分だけを表示しています
        </span>
      )}

      {showCustom && (
        <div className="gantt-period-custom">
          <label htmlFor={fromId} className="visually-hidden">
            表示開始日
          </label>
          <input
            id={fromId}
            type="date"
            className="task-content-input due-date-input"
            value={draft.from}
            max={draft.to || undefined}
            onChange={(e) => updateDraft({ ...draft, from: e.target.value })}
          />
          <span className="text-muted">〜</span>
          <label htmlFor={toId} className="visually-hidden">
            表示終了日
          </label>
          <input
            id={toId}
            type="date"
            className="task-content-input due-date-input"
            value={draft.to}
            min={draft.from || undefined}
            onChange={(e) => updateDraft({ ...draft, to: e.target.value })}
          />
          {error && (
            <span className="subtask-due-warning" role="note">
              <TriangleAlert size={12} aria-hidden="true" />
              {error}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
