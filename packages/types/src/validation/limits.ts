/**
 * 入力長などの上限値。
 * フロントエンドが値として import しても zod を巻き込まないよう、zod に依存させない。
 */

/** 行名の最大文字数 */
export const MAX_ROW_TITLE_LENGTH = 200;

/** ステータス名の最大文字数 */
export const MAX_COLUMN_TITLE_LENGTH = 200;

/** メモタイトルの最大文字数 */
export const MAX_MEMO_TITLE_LENGTH = 255;

/** メモ本文の最大文字数 */
export const MAX_MEMO_CONTENT_LENGTH = 50000;

/** タスク本文の最大文字数 */
export const MAX_TASK_CONTENT_LENGTH = 2000;

/** サブタスク本文の最大文字数 */
export const MAX_SUBTASK_CONTENT_LENGTH = 2000;

/** タスクコメント本文の最大文字数 */
export const MAX_COMMENT_CONTENT_LENGTH = 2000;

/** チェックリスト項目本文の最大文字数 */
export const MAX_CHECKLIST_CONTENT_LENGTH = 500;
