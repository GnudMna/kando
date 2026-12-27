import type { RowPermission } from "@kando/types";
import { MAX_COMMENT_CONTENT_LENGTH } from "@kando/types/validation";
import { useState, useRef, useMemo, useEffect, type ReactNode } from "react";
import { Trash2, Plus, GripVertical } from "lucide-react";
import type { LocalTaskComment, TempId } from "../types";
import { POSITION_GAP } from "../utils/constants";
import { isTemp, tempId } from "../utils/localId";
import type { CommentDraft } from "../utils/taskDrafts";
import { useCurrentUser } from "../context/useCurrentUser";
import { ConfirmDialog } from "./ConfirmDialog";
import { isCancelEscape } from "../utils/keyboard";

const URL_REGEX = /https?:\/\/[^\s<>'"]+/g;

/**
 * 文字列を改行で分割し、`<br>` 要素を挿入した ReactNode 配列を返す。
 * @param segment - 改行分割する文字列
 * @param keyPrefix - key 属性のプレフィックス(重複回避に使用)
 * @returns 改行配置済みの ReactNode 配列
 */
function renderLineBreaks(segment: string, keyPrefix: string): ReactNode[] {
  return segment
    .split("\n")
    .flatMap((line, i, arr) =>
      i < arr.length - 1 ? [line, <br key={`${keyPrefix}-br-${i}`} />] : [line],
    );
}

/**
 * テキスト内の URL をクリック可能な `<a>` リンクに変換した ReactNode 配列を返す。
 * @param text - リンク展開する元のテキスト
 * @returns URL を `<a>` に置換した ReactNode 配列
 */
function renderTextWithLinks(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  URL_REGEX.lastIndex = 0;
  while ((match = URL_REGEX.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(
        ...renderLineBreaks(text.slice(lastIndex, match.index), `${lastIndex}`),
      );
    }
    const url = match[0];
    nodes.push(
      <a
        key={match.index}
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="comment-link"
        onClick={(e) => e.stopPropagation()}
      >
        {url}
      </a>,
    );
    lastIndex = match.index + url.length;
  }
  if (lastIndex < text.length) {
    nodes.push(...renderLineBreaks(text.slice(lastIndex), `${lastIndex}`));
  }
  return nodes;
}

type CommentSortMode = "oldest" | "newest" | "manual";

/**
 * ISO 日時文字列を `ja-JP` ロケールの表示文字列に変換する。
 * @param value - 変換対象の ISO 日時文字列
 * @returns ロケール変換済み表示文字列。変換できない場合は `"時刻不明"`
 */
function formatCommentTimestamp(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "時刻不明";
  }
  return date.toLocaleString("ja-JP", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** `CommentSection` コンポーネントの props。 */
interface CommentSectionProps {
  comments: LocalTaskComment[];
  taskId: number;
  onCommentsChange: (comments: LocalTaskComment[]) => void;
  /** 行の権限。`view` は表示のみ、`comment` は投稿と自分のコメントの編集・削除 */
  permission?: RowPermission;
  /** `comment` 権限のとき、コメントをすぐに投稿する */
  onPostComment?: (content: string) => Promise<void>;
  /** `comment` 権限のとき、自分のコメントをすぐに書き換える */
  onUpdateComment?: (id: number, content: string) => Promise<void>;
  /** `comment` 権限のとき、自分のコメントをすぐに削除する */
  onDeleteComment?: (id: number) => Promise<void>;
  /** 行の所有者は、他人のコメントも削除できる */
  isRowOwner?: boolean;
  /** 追加欄・編集欄の入力内容が変わるたびに呼ぶ */
  onDraftChange?: (draft: CommentDraft) => void;
}

/**
 * コメントの表示・追加・編集・削除・並び替えを担当するコンポーネント。
 *
 * 「古い順／最新順」は表示専用ソート。保存時は `comments` 配列の順序が
 * DB の `position`(インデックス由来)になるため、表示順と永続化順は一致しない。
 *
 * @param comments - 表示・編集対象のコメント配列
 * @param taskId - 親タスク ID(新規コメント作成時に使用)
 * @param onCommentsChange - コメント配列を更新するコールバック
 * @param isRowOwner - ログインユーザーが行の所有者か
 * @param onDraftChange - 未確定の入力内容を親へ知らせるコールバック
 * @returns コメントセクションの JSX 要素
 */
export function CommentSection({
  comments,
  taskId,
  onCommentsChange,
  permission = "edit",
  onPostComment,
  onUpdateComment,
  onDeleteComment,
  isRowOwner = false,
  onDraftChange,
}: CommentSectionProps) {
  const canEdit = permission === "edit";
  const currentUser = useCurrentUser();
  const [actionError, setActionError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  // 実際の可否はサーバーが判定する。ここでは操作の出し分けだけを行う
  const canEditContent = (comment: LocalTaskComment) => {
    if (permission === "view") return false;
    if (isTemp(comment.id)) return true;
    if (comment.user_id === null) return canEdit;
    return comment.user_id === currentUser?.id;
  };
  const canDelete = (comment: LocalTaskComment) =>
    isRowOwner || canEditContent(comment);

  const showActionError = (err: unknown) =>
    setActionError(err instanceof Error ? err.message : "操作に失敗しました");
  const [posting, setPosting] = useState(false);
  const [postError, setPostError] = useState<string | null>(null);
  const [commentSortMode, setCommentSortMode] =
    useState<CommentSortMode>("newest");
  const commentDragFromIndex = useRef<number | null>(null);
  const [commentDragOverIndex, setCommentDragOverIndex] = useState<
    number | null
  >(null);
  const [editingCommentId, setEditingCommentId] = useState<
    number | TempId | null
  >(null);
  const [editingCommentContent, setEditingCommentContent] = useState("");
  const [newCommentContent, setNewCommentContent] = useState("");
  const [addingComment, setAddingComment] = useState(false);

  useEffect(() => {
    onDraftChange?.({
      newContent: addingComment ? newCommentContent : "",
      editing:
        editingCommentId === null
          ? null
          : { id: editingCommentId, content: editingCommentContent },
    });
  }, [
    onDraftChange,
    addingComment,
    newCommentContent,
    editingCommentId,
    editingCommentContent,
  ]);

  /**
   * 入力テキストから新規コメントを作成してリストに追加する。
   */
  const addComment = () => {
    const content = newCommentContent.trim();
    if (!content || posting) return;

    if (!canEdit) {
      // タスク全体の保存はできないため、コメントだけを投稿する。失敗時は入力を残す
      setPosting(true);
      setPostError(null);
      void onPostComment?.(content)
        .then(() => {
          setNewCommentContent("");
          setAddingComment(false);
        })
        .catch((err: unknown) => {
          setPostError(
            err instanceof Error ? err.message : "投稿に失敗しました",
          );
        })
        .finally(() => setPosting(false));
      return;
    }

    const newComment: LocalTaskComment = {
      id: tempId(),
      task_id: taskId,
      content,
      created_at: new Date().toISOString(),
      position: (comments.length + 1) * POSITION_GAP,
      user_id: currentUser?.id ?? null,
      author_name: currentUser?.username ?? null,
    };
    onCommentsChange([...comments, newComment]);
    setNewCommentContent("");
    setAddingComment(false);
  };

  /**
   * コメントのインライン編集を開始する。別のコメントを編集中なら、その内容を先に確定する。
   * `comment` 権限では確定がすぐ投稿になるため、変更がある間は切り替えない。
   * @param commentId - 編集対象コメント ID
   * @param content - 編集初期内容
   */
  const beginCommentEdit = (commentId: number | TempId, content: string) => {
    if (editingCommentId !== null) {
      if (canEdit) {
        saveCommentEdit(editingCommentId);
      } else {
        const current = comments.find((c) => c.id === editingCommentId);
        const edited = editingCommentContent.trim();
        if (current && edited && edited !== current.content) {
          setActionError(
            "編集中のコメントを、保存するかキャンセルしてください。",
          );
          return;
        }
        setActionError(null);
      }
    }
    setEditingCommentId(commentId);
    setEditingCommentContent(content);
  };

  /**
   * 編集内容をコメント配列に保存してインライン編集を終了する。
   * 内容が空の場合は保存せず履歴を維持する。
   * @param commentId - 保存対象コメント ID
   */
  const saveCommentEdit = (commentId: number | TempId) => {
    const content = editingCommentContent.trim();
    if (!content) {
      setEditingCommentId(null);
      setEditingCommentContent("");
      return;
    }
    if (!canEdit) {
      // 失敗したときは入力を残すため、成功してから編集を閉じる
      if (typeof commentId !== "number") return;
      setActionError(null);
      void onUpdateComment?.(commentId, content)
        .then(cancelCommentEdit)
        .catch(showActionError);
      return;
    }
    onCommentsChange(
      comments.map((comment) =>
        comment.id === commentId ? { ...comment, content } : comment,
      ),
    );
    setEditingCommentId(null);
    setEditingCommentContent("");
  };

  /**
   * インライン編集をキャンセルして編集状態をリセットする。
   */
  const cancelCommentEdit = () => {
    setActionError(null);
    setEditingCommentId(null);
    setEditingCommentContent("");
  };

  /**
   * 指定 ID のコメントをリストから削除する。
   * @param commentId - 削除対象コメント ID
   */
  const removeComment = (commentId: number | TempId) => {
    if (!canEdit) {
      // すぐに削除されて取り消せないため、確認を挟む
      if (typeof commentId === "number") setDeletingId(commentId);
      return;
    }
    onCommentsChange(comments.filter((comment) => comment.id !== commentId));
    if (editingCommentId === commentId) {
      cancelCommentEdit();
    }
  };

  /**
   * ソートモードに応じた表示用コメント配列を返す。
   * manual モードは元の順を保持し、oldest/newest は作成日時でソートする。
   * いずれも表示専用であり、`comments` 本体の配列順は変更しない。
   */
  const visibleComments = useMemo(() => {
    const withIndex = comments.map((comment, index) => ({
      comment,
      index,
    }));

    if (commentSortMode === "manual") {
      return withIndex;
    }

    const direction = commentSortMode === "newest" ? -1 : 1;
    return [...withIndex].sort((a, b) => {
      const rawA = new Date(a.comment.created_at).getTime();
      const rawB = new Date(b.comment.created_at).getTime();
      const timeA = Number.isFinite(rawA) ? rawA : 0;
      const timeB = Number.isFinite(rawB) ? rawB : 0;

      if (timeA !== timeB) {
        return (timeA - timeB) * direction;
      }
      return a.index - b.index;
    });
  }, [comments, commentSortMode]);

  /**
   * 手動ソートモードのときだけコメントの順序を入れ替える。
   * @param fromIndex - 移動元インデックス
   * @param toIndex - 移動先インデックス
   */
  const moveCommentInManualMode = (fromIndex: number, toIndex: number) => {
    if (commentSortMode !== "manual" || fromIndex === toIndex) return;

    const newComments = [...comments];
    const [moved] = newComments.splice(fromIndex, 1);
    newComments.splice(toIndex, 0, moved);
    onCommentsChange(newComments);
  };

  return (
    <div className="modal-section modal-section-comments">
      <label className="modal-label">コメント</label>

      <div
        className="comment-sort-controls"
        role="group"
        aria-label="コメント表示順を選択"
      >
        <button
          type="button"
          className={`btn btn-compact ${commentSortMode === "oldest" ? "btn-primary" : ""}`}
          onClick={() => setCommentSortMode("oldest")}
          aria-pressed={commentSortMode === "oldest"}
        >
          古い順
        </button>
        <button
          type="button"
          className={`btn btn-compact ${commentSortMode === "newest" ? "btn-primary" : ""}`}
          onClick={() => setCommentSortMode("newest")}
          aria-pressed={commentSortMode === "newest"}
        >
          最新順
        </button>
        {canEdit && (
          <button
            type="button"
            className={`btn btn-compact ${commentSortMode === "manual" ? "btn-primary" : ""}`}
            onClick={() => setCommentSortMode("manual")}
            aria-pressed={commentSortMode === "manual"}
          >
            手動順
          </button>
        )}
      </div>

      {commentSortMode === "manual" && (
        <span className="text-muted">
          手動順ではコメントをドラッグして並び替えできます
        </span>
      )}

      {visibleComments.length === 0 ? (
        <span className="text-muted">コメントはまだありません</span>
      ) : (
        <div className="task-comments">
          {/* visibleIndex は表示順、index は comments 配列内の実インデックス(DnD で使用) */}
          {visibleComments.map(({ comment, index }, visibleIndex) => (
            <div
              key={comment.id}
              className={[
                "task-comment-item",
                commentSortMode === "manual" ? "comment-manual" : "",
                commentDragOverIndex === visibleIndex
                  ? "comment-drag-over"
                  : "",
              ]
                .join(" ")
                .trim()}
              draggable={commentSortMode === "manual"}
              onDragStart={(e) => {
                if (commentSortMode !== "manual") return;
                e.dataTransfer.effectAllowed = "move";
                commentDragFromIndex.current = index;
              }}
              onDragOver={(e) => {
                if (commentSortMode !== "manual") return;
                e.preventDefault();
                setCommentDragOverIndex(visibleIndex);
              }}
              onDrop={(e) => {
                if (commentSortMode !== "manual") return;
                e.preventDefault();
                if (commentDragFromIndex.current === null) return;
                moveCommentInManualMode(commentDragFromIndex.current, index);
                commentDragFromIndex.current = null;
                setCommentDragOverIndex(null);
              }}
              onDragEnd={() => {
                commentDragFromIndex.current = null;
                setCommentDragOverIndex(null);
              }}
            >
              <div className="task-comment-header">
                <div className="task-comment-meta">
                  {commentSortMode === "manual" && (
                    <span className="comment-drag-handle" aria-hidden="true">
                      <GripVertical size={12} />
                    </span>
                  )}
                  <span className="task-comment-author">
                    {comment.author_name ?? "投稿者不明"}
                  </span>
                  <span className="task-comment-time">
                    {formatCommentTimestamp(comment.created_at)}
                  </span>
                </div>
                {canDelete(comment) && (
                  <button
                    type="button"
                    className="checklist-del modal-del-btn"
                    onClick={() => removeComment(comment.id)}
                    aria-label={`コメント「${comment.content}」を削除`}
                  >
                    <Trash2 size={12} />
                  </button>
                )}
              </div>

              {editingCommentId === comment.id ? (
                <div className="add-sub-form" style={{ marginTop: "0.2rem" }}>
                  <textarea
                    className="task-content-input"
                    style={{ resize: "vertical" }}
                    rows={3}
                    maxLength={MAX_COMMENT_CONTENT_LENGTH}
                    autoFocus
                    value={editingCommentContent}
                    onChange={(e) => setEditingCommentContent(e.target.value)}
                    onKeyDown={(e) => {
                      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                        saveCommentEdit(comment.id);
                      }
                      if (isCancelEscape(e)) {
                        e.preventDefault();
                        cancelCommentEdit();
                      }
                    }}
                  />
                  <div className="form-actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{
                        padding: "0.25rem 0.5rem",
                        fontSize: "0.75rem",
                      }}
                      onClick={() => saveCommentEdit(comment.id)}
                    >
                      保存
                    </button>
                    <button
                      type="button"
                      className="btn"
                      style={{
                        padding: "0.25rem 0.5rem",
                        fontSize: "0.75rem",
                      }}
                      onClick={cancelCommentEdit}
                    >
                      キャンセル
                    </button>
                  </div>
                </div>
              ) : !canEditContent(comment) ? (
                <div className="task-comment-content-btn">
                  {renderTextWithLinks(comment.content)}
                </div>
              ) : (
                <div
                  className="task-comment-content-btn"
                  onClick={(e) => {
                    if ((e.target as HTMLElement).tagName !== "A") {
                      beginCommentEdit(comment.id, comment.content);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      beginCommentEdit(comment.id, comment.content);
                    }
                  }}
                  role="button"
                  tabIndex={0}
                  title="クリックして編集"
                >
                  {renderTextWithLinks(comment.content)}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {(postError ?? actionError) && (
        <p className="login-error" role="alert">
          {postError ?? actionError}
        </p>
      )}

      {deletingId !== null && (
        <ConfirmDialog
          message="このコメントを削除しますか？"
          onConfirm={() => {
            setDeletingId(null);
            setActionError(null);
            void onDeleteComment?.(deletingId).catch(showActionError);
          }}
          onCancel={() => setDeletingId(null)}
        />
      )}

      {permission === "view" ? null : addingComment ? (
        <div className="add-sub-form" style={{ marginTop: "0.5rem" }}>
          <textarea
            autoFocus
            rows={3}
            maxLength={MAX_COMMENT_CONTENT_LENGTH}
            placeholder="コメントを入力..."
            className="task-content-input"
            style={{ resize: "vertical" }}
            value={newCommentContent}
            onChange={(e) => setNewCommentContent(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                addComment();
              }
              if (isCancelEscape(e)) {
                e.preventDefault();
                setAddingComment(false);
                setNewCommentContent("");
              }
            }}
          />
          <div className="form-actions">
            <button
              type="button"
              className="btn btn-primary"
              style={{ padding: "0.25rem 0.5rem", fontSize: "0.75rem" }}
              onClick={addComment}
              disabled={posting}
            >
              追加
            </button>
            <button
              type="button"
              className="btn"
              style={{ padding: "0.25rem 0.5rem", fontSize: "0.75rem" }}
              onClick={() => {
                setAddingComment(false);
                setNewCommentContent("");
              }}
            >
              キャンセル
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="text-btn text-muted"
          style={{ marginTop: "0.5rem" }}
          onClick={() => {
            setAddingComment(true);
            setNewCommentContent("");
          }}
        >
          <Plus size={12} /> コメントを追加
        </button>
      )}
    </div>
  );
}
