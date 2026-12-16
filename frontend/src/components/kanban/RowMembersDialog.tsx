import { useId, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { UserMinus } from "lucide-react";
import {
  addRowMember,
  fetchRowMembers,
  fetchUsers,
  queryKeys,
  removeRowMember,
  updateRowMember,
} from "../../api";
import type { RowMembers, RowPermission } from "@kando/types";
import { ROW_PERMISSIONS } from "@kando/types/validation";
import type { Row } from "../../types";
import { ConfirmDialog } from "../ConfirmDialog";
import { DialogShell } from "../DialogShell";
import { useCurrentUser } from "../../context/useCurrentUser";
import { isOwnedBy } from "../../utils/ownership";
import {
  removeBoardRow,
  updateBoardRows,
} from "../../hooks/useBoard/boardCache";

const PERMISSION_LABELS: Record<RowPermission, string> = {
  view: "閲覧",
  comment: "コメント",
  edit: "編集",
};

/** `RowMembersDialog` コンポーネントの props。 */
interface RowMembersDialogProps {
  row: Row;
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
 * 行の共有メンバーを表示・管理するダイアログ。
 * 所有者はメンバーを追加・削除でき、メンバーは一覧の確認と共有から抜けることができる。
 * @param props - `RowMembersDialogProps`(同ファイル interface を参照)
 * @returns ダイアログの JSX 要素
 */
export function RowMembersDialog({ row, onClose }: RowMembersDialogProps) {
  const me = useCurrentUser();
  const queryClient = useQueryClient();
  const isOwner = isOwnedBy(row.user_id, me);
  const [selectedUsername, setSelectedUsername] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const selectId = useId();

  const membersKey = queryKeys.rowMembers.detail(row.id);
  const membersQuery = useQuery({
    queryKey: membersKey,
    queryFn: () => fetchRowMembers(row.id),
  });
  const usersQuery = useQuery({
    queryKey: queryKeys.users.list(),
    queryFn: fetchUsers,
    enabled: isOwner,
  });

  /**
   * 取得したメンバーをキャッシュとボードの共有人数へ反映する。
   * @param members - 最新の所有者とメンバー
   */
  const applyMembers = (members: RowMembers) => {
    queryClient.setQueryData(membersKey, members);
    updateBoardRows(queryClient, (rows) =>
      rows.map((r) =>
        r.id === row.id ? { ...r, member_count: members.members.length } : r,
      ),
    );
  };

  const addMutation = useMutation({
    mutationFn: (username: string) => addRowMember(row.id, username),
    onSuccess: (members) => {
      setSelectedUsername("");
      applyMembers(members);
    },
    onError: (err) =>
      setError(errorMessage(err, "メンバーの追加に失敗しました")),
  });

  const permissionMutation = useMutation({
    mutationFn: ({
      userId,
      permission,
    }: {
      userId: number;
      permission: RowPermission;
    }) => updateRowMember(row.id, userId, permission),
    onSuccess: applyMembers,
    onError: (err) => setError(errorMessage(err, "権限の変更に失敗しました")),
  });

  const removeMutation = useMutation({
    mutationFn: (userId: number) => removeRowMember(row.id, userId),
    onSuccess: (_result, userId) => {
      if (me && userId === me.id) {
        // 共有から抜けた行はボードから消し、その行のタスクに紐付いたメモの表示も取り直す
        removeBoardRow(queryClient, row.id);
        void queryClient.invalidateQueries({ queryKey: queryKeys.memos.all });
        onClose();
        return;
      }
      const current = queryClient.getQueryData<RowMembers>(membersKey);
      if (current) {
        applyMembers({
          ...current,
          members: current.members.filter((m) => m.id !== userId),
        });
      }
    },
    onError: (err) =>
      setError(errorMessage(err, "メンバーの削除に失敗しました")),
  });

  const members = membersQuery.data;
  const memberIds = new Set([
    ...(members?.owner ? [members.owner.id] : []),
    ...(members?.members.map((m) => m.id) ?? []),
  ]);
  const candidates = (usersQuery.data ?? []).filter(
    (user) => !memberIds.has(user.id),
  );

  const handleAdd = (e: FormEvent) => {
    e.preventDefault();
    if (!selectedUsername) return;
    setError(null);
    addMutation.mutate(selectedUsername);
  };

  return (
    <DialogShell title={`「${row.title}」の共有`} onClose={onClose}>
      <p className="settings-dialog-note">
        メンバーができる操作は権限で決まります。閲覧は見るだけ、コメントはコメントの投稿まで、編集はステータス・タスクの変更ができます。行の名前の変更・削除とメンバーの管理は所有者だけが行えます。
      </p>

      {membersQuery.isPending && (
        <p className="settings-dialog-note">読み込み中…</p>
      )}
      {membersQuery.isError && (
        <p className="login-error" role="alert">
          メンバーの取得に失敗しました
        </p>
      )}

      {members && (
        <ul className="user-list" aria-label="共有メンバー">
          {members.owner && (
            <li className="user-list-item">
              <div className="user-list-main">
                <span className="user-list-name">{members.owner.username}</span>
                <span className="user-role-badge">所有者</span>
                {members.owner.id === me?.id && (
                  <span className="user-self-badge">あなた</span>
                )}
              </div>
            </li>
          )}
          {members.members.map((member) => {
            const isSelf = member.id === me?.id;
            return (
              <li key={member.id} className="user-list-item">
                <div className="user-list-main">
                  <span className="user-list-name">{member.username}</span>
                  {isSelf && <span className="user-self-badge">あなた</span>}
                  {!isOwner && (
                    <span className="user-role-badge">
                      {PERMISSION_LABELS[member.permission]}
                    </span>
                  )}
                  {isOwner && (
                    <div className="user-list-actions">
                      <select
                        className="member-permission-select"
                        value={member.permission}
                        disabled={permissionMutation.isPending}
                        aria-label={`「${member.username}」の権限`}
                        onChange={(e) => {
                          setError(null);
                          permissionMutation.mutate({
                            userId: member.id,
                            permission: e.target.value as RowPermission,
                          });
                        }}
                      >
                        {ROW_PERMISSIONS.map((permission) => (
                          <option key={permission} value={permission}>
                            {PERMISSION_LABELS[permission]}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="action-btn"
                        onClick={() => {
                          setError(null);
                          removeMutation.mutate(member.id);
                        }}
                        disabled={removeMutation.isPending}
                        aria-label={`「${member.username}」を共有から外す`}
                        title="共有から外す"
                      >
                        <UserMinus size={15} />
                      </button>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
          {members.members.length === 0 && (
            <li className="settings-dialog-note">まだ共有していません</li>
          )}
        </ul>
      )}

      {isOwner && (
        <form className="settings-form" onSubmit={handleAdd}>
          <label htmlFor={selectId} className="modal-label">
            メンバーを追加
          </label>
          <div className="settings-inline-form">
            <select
              id={selectId}
              className="task-content-input"
              value={selectedUsername}
              onChange={(e) => setSelectedUsername(e.target.value)}
              disabled={candidates.length === 0}
            >
              <option value="">
                {candidates.length === 0
                  ? "追加できるユーザーがいません"
                  : "ユーザーを選択"}
              </option>
              {candidates.map((user) => (
                <option key={user.id} value={user.username}>
                  {user.username}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={!selectedUsername || addMutation.isPending}
            >
              追加
            </button>
          </div>
        </form>
      )}

      {!isOwner && me && (
        <div className="settings-form-actions">
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => setConfirmLeave(true)}
            disabled={removeMutation.isPending}
          >
            共有から抜ける
          </button>
        </div>
      )}

      {error && (
        <p className="login-error" role="alert">
          {error}
        </p>
      )}

      {confirmLeave && me && (
        <ConfirmDialog
          title="共有から抜ける"
          confirmLabel="抜ける"
          message={`「${row.title}」の共有から抜けますか？この行はボードに表示されなくなります。`}
          onConfirm={() => {
            setConfirmLeave(false);
            setError(null);
            removeMutation.mutate(me.id);
          }}
          onCancel={() => setConfirmLeave(false)}
        />
      )}
    </DialogShell>
  );
}
