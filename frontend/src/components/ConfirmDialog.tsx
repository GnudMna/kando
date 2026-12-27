import { useEffect, useId } from "react";
import { createPortal } from "react-dom";
import { useOverlayDismiss } from "../hooks/useOverlayDismiss";
import { isImeComposing } from "../utils/keyboard";

/** `ConfirmDialog` コンポーネントの props。 */
interface Props {
  message: string;
  /** 見出し。省略時は「削除の確認」 */
  title?: string;
  /** 確定ボタンの文言。省略時は「削除する」 */
  confirmLabel?: string;
  /** キャンセルボタンの文言。省略時は「キャンセル」 */
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * 削除確認ダイアログコンポーネント。
 * React Portal を使って document.body 直下にレンダリングする。
 * オーバーレイクリックでキャンセルできる。
 * Escape キーでキャンセルできる。
 * @param message - 確認メッセージ
 * @param title - 見出し
 * @param confirmLabel - 確定ボタンの文言
 * @param cancelLabel - キャンセルボタンの文言
 * @param onConfirm - 削除確定時のコールバック
 * @param onCancel - キャンセル時のコールバック
 * @returns 確認ダイアログの JSX 要素
 */
export function ConfirmDialog({
  message,
  title = "削除の確認",
  confirmLabel = "削除する",
  cancelLabel = "キャンセル",
  onConfirm,
  onCancel,
}: Props) {
  const titleId = useId();
  const descriptionId = useId();
  const overlayHandlers = useOverlayDismiss(onCancel);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || isImeComposing(e)) return;
      e.preventDefault();
      onCancel();
    };
    // 下にあるモーダルより先に受け取り、Esc でそちらまで閉じないようにする
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [onCancel]);

  return createPortal(
    <div
      className="modal-overlay confirm-dialog-overlay"
      {...overlayHandlers}
      data-testid="confirm-dialog-overlay"
    >
      <div
        className="modal-content confirm-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
      >
        <div className="modal-body confirm-dialog-body">
          <h2 id={titleId} className="confirm-dialog-title">
            {title}
          </h2>
          <p id={descriptionId} className="confirm-dialog-message">
            {message}
          </p>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn" onClick={onCancel}>
            {cancelLabel}
          </button>
          <button type="button" className="btn btn-danger" onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
