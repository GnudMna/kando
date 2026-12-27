import { useEffect, useId, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useOverlayDismiss } from "../hooks/useOverlayDismiss";
import { isImeComposing } from "../utils/keyboard";

/** `DialogShell` コンポーネントの props。 */
interface DialogShellProps {
  /** 見出し */
  title: string;
  /** 閉じるときのコールバック (Escape・オーバーレイ・閉じるボタン) */
  onClose: () => void;
  /** 本文 */
  children: ReactNode;
  /** フッター (ボタンなど)。省略時は表示しない */
  footer?: ReactNode;
  /** ダイアログに足すクラス名 */
  className?: string;
}

/**
 * 見出し・閉じるボタン・本文・フッターを持つモーダルダイアログの枠。
 * React Portal で document.body 直下に描画し、Escape とオーバーレイのクリックで閉じる。
 * @param props - `DialogShellProps`(同ファイル interface を参照)
 * @returns ダイアログの JSX 要素
 */
export function DialogShell({
  title,
  onClose,
  children,
  footer,
  className,
}: DialogShellProps) {
  const titleId = useId();
  const overlayHandlers = useOverlayDismiss(onClose);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || isImeComposing(e)) return;
      // 上に重ねた確認ダイアログが開いているときは、そちらだけを閉じる
      if (document.querySelector(".confirm-dialog")) return;
      e.preventDefault();
      onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return createPortal(
    <div className="modal-overlay settings-dialog-overlay" {...overlayHandlers}>
      <div
        className={`modal-content settings-dialog${className ? ` ${className}` : ""}`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="modal-header">
          <h2 id={titleId} className="modal-title">
            {title}
          </h2>
          <button
            type="button"
            className="action-btn"
            onClick={onClose}
            aria-label="閉じる"
            title="閉じる"
          >
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
