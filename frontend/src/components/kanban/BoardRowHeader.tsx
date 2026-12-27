import { useContext, useState, type ReactNode } from "react";
import {
  MAX_COLUMN_TITLE_LENGTH,
  MAX_ROW_TITLE_LENGTH,
} from "@kando/types/validation";
import { ArrowDown, ArrowUp, Plus, Trash2, Users } from "lucide-react";
import { RowOrderContext } from "../../context/rowOrderContext";
import type { Row } from "../../types";
import { InlineNameForm } from "./InlineNameForm";
import { RowMembersDialog } from "./RowMembersDialog";
import { useCurrentUser } from "../../context/useCurrentUser";
import { isOwnedBy } from "../../utils/ownership";
import { isCancelEscape, isSubmitEnter } from "../../utils/keyboard";

interface BoardRowHeaderProps {
  row: Row;
  /** 操作ボタンの先頭に加える、表示モード固有の操作 */
  extraActions?: ReactNode;
  editingRowTitles: ReadonlyMap<number, string>;
  onEditingRowTitleChange: (rowId: number, title: string | null) => void;
  onSaveRowTitle: (rowId: number) => Promise<void>;
  addingColumnRowId: number | null;
  newColumnTitle: string;
  isSubmittingColumn: boolean;
  onNewColumnTitleChange: (value: string) => void;
  onSubmitAddColumn: () => void;
  onCancelAddColumn: () => void;
  onStartAddColumn: (rowId: number) => void;
  onRemoveRow: (rowId: number) => Promise<void>;
  confirmAction: (message: string, onConfirm: () => void) => void;
}

/**
 * 行ヘッダー(タイトル編集と操作ボタン)を描画する。
 * ほかのユーザーから共有された行では、タイトルの編集と削除を出さず、所有者名を表示する。
 * @param props - `BoardRowHeaderProps`(同ファイル interface を参照)
 * @returns 行ヘッダーの JSX 要素
 */
export function BoardRowHeader({
  row,
  extraActions,
  editingRowTitles,
  onEditingRowTitleChange,
  onSaveRowTitle,
  addingColumnRowId,
  newColumnTitle,
  isSubmittingColumn,
  onNewColumnTitleChange,
  onSubmitAddColumn,
  onCancelAddColumn,
  onStartAddColumn,
  onRemoveRow,
  confirmAction,
}: BoardRowHeaderProps) {
  const me = useCurrentUser();
  const isOwner = isOwnedBy(row.user_id, me);
  const [membersOpen, setMembersOpen] = useState(false);
  const isShared = row.member_count > 0 || !isOwner;
  const canEdit = row.permission === "edit";
  const order = useContext(RowOrderContext);
  const editingTitle = editingRowTitles.get(row.id);

  return (
    <div className="board-row-header">
      {!isOwner ? (
        <div className="board-row-title-group">
          <span className="board-row-title">{row.title}</span>
          <span
            className="row-owner-badge"
            title={`${row.owner_username ?? "不明なユーザー"} さんから共有`}
          >
            {row.owner_username ?? "不明なユーザー"} さんから共有
          </span>
          {!canEdit && (
            <span className="row-owner-badge">
              {row.permission === "comment" ? "コメントのみ" : "閲覧のみ"}
            </span>
          )}
        </div>
      ) : editingTitle !== undefined ? (
        <input
          autoFocus
          className="board-row-title-input"
          value={editingTitle}
          maxLength={MAX_ROW_TITLE_LENGTH}
          onChange={(e) => onEditingRowTitleChange(row.id, e.target.value)}
          onBlur={() => void onSaveRowTitle(row.id)}
          onKeyDown={(e) => {
            if (isSubmitEnter(e)) void onSaveRowTitle(row.id);
            if (isCancelEscape(e)) onEditingRowTitleChange(row.id, null);
          }}
        />
      ) : (
        <button
          type="button"
          className="board-row-title board-title-button"
          title="クリックして編集"
          onClick={() => onEditingRowTitleChange(row.id, row.title)}
        >
          {row.title}
        </button>
      )}
      <div className="board-row-header-actions">
        {extraActions}
        {addingColumnRowId === row.id ? (
          <InlineNameForm
            label="ステータス名"
            maxLength={MAX_COLUMN_TITLE_LENGTH}
            placeholder="ステータス名を入力"
            value={newColumnTitle}
            isSubmitting={isSubmittingColumn}
            onChange={onNewColumnTitleChange}
            onSubmit={onSubmitAddColumn}
            onCancel={onCancelAddColumn}
            className="inline-name-form-row-header"
            inputClassName="board-row-title-input"
          />
        ) : (
          canEdit && (
            <button
              type="button"
              className="btn btn-ghost btn-compact"
              onClick={() => onStartAddColumn(row.id)}
            >
              <Plus size={14} /> ステータスを追加
            </button>
          )
        )}
        {order && (
          <>
            <button
              type="button"
              className="action-btn"
              aria-label={`行「${row.title}」を上へ移動`}
              title="上へ移動"
              disabled={order.isMoving || order.firstRowId === row.id}
              onClick={() => void order.moveRow(row.id, "up")}
            >
              <ArrowUp size={16} />
            </button>
            <button
              type="button"
              className="action-btn"
              aria-label={`行「${row.title}」を下へ移動`}
              title="下へ移動"
              disabled={order.isMoving || order.lastRowId === row.id}
              onClick={() => void order.moveRow(row.id, "down")}
            >
              <ArrowDown size={16} />
            </button>
          </>
        )}
        <button
          type="button"
          className={`btn btn-ghost btn-compact row-share-btn${isShared ? " is-shared" : ""}`}
          onClick={() => setMembersOpen(true)}
          aria-label={`行「${row.title}」の共有`}
          title="共有メンバー"
        >
          <Users size={14} />
          {isShared ? `共有中 ${row.member_count + 1}人` : "共有"}
        </button>
        {isOwner && (
          <button
            type="button"
            className="action-btn"
            aria-label={`行「${row.title}」を削除`}
            onClick={() =>
              confirmAction(
                `「${row.title}」行を削除しますか？配下のすべてのタスクも削除されます。`,
                () => void onRemoveRow(row.id),
              )
            }
          >
            <Trash2 size={16} />
          </button>
        )}
      </div>
      {membersOpen && (
        <RowMembersDialog row={row} onClose={() => setMembersOpen(false)} />
      )}
    </div>
  );
}
