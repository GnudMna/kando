import { useRef, type MouseEvent } from "react";

/**
 * モーダルのオーバーレイのクリックで閉じるためのハンドラーを返す。
 * ブラウザは押した位置と離した位置が違うと両者の共通の親で click を発火するため、
 * ダイアログ内の文字を選択して枠外で離した場合もオーバーレイの click になる。
 * 押すのと離すのがどちらもオーバーレイ上だったときだけ閉じる。
 * @param onDismiss - 閉じるときのコールバック
 * @returns オーバーレイ要素に展開するイベントハンドラー
 */
export function useOverlayDismiss(onDismiss: () => void) {
  const touchedContent = useRef(false);

  return {
    onMouseDown: (e: MouseEvent) => {
      touchedContent.current = e.target !== e.currentTarget;
    },
    onMouseUp: (e: MouseEvent) => {
      if (e.target !== e.currentTarget) touchedContent.current = true;
    },
    onClick: (e: MouseEvent) => {
      if (e.target === e.currentTarget && !touchedContent.current) onDismiss();
    },
  };
}
