import { useId, useState, type FormEvent } from "react";
import {
  changePasswordBodySchema,
  formatZodError,
} from "@kando/types/validation";
import { changePassword } from "../../api";
import { DialogShell } from "../DialogShell";
import { useCurrentUser } from "../../context/useCurrentUser";

/** `AccountDialog` コンポーネントの props。 */
interface AccountDialogProps {
  onClose: () => void;
}

/**
 * ログイン中のユーザーの情報と、パスワード変更フォームを表示するダイアログ。
 * パスワードを変えると、ほかの端末のログインは解除される (この端末は残る)。
 * @param props - `AccountDialogProps`(同ファイル interface を参照)
 * @returns ダイアログの JSX 要素
 */
export function AccountDialog({ onClose }: AccountDialogProps) {
  const me = useCurrentUser();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const currentId = useId();
  const newId = useId();
  const confirmId = useId();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setDone(false);
    const parsed = changePasswordBodySchema.safeParse({
      current_password: currentPassword,
      new_password: newPassword,
    });
    if (!parsed.success) {
      setError(formatZodError(parsed.error));
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("新しいパスワードと確認用のパスワードが一致しません");
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await changePassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setDone(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "パスワードの変更に失敗しました",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <DialogShell title="アカウント" onClose={onClose}>
      {me && (
        <p className="settings-dialog-note">
          ログイン中: <strong>{me.username}</strong>
          {me.is_admin && <span className="user-role-badge">管理者</span>}
        </p>
      )}
      <form className="settings-form" onSubmit={handleSubmit} noValidate>
        <h3 className="settings-section-title">パスワードの変更</h3>
        <div className="login-field">
          <label htmlFor={currentId} className="modal-label">
            現在のパスワード
          </label>
          <input
            id={currentId}
            type="password"
            className="task-content-input"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
          />
        </div>
        <div className="login-field">
          <label htmlFor={newId} className="modal-label">
            新しいパスワード
          </label>
          <input
            id={newId}
            type="password"
            className="task-content-input"
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
        </div>
        <div className="login-field">
          <label htmlFor={confirmId} className="modal-label">
            新しいパスワード (確認)
          </label>
          <input
            id={confirmId}
            type="password"
            className="task-content-input"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />
        </div>
        {error && (
          <p className="login-error" role="alert">
            {error}
          </p>
        )}
        {done && (
          <p className="settings-success" role="status">
            パスワードを変更しました。ほかの端末ではログインし直しが必要です。
          </p>
        )}
        <div className="settings-form-actions">
          <button
            type="submit"
            className="btn btn-primary"
            disabled={
              submitting || !currentPassword || !newPassword || !confirmPassword
            }
          >
            {submitting ? "変更中…" : "パスワードを変更"}
          </button>
        </div>
      </form>
    </DialogShell>
  );
}
