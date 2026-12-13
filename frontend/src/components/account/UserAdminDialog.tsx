import { useId, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, ShieldCheck, ShieldOff, Trash2 } from "lucide-react";
import {
  createUserBodySchema,
  formatZodError,
  resetPasswordBodySchema,
} from "@kando/types/validation";
import {
  createUser,
  deleteUser,
  fetchAdminUsers,
  queryKeys,
  resetUserPassword,
  setUserAdmin,
  type AdminUser,
} from "../../api";
import { ConfirmDialog } from "../ConfirmDialog";
import { DialogShell } from "../DialogShell";
import { useCurrentUser } from "../../context/useCurrentUser";

/** `UserAdminDialog` コンポーネントの props。 */
interface UserAdminDialogProps {
  onClose: () => void;
}

/**
 * エラーを表示用の文言にする。
 * @param err - 捕捉したエラー
 * @param fallback - メッセージが取れない場合の文言
 * @returns 表示する文言
 */
function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

/**
 * 管理者向けのユーザー管理ダイアログ。ユーザーの作成・削除・パスワード再設定・管理者権限の変更を行う。
 * @param props - `UserAdminDialogProps`(同ファイル interface を参照)
 * @returns ダイアログの JSX 要素
 */
export function UserAdminDialog({ onClose }: UserAdminDialogProps) {
  const me = useCurrentUser();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [newUsername, setNewUsername] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newIsAdmin, setNewIsAdmin] = useState(false);
  const [resetTarget, setResetTarget] = useState<number | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<AdminUser | null>(null);
  const usernameId = useId();
  const passwordId = useId();
  const resetId = useId();

  const usersQuery = useQuery({
    queryKey: queryKeys.users.admin(),
    queryFn: fetchAdminUsers,
  });

  /** ユーザー一覧と、共有相手の選択に使う一覧を取り直す。 */
  const invalidateUsers = () =>
    queryClient.invalidateQueries({ queryKey: queryKeys.users.all });

  const startAction = () => {
    setError(null);
    setNotice(null);
  };

  const createMutation = useMutation({
    mutationFn: () => createUser(newUsername.trim(), newPassword, newIsAdmin),
    onSuccess: (user) => {
      setNewUsername("");
      setNewPassword("");
      setNewIsAdmin(false);
      setNotice(`「${user.username}」を作成しました`);
      void invalidateUsers();
    },
    onError: (err) =>
      setError(errorMessage(err, "ユーザーの作成に失敗しました")),
  });

  const resetMutation = useMutation({
    mutationFn: ({ id, password }: { id: number; password: string }) =>
      resetUserPassword(id, password),
    onSuccess: () => {
      setResetTarget(null);
      setResetPassword("");
      setNotice(
        "パスワードを再設定しました。対象のユーザーはログインし直しが必要です",
      );
    },
    onError: (err) =>
      setError(errorMessage(err, "パスワードの再設定に失敗しました")),
  });

  const adminMutation = useMutation({
    mutationFn: ({ id, isAdmin }: { id: number; isAdmin: boolean }) =>
      setUserAdmin(id, isAdmin),
    onSuccess: (user) => {
      void invalidateUsers();
      // 自分の権限を外した場合は、ヘッダーの表示も切り替える
      if (user.id === me?.id) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.me });
      }
    },
    onError: (err) =>
      setError(errorMessage(err, "管理者権限の変更に失敗しました")),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => deleteUser(id),
    onSuccess: () => {
      setNotice(
        "ユーザーを削除しました。所有していた行はあなたの所有になりました",
      );
      void invalidateUsers();
      // 移ってきた行を表示し、削除されたメモの関連付けを取り直す
      void queryClient.invalidateQueries({ queryKey: queryKeys.board.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.memos.all });
    },
    onError: (err) =>
      setError(errorMessage(err, "ユーザーの削除に失敗しました")),
  });

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();
    startAction();
    const parsed = createUserBodySchema.safeParse({
      username: newUsername.trim(),
      password: newPassword,
    });
    if (!parsed.success) {
      setError(formatZodError(parsed.error));
      return;
    }
    createMutation.mutate();
  };

  const handleReset = (e: FormEvent, id: number) => {
    e.preventDefault();
    startAction();
    const parsed = resetPasswordBodySchema.safeParse({
      password: resetPassword,
    });
    if (!parsed.success) {
      setError(formatZodError(parsed.error));
      return;
    }
    resetMutation.mutate({ id, password: resetPassword });
  };

  const users = usersQuery.data ?? [];

  return (
    <DialogShell
      title="ユーザー管理"
      onClose={onClose}
      className="user-admin-dialog"
    >
      <form className="settings-form" onSubmit={handleCreate} noValidate>
        <h3 className="settings-section-title">ユーザーを追加</h3>
        <div className="settings-form-row">
          <div className="login-field">
            <label htmlFor={usernameId} className="modal-label">
              ユーザー名
            </label>
            <input
              id={usernameId}
              className="task-content-input"
              autoComplete="off"
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
            />
          </div>
          <div className="login-field">
            <label htmlFor={passwordId} className="modal-label">
              初期パスワード
            </label>
            <input
              id={passwordId}
              type="password"
              className="task-content-input"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </div>
        </div>
        <label className="settings-checkbox">
          <input
            type="checkbox"
            checked={newIsAdmin}
            onChange={(e) => setNewIsAdmin(e.target.checked)}
          />
          管理者にする
        </label>
        <div className="settings-form-actions">
          <button
            type="submit"
            className="btn btn-primary"
            disabled={
              createMutation.isPending || !newUsername.trim() || !newPassword
            }
          >
            {createMutation.isPending ? "作成中…" : "作成"}
          </button>
        </div>
      </form>

      {error && (
        <p className="login-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="settings-success" role="status">
          {notice}
        </p>
      )}

      <div className="settings-form">
        <h3 className="settings-section-title">ユーザー一覧</h3>
        {usersQuery.isPending && (
          <p className="settings-dialog-note">読み込み中…</p>
        )}
        {usersQuery.isError && (
          <p className="login-error" role="alert">
            ユーザー一覧の取得に失敗しました
          </p>
        )}
        <ul className="user-list" aria-label="ユーザー一覧">
          {users.map((user) => {
            const isSelf = user.id === me?.id;
            return (
              <li key={user.id} className="user-list-item">
                <div className="user-list-main">
                  <span className="user-list-name">{user.username}</span>
                  {user.is_admin && (
                    <span className="user-role-badge">管理者</span>
                  )}
                  {isSelf && <span className="user-self-badge">あなた</span>}
                  <div className="user-list-actions">
                    <button
                      type="button"
                      className="action-btn"
                      onClick={() => {
                        startAction();
                        setResetPassword("");
                        setResetTarget(
                          resetTarget === user.id ? null : user.id,
                        );
                      }}
                      aria-label={`「${user.username}」のパスワードを再設定`}
                      title="パスワードを再設定"
                      aria-expanded={resetTarget === user.id}
                    >
                      <KeyRound size={15} />
                    </button>
                    <button
                      type="button"
                      className="action-btn"
                      onClick={() => {
                        startAction();
                        adminMutation.mutate({
                          id: user.id,
                          isAdmin: !user.is_admin,
                        });
                      }}
                      disabled={adminMutation.isPending}
                      aria-label={
                        user.is_admin
                          ? `「${user.username}」の管理者権限を外す`
                          : `「${user.username}」を管理者にする`
                      }
                      title={
                        user.is_admin ? "管理者権限を外す" : "管理者にする"
                      }
                    >
                      {user.is_admin ? (
                        <ShieldOff size={15} />
                      ) : (
                        <ShieldCheck size={15} />
                      )}
                    </button>
                    {!isSelf && (
                      <button
                        type="button"
                        className="action-btn"
                        onClick={() => {
                          startAction();
                          setDeleteTarget(user);
                        }}
                        aria-label={`「${user.username}」を削除`}
                        title="削除"
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                </div>
                {resetTarget === user.id && (
                  <form
                    className="user-reset-form"
                    onSubmit={(e) => handleReset(e, user.id)}
                    noValidate
                  >
                    <label htmlFor={resetId} className="modal-label">
                      新しいパスワード
                    </label>
                    <input
                      id={resetId}
                      type="password"
                      className="task-content-input"
                      autoComplete="new-password"
                      autoFocus
                      value={resetPassword}
                      onChange={(e) => setResetPassword(e.target.value)}
                    />
                    <div className="form-actions">
                      <button
                        type="submit"
                        className="btn btn-primary btn-compact"
                        disabled={resetMutation.isPending || !resetPassword}
                      >
                        再設定
                      </button>
                      <button
                        type="button"
                        className="btn btn-compact"
                        onClick={() => setResetTarget(null)}
                      >
                        キャンセル
                      </button>
                    </div>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      {deleteTarget && (
        <ConfirmDialog
          title="ユーザーの削除"
          message={`「${deleteTarget.username}」を削除しますか？このユーザーが所有している行はあなたの所有に移り、メモは削除されます。この操作は取り消せません。`}
          onConfirm={() => {
            const id = deleteTarget.id;
            setDeleteTarget(null);
            deleteMutation.mutate(id);
          }}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </DialogShell>
  );
}
