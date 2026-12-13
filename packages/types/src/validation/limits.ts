/**
 * 入力長などの上限値。
 * フロントエンドが値として import しても zod を巻き込まないよう、zod に依存させない。
 */

/** メモタイトルの最大文字数 */
export const MAX_MEMO_TITLE_LENGTH = 255;

/** メモ本文の最大文字数 */
export const MAX_MEMO_CONTENT_LENGTH = 50000;
