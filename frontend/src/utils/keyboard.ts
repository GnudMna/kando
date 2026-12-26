import type { KeyboardEvent as ReactKeyboardEvent } from "react";

/**
 * 日本語入力などの変換中に押されたキーかを判定する。
 * Safari は変換を確定・取り消す keydown で `isComposing` が false になるため、`keyCode` 229 も見る。
 * @param e - ネイティブの keydown イベント
 * @returns 変換の操作に使われたキーなら true
 */
export function isImeComposing(e: KeyboardEvent): boolean {
  return e.isComposing || e.keyCode === 229;
}

/**
 * Enter キーによる確定操作かを判定する。変換を確定する Enter は除く。
 * @param e - keydown イベント
 * @returns 入力内容を確定してよい Enter なら true
 */
export function isSubmitEnter(e: ReactKeyboardEvent): boolean {
  return e.key === "Enter" && !isImeComposing(e.nativeEvent);
}

/**
 * Escape キーによる取り消し操作かを判定する。変換を取り消す Escape は除く。
 * @param e - keydown イベント
 * @returns 入力や画面を閉じてよい Escape なら true
 */
export function isCancelEscape(e: ReactKeyboardEvent): boolean {
  return e.key === "Escape" && !isImeComposing(e.nativeEvent);
}
