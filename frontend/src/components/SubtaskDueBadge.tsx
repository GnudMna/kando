import { CalendarDays } from "lucide-react";
import {
  formatDueDate,
  getDueHighlight,
  getDueStatusLabel,
} from "../utils/dueDate";

/** `SubtaskDueBadge` コンポーネントの props。 */
interface Props {
  /** サブタスクの期限日。未設定なら何も描画しない */
  dueDate: string | null | undefined;
  /** 「期限が近い」と判定する日数しきい値 */
  dueSoonDays: number;
  /** 親タスクが完了済みなら強調しない */
  completed: boolean;
  /** 日付の前に付ける文言 */
  prefix?: string;
}

/**
 * サブタスクの期限日を、期限切れ・期限間近の強調付きで表示する。
 * @param props - `Props`(同ファイル interface を参照)
 * @returns 期限表示の JSX 要素。期限未設定なら `null`
 */
export function SubtaskDueBadge({
  dueDate,
  dueSoonDays,
  completed,
  prefix,
}: Props) {
  if (!dueDate) return null;
  const highlight = getDueHighlight(dueDate, dueSoonDays, undefined, completed);
  const label = getDueStatusLabel(highlight);
  const dueClass =
    highlight.status === "none" ? "" : ` task-due-date-${highlight.status}`;

  return (
    <span className={`task-due-date subtask-due-date text-muted${dueClass}`}>
      <CalendarDays size={12} />
      <span>
        {prefix}
        {formatDueDate(dueDate)}
      </span>
      {label && (
        <span className={`task-due-state task-due-state-${highlight.status}`}>
          {label}
        </span>
      )}
    </span>
  );
}
