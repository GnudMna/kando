import type { LocalChecklistItem, LocalTask, TempId } from "../types";
import { POSITION_GAP } from "./constants";
import { tempId } from "./localId";

/** コメント欄で入力中の、まだ確定していない内容。 */
export interface CommentDraft {
  /** 追加欄の入力内容。追加欄を閉じていれば空文字 */
  newContent: string;
  /** インライン編集中のコメント。編集していなければ `null` */
  editing: { id: number | TempId; content: string } | null;
}

/** 編集画面の入力欄にある、まだ「追加」「保存」を押していない内容。 */
export interface TaskDrafts {
  subtaskContent: string;
  /** チェック項目の追加欄を開いている場所。閉じていれば `null` */
  checklistParent: "task" | number | TempId | null;
  checklistContent: string;
  comment: CommentDraft;
}

/**
 * サブタスクを末尾に追加する。
 * @param task - 追加先のタスク
 * @param content - サブタスク名。空白だけなら追加しない
 * @returns 追加後のタスク。追加しなければ引数そのもの
 */
export function appendSubtask(task: LocalTask, content: string): LocalTask {
  if (!content.trim()) return task;
  return {
    ...task,
    subtasks: [
      ...task.subtasks,
      {
        id: tempId(),
        task_id: task.id,
        content,
        start_date: null,
        due_date: null,
        completed: false,
        position: (task.subtasks.length + 1) * POSITION_GAP,
        checklists: [],
      },
    ],
  };
}

/**
 * チェック項目をタスクまたはサブタスクの末尾に追加する。
 * @param task - 追加先を含むタスク
 * @param parent - `"task"` かサブタスク ID
 * @param content - 項目名。空白だけなら追加しない
 * @returns 追加後のタスク。追加しなければ引数そのもの
 */
export function appendChecklistItem(
  task: LocalTask,
  parent: "task" | number | TempId,
  content: string,
): LocalTask {
  if (!content.trim()) return task;
  const append = (items: LocalChecklistItem[]): LocalChecklistItem[] => [
    ...items,
    {
      id: tempId(),
      content,
      completed: false,
      task_id: parent === "task" ? task.id : null,
      subtask_id: parent === "task" ? null : parent,
      position: (items.length + 1) * POSITION_GAP,
    },
  ];
  if (parent === "task") {
    return { ...task, checklists: append(task.checklists) };
  }
  if (!task.subtasks.some((s) => s.id === parent)) return task;
  return {
    ...task,
    subtasks: task.subtasks.map((s) =>
      s.id === parent ? { ...s, checklists: append(s.checklists) } : s,
    ),
  };
}

/**
 * コメントの追加欄と編集欄の内容を反映する。
 * @param task - 反映先のタスク
 * @param draft - コメント欄の入力内容
 * @returns 反映後のタスク。変化が無ければ引数そのもの
 */
function applyCommentDraft(task: LocalTask, draft: CommentDraft): LocalTask {
  let comments = task.comments;

  const { editing } = draft;
  const edited = editing?.content.trim();
  if (
    edited &&
    comments.some((c) => c.id === editing?.id && c.content !== edited)
  ) {
    comments = comments.map((c) =>
      c.id === editing?.id ? { ...c, content: edited } : c,
    );
  }

  const added = draft.newContent.trim();
  if (added) {
    comments = [
      ...comments,
      {
        id: tempId(),
        task_id: task.id,
        content: added,
        created_at: new Date().toISOString(),
        position: (comments.length + 1) * POSITION_GAP,
        user_id: null,
        author_name: null,
      },
    ];
  }

  return comments === task.comments ? task : { ...task, comments };
}

/**
 * 入力欄に残っている内容を、確定した場合と同じようにタスクへ反映する。
 * @param task - 編集中のタスク
 * @param drafts - 入力欄の内容
 * @returns 反映後のタスク。反映するものが無ければ引数そのもの
 */
export function applyDrafts(task: LocalTask, drafts: TaskDrafts): LocalTask {
  let result = appendSubtask(task, drafts.subtaskContent);
  if (drafts.checklistParent !== null) {
    result = appendChecklistItem(
      result,
      drafts.checklistParent,
      drafts.checklistContent,
    );
  }
  return applyCommentDraft(result, drafts.comment);
}

/**
 * 反映先が無くなる入力欄の内容を、先にタスクへ反映する。
 * 競合後の再適用で、他の人が削除したコメントやサブタスクへの入力が消えないようにする。
 * @param task - 編集中のタスク
 * @param next - 再適用した場合のタスク
 * @param drafts - 入力欄の内容
 * @returns 反映後のタスクと、反映した入力欄。反映しなければ `task` は引数そのもの
 */
export function commitOrphanedDrafts(
  task: LocalTask,
  next: LocalTask,
  drafts: TaskDrafts,
): { task: LocalTask; checklist: boolean; comment: boolean } {
  const { checklistParent, checklistContent } = drafts;
  const { editing } = drafts.comment;

  let result = task;
  const checklist =
    checklistParent !== null &&
    checklistParent !== "task" &&
    checklistContent.trim() !== "" &&
    !next.subtasks.some((s) => s.id === checklistParent);
  if (checklist) {
    result = appendChecklistItem(result, checklistParent, checklistContent);
  }

  let comment = false;
  if (editing && !next.comments.some((c) => c.id === editing.id)) {
    const edited = applyCommentDraft(result, { newContent: "", editing });
    comment = edited !== result;
    result = edited;
  }

  return { task: result, checklist, comment };
}
