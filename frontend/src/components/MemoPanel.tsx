import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { Plus, Trash2, X, FileText, Users } from "lucide-react";
import {
  fetchMemo,
  updateMemo,
  type MemoPermission,
  type MemoSummary,
} from "../api/memos";
import { ApiError } from "../api/client";
import { queryKeys } from "../api/queryKeys";
import {
  createDraftId,
  forgetPendingSave,
  registerPendingSaveFlusher,
  trackPendingSave,
} from "../api/pendingSaves";
import { useQueryClient } from "@tanstack/react-query";
import {
  MAX_MEMO_CONTENT_LENGTH,
  MAX_MEMO_TITLE_LENGTH,
  MEMO_PERMISSIONS,
} from "@kando/types/validation";
import {
  useMemoDetailQuery,
  useMemoMutations,
  useMemosQuery,
} from "../hooks/useMemos";
import { ConfirmDialog } from "./ConfirmDialog";
import { useDraggable } from "../hooks/useDraggable";
import { useAppNavigation } from "../context/useAppNavigation";
import { useCurrentUser } from "../context/useCurrentUser";
import { canManageMemo, isOwnedBy } from "../utils/ownership";

const memoDateFormatter = new Intl.DateTimeFormat("ja-JP", {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/**
 * ISO 日時文字列をメモ一覧向けの短い表示形式へ変換する。
 * @param iso - ISO 8601 形式の日時文字列
 * @returns `ja-JP` ロケールの表示文字列
 */
function formatDate(iso: string): string {
  return memoDateFormatter.format(new Date(iso));
}

/** `MemoPanel` コンポーネントの props。 */
interface MemoPanelProps {
  /** パネルを閉じるコールバック */
  onClose: () => void;
}

const AUTOSAVE_DELAY_MS = 800;
// fetch の keepalive はリクエストボディが 64KB を超えると拒否される(余裕を持たせた上限)
const KEEPALIVE_MAX_BYTES = 60 * 1024;
const textEncoder = new TextEncoder();

type MemoDraft = {
  id: number;
  title: string;
  content: string;
};

function resolveInitialTarget(
  memos: MemoSummary[],
  initialMemoId?: number,
): MemoSummary | null {
  if (memos.length === 0) return null;
  if (initialMemoId != null) {
    return memos.find((m) => m.id === initialMemoId) ?? memos[0];
  }
  return memos[0];
}

const PERMISSION_LABELS: Record<MemoPermission, string> = {
  view: "閲覧のみ",
  edit: "編集可",
  manage: "管理 (削除・共有設定も可)",
};

/** 作成者以外に表示する、権限ごとにできることの説明 */
const PERMISSION_NOTES: Record<MemoPermission, string> = {
  view: "閲覧のみできます。",
  edit: "編集できますが、削除と関連タスクの変更はできません。",
  manage: "編集・削除と、共有設定の変更ができます。",
};

/** `MemoShareControl` コンポーネントの props。 */
interface MemoShareControlProps {
  memo: MemoSummary;
  isOwner: boolean;
  canManage: boolean;
  pending: boolean;
  onChange: (shared: boolean, permission?: MemoPermission) => void;
}

/**
 * メモの共有設定。作成者と管理権限を持つユーザーには共有の切り替えと権限の選択を、
 * 共有されたメモでは作成者名と自分ができることを表示する。
 * @param props - `MemoShareControlProps`(同ファイル interface を参照)
 * @returns 共有設定の JSX 要素
 */
function MemoShareControl({
  memo,
  isOwner,
  canManage,
  pending,
  onChange,
}: MemoShareControlProps) {
  return (
    <>
      {!isOwner && (
        <p className="memo-share-note">
          <Users size={12} aria-hidden="true" />
          {memo.owner_username} さんが共有したメモです。
          {PERMISSION_NOTES[memo.shared_permission]}
        </p>
      )}
      {canManage && (
        <div className="memo-share-settings">
          <label className="memo-share-toggle">
            <input
              type="checkbox"
              checked={memo.shared}
              disabled={pending}
              onChange={(e) => onChange(e.target.checked)}
            />
            <span>
              共有する
              <span className="memo-share-hint">
                関連タスクの行のメンバーが対象です
              </span>
            </span>
          </label>
          {memo.shared && (
            <label className="memo-share-permission">
              共有相手の権限
              <select
                value={memo.shared_permission}
                disabled={pending}
                onChange={(e) =>
                  onChange(true, e.target.value as MemoPermission)
                }
              >
                {MEMO_PERMISSIONS.map((permission) => (
                  <option key={permission} value={permission}>
                    {PERMISSION_LABELS[permission]}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
    </>
  );
}

/**
 * メモ帳パネル。
 * メモの一覧・作成・編集・削除・自動保存と共有設定を提供する。
 * ほかのユーザーから共有されたメモでできる操作は、共有相手の権限 (閲覧・編集・管理) で決まる。
 * @param onClose - パネルを閉じるコールバック
 * @returns メモ帳パネルの JSX 要素
 */
export function MemoPanel({ onClose }: MemoPanelProps) {
  const { data: memos = [], isLoading, error: queryError } = useMemosQuery();
  const queryClient = useQueryClient();
  const { create, update, remove, setShared } = useMemoMutations();
  const me = useCurrentUser();
  const { activeMemoId, openTask, registerSelectMemoHandler } =
    useAppNavigation();
  const updateMutationRef = useRef(update);
  const createMutationRef = useRef(create);
  const removeMutationRef = useRef(remove);

  useEffect(() => {
    updateMutationRef.current = update;
    createMutationRef.current = create;
    removeMutationRef.current = remove;
  }, [update, create, remove]);

  const initialTarget = useMemo(
    () => resolveInitialTarget(memos, activeMemoId ?? undefined),
    [memos, activeMemoId],
  );

  const [selectedOverride, setSelectedOverride] = useState<number | null>(null);
  // ユーザーが選んだのではなく、最初に表示したために固定したメモの ID
  const [autoSelectedId, setAutoSelectedId] = useState<number | null>(null);
  const [userDraft, setUserDraft] = useState<MemoDraft | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MemoSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<{
    memoId: number;
    message: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);

  // 選んでいなくても最初に表示したメモに固定する。一覧は更新日時順のため、
  // 固定しないと他の更新で先頭が入れ替わったときに編集中のメモが切り替わる
  if (selectedOverride === null && initialTarget !== null) {
    setSelectedOverride(initialTarget.id);
    setAutoSelectedId(initialTarget.id);
  }
  // 再取得前の古い一覧で固定した場合などに備え、そのメモが一覧から消えて未入力なら選び直す
  if (
    selectedOverride !== null &&
    selectedOverride === autoSelectedId &&
    userDraft?.id !== selectedOverride &&
    !memos.some((m) => m.id === selectedOverride)
  ) {
    setSelectedOverride(null);
    setAutoSelectedId(null);
  }

  const selectedId = selectedOverride ?? initialTarget?.id ?? null;
  // 本文は一覧に含まれないため個別取得する。取得できるまで編集・保存は行わない
  const { data: detail, error: detailError } = useMemoDetailQuery(selectedId);
  const selectedDetail = detail?.id === selectedId ? detail : null;
  const draft = userDraft?.id === selectedId ? userDraft : null;
  const ready = draft !== null || selectedDetail !== null;
  const selectedSummary = memos.find((m) => m.id === selectedId) ?? null;
  const editTitle = draft?.title ?? selectedDetail?.title ?? "";
  const editContent = draft?.content ?? selectedDetail?.content ?? "";

  const autosaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedRef = useRef<{ title: string; content: string } | null>(null);
  // 編集内容の土台にしたメモごとの revision。保存成功で更新し、競合しても古いまま残して上書きを防ぐ
  const revisionRef = useRef(new Map<number, number>());
  const selectedIdRef = useRef<number | null>(null);
  const draftRef = useRef({ title: "", content: "" });
  // 保存リクエストを直列化するためのチェーン(古いリクエストが後着して上書きするのを防ぐ)
  const saveChainRef = useRef<Promise<unknown>>(Promise.resolve());
  const pendingSavesRef = useRef(0);
  // メモごとの未完了の保存数。離脱時の送信で、先に通る保存分だけ revision を進めるために使う
  const pendingByMemoRef = useRef(new Map<number, number>());
  const saveErrorRef = useRef(saveError);
  // 画面の入力の ID。選び直すたびに取り直し、保存の失敗をどの入力のものか区別する
  const draftIdRef = useRef(0);
  // pagehide で送信した内容。bfcache から復元されたとき、サーバーの内容と照合して revision を合わせる
  const leaveSentRef = useRef<{
    memoId: number;
    title: string;
    content: string;
  } | null>(null);

  const selectedMemo = selectedSummary;
  const readOnly =
    selectedMemo !== null &&
    !isOwnedBy(selectedMemo.user_id, me) &&
    selectedMemo.shared_permission === "view";
  const memosRef = useRef(memos);
  const loading = isLoading;
  const displayError =
    error ??
    saveError?.message ??
    (queryError instanceof Error
      ? queryError.message
      : queryError
        ? "取得に失敗しました"
        : detailError instanceof Error
          ? detailError.message
          : detailError
            ? "取得に失敗しました"
            : null);

  useEffect(() => {
    selectedIdRef.current = selectedId;
    // 選び直しでは switchTo を通らないため、前のメモの保存済み状態をここで捨てる
    savedRef.current = null;
    draftIdRef.current = createDraftId();
  }, [selectedId]);

  useEffect(() => {
    saveErrorRef.current = saveError;
  }, [saveError]);

  useEffect(() => {
    draftRef.current = { title: editTitle, content: editContent };
  }, [editTitle, editContent]);

  useEffect(() => {
    if (selectedId === null || !selectedDetail) return;
    // 初回、または未編集のまま詳細が更新されたときだけ、保存済み状態と revision を詳細に合わせる。
    // 編集中(draft あり)は土台の revision を保ち、先に入った他の変更を上書きさせない
    const known = revisionRef.current.get(selectedId);
    // 自分の保存より前の内容が遅れて届いた場合に戻さないよう、revision が進んだときだけ反映する
    if (known !== undefined && selectedDetail.revision > known) {
      // 入力をすべて保存し終えたあとに他のブラウザで更新された場合は、入力内容を捨てて最新を表示する
      const saved = savedRef.current;
      const settled =
        draft !== null &&
        saved !== null &&
        draft.title === saved.title &&
        draft.content === saved.content &&
        (pendingByMemoRef.current.get(selectedId) ?? 0) === 0;
      if (settled) {
        setUserDraft(null);
        return;
      }
    }
    if (
      savedRef.current === null ||
      (draft === null && known !== selectedDetail.revision)
    ) {
      savedRef.current = {
        title: selectedDetail.title,
        content: selectedDetail.content,
      };
      revisionRef.current.set(selectedId, selectedDetail.revision);
    }
  }, [selectedId, selectedDetail, draft]);

  /** 別メモへ選択を切り替える。保存済み状態は本文の取得完了後に確定する。 */
  const switchTo = useCallback((id: number | null) => {
    setSelectedOverride(id);
    setAutoSelectedId(null);
    setUserDraft(null);
    savedRef.current = null;
    draftIdRef.current = createDraftId();
  }, []);

  /**
   * メモを保存する。リクエストは直列化され、先に発行した保存が必ず先に完了する。
   * 失敗時は `saveError` に記録し、`savedRef` を更新しない(未保存のまま残す)。
   * @param memoId - 保存対象のメモ ID
   * @param title - 保存するタイトル
   * @param content - 保存する内容
   * @returns 保存の完了。失敗しても reject せず `false` を返す(セッション切れは確認の対象外で `true`)
   */
  const persist = useCallback(
    (memoId: number, title: string, content: string): Promise<boolean> => {
      pendingSavesRef.current += 1;
      pendingByMemoRef.current.set(
        memoId,
        (pendingByMemoRef.current.get(memoId) ?? 0) + 1,
      );
      setSaving(true);
      const draftId = draftIdRef.current;
      const run = async () => {
        try {
          const revision = revisionRef.current.get(memoId);
          if (revision === undefined) {
            throw new Error("メモの読み込みが完了していません");
          }
          const saved = await updateMutationRef.current.mutateAsync({
            id: memoId,
            patch: { title, content, revision },
          });
          revisionRef.current.set(memoId, saved.revision);
          // 保存中に別メモへ切り替わっていた場合、現在のメモの保存済み状態を壊さない
          if (selectedIdRef.current === memoId) {
            savedRef.current = { title, content };
          }
          setSaveError((prev) => (prev?.memoId === memoId ? null : prev));
          return true;
        } catch (err) {
          const label =
            memosRef.current.find((m) => m.id === memoId)?.title.trim() ||
            "無題のメモ";
          const conflict = err instanceof ApiError && err.status === 409;
          // 403 は権限が下げられた場合。一覧を取り直して画面の操作を権限に合わせる
          if (conflict || (err instanceof ApiError && err.status === 403)) {
            // 最新の内容を取り直す。入力中の内容と revision はそのまま残し、上書き保存はしない
            void queryClient.invalidateQueries({
              queryKey: queryKeys.memos.detail(memoId),
            });
            void queryClient.invalidateQueries({
              queryKey: queryKeys.memos.list(),
            });
          }
          const reason = err instanceof Error ? err.message : "不明なエラー";
          setSaveError({
            memoId,
            message: conflict
              ? `「${label}」は他の場所で先に更新されたため保存していません。別のメモを選んでから開き直すと最新の内容を読み込みます(この入力は破棄されます)`
              : `「${label}」の保存に失敗しました(${reason})。内容は保存されていません`,
          });
          // 401 はログイン画面に戻るため、ログアウト前の確認はしない
          if (err instanceof ApiError && err.status === 401) return true;
          // 保存中に保存済みの内容へ戻されていれば、失われる入力はない
          return (
            draftId === draftIdRef.current &&
            pendingByMemoRef.current.get(memoId) === 1 &&
            savedRef.current?.title === draftRef.current.title &&
            savedRef.current?.content === draftRef.current.content
          );
        } finally {
          pendingSavesRef.current -= 1;
          pendingByMemoRef.current.set(
            memoId,
            (pendingByMemoRef.current.get(memoId) ?? 1) - 1,
          );
          if (pendingSavesRef.current === 0) setSaving(false);
        }
      };
      const next = saveChainRef.current.then(run);
      saveChainRef.current = next;
      trackPendingSave(memoId, draftId, next);
      return next;
    },
    [queryClient],
  );

  /** 入力が保存済みの内容へ戻されていれば、その入力の失敗の記録を消す。 */
  const forgetRevertedFailure = useCallback((memoId: number) => {
    if ((pendingByMemoRef.current.get(memoId) ?? 0) === 0) {
      forgetPendingSave(memoId, draftIdRef.current);
    }
  }, []);

  const scheduleAutosave = useCallback(() => {
    if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
    autosaveTimer.current = setTimeout(() => {
      autosaveTimer.current = null;
      const memoId = selectedIdRef.current;
      const { title, content } = draftRef.current;
      if (memoId === null || !savedRef.current) return;
      if (
        savedRef.current?.title === title &&
        savedRef.current?.content === content
      ) {
        forgetRevertedFailure(memoId);
        return;
      }
      void persist(memoId, title, content);
    }, AUTOSAVE_DELAY_MS);
  }, [persist, forgetRevertedFailure]);

  const flushPendingSave = useCallback((): Promise<boolean> | undefined => {
    if (autosaveTimer.current) {
      clearTimeout(autosaveTimer.current);
      autosaveTimer.current = null;
    }
    const memoId = selectedIdRef.current;
    const { title, content } = draftRef.current;
    if (memoId === null || !savedRef.current) return;
    if (
      savedRef.current.title === title &&
      savedRef.current.content === content
    ) {
      forgetRevertedFailure(memoId);
      return;
    }
    return persist(memoId, title, content);
  }, [persist, forgetRevertedFailure]);

  const handleSelect = useCallback(
    (memo: MemoSummary) => {
      void flushPendingSave();
      switchTo(memo.id);
    },
    [flushPendingSave, switchTo],
  );

  const handleTitleChange = useCallback(
    (value: string) => {
      if (selectedId === null) return;
      setUserDraft((prev) => ({
        id: selectedId,
        title: value,
        content: prev?.content ?? editContent,
      }));
      draftRef.current = { title: value, content: draftRef.current.content };
      scheduleAutosave();
    },
    [selectedId, editContent, scheduleAutosave],
  );

  const handleContentChange = useCallback(
    (value: string) => {
      if (selectedId === null) return;
      setUserDraft((prev) => ({
        id: selectedId,
        title: prev?.title ?? editTitle,
        content: value,
      }));
      draftRef.current = { title: draftRef.current.title, content: value };
      scheduleAutosave();
    },
    [selectedId, editTitle, scheduleAutosave],
  );

  const handleCreate = useCallback(async () => {
    try {
      const memo = await createMutationRef.current.mutateAsync({
        title: "新しいメモ",
        content: "",
      });
      // 作成の応答待ちの間の入力も含めて、切り替える直前に保存する
      void flushPendingSave();
      switchTo(memo.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "作成に失敗しました");
    }
  }, [flushPendingSave, switchTo]);

  const handleDelete = useCallback(
    async (id: number) => {
      try {
        await removeMutationRef.current.mutateAsync(id);
        // 削除したメモの保存失敗は、ログアウト前の確認に含めない
        forgetPendingSave(id);
        const next = memos.filter((m) => m.id !== id);
        if (selectedId === id) {
          switchTo(next[0]?.id ?? null);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "削除に失敗しました");
      }
    },
    [memos, selectedId, switchTo],
  );

  const handleShareChange = useCallback(
    async (memo: MemoSummary, shared: boolean, permission?: MemoPermission) => {
      setError(null);
      // 共有を解除すると保存できなくなることがあるため、未保存の入力を先に保存する
      await flushPendingSave();
      await saveChainRef.current;
      try {
        await setShared.mutateAsync({ id: memo.id, shared, permission });
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "共有設定の変更に失敗しました",
        );
        return;
      }
      // 作成者以外が共有を解除すると見られなくなるため、一覧から外す
      if (!shared && !isOwnedBy(memo.user_id, me)) {
        queryClient.removeQueries({
          queryKey: queryKeys.memos.detail(memo.id),
        });
        queryClient.setQueryData<MemoSummary[]>(queryKeys.memos.list(), (old) =>
          old?.filter((m) => m.id !== memo.id),
        );
        switchTo(memosRef.current.find((m) => m.id !== memo.id)?.id ?? null);
      }
    },
    [flushPendingSave, setShared, me, queryClient, switchTo],
  );

  useEffect(() => {
    const unregister = registerPendingSaveFlusher(
      () => void flushPendingSave(),
    );
    return () => {
      unregister();
      void flushPendingSave();
    };
  }, [flushPendingSave]);

  useEffect(() => {
    // 未保存の入力があるかと、keepalive(上限 64KB)で送れる大きさかを判定する
    const readLeaveState = () => {
      const memoId = selectedIdRef.current;
      const { title, content } = draftRef.current;
      const saved = savedRef.current;
      const dirty =
        memoId !== null &&
        saved !== null &&
        (saved.title !== title || saved.content !== content);
      // 送信中・待機中の保存が成功すると revision がその数だけ進むため、先回りして加える。
      // 加えないと、先の保存が通ったあとに届いた送信が 409 になり、最後の編集が失われる。
      // 先の保存が失敗した場合や、送信が追い越した場合は 409 になりうる(上書きはしない)
      const baseRevision =
        memoId !== null ? revisionRef.current.get(memoId) : undefined;
      const revision =
        memoId !== null && baseRevision !== undefined
          ? baseRevision + (pendingByMemoRef.current.get(memoId) ?? 0)
          : undefined;
      const keepaliveSendable =
        dirty &&
        revision !== undefined &&
        textEncoder.encode(JSON.stringify({ title, content, revision }))
          .length <= KEEPALIVE_MAX_BYTES;
      return { memoId, title, content, revision, dirty, keepaliveSendable };
    };
    // 保存失敗が通知済み、または keepalive で送れない大きさの場合は、
    // 離脱前にブラウザの確認ダイアログで警告する
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      const { dirty, keepaliveSendable } = readLeaveState();
      if (dirty && (saveErrorRef.current || !keepaliveSendable)) {
        e.preventDefault();
      }
    };
    // 離脱が確定した pagehide で、デバウンス待ちや保存失敗中の入力を keepalive で一度だけ送り直す。
    // beforeunload は確認ダイアログでキャンセルされうるため、送信には使わない
    const handlePageHide = () => {
      const { memoId, title, content, revision, dirty, keepaliveSendable } =
        readLeaveState();
      if (
        memoId !== null &&
        revision !== undefined &&
        dirty &&
        keepaliveSendable
      ) {
        leaveSentRef.current = { memoId, title, content };
        void updateMemo(
          memoId,
          { title, content, revision },
          { keepalive: true },
        ).catch(() => {});
      }
    };
    // bfcache から復元されたとき、pagehide の送信でサーバー側の revision が進んでいても
    // 手元の revisionRef は古いままなので、詳細を取り直して合わせる。
    // サーバーの内容が pagehide で送った内容と一致するときだけ合わせる(他の場所の更新は 409 で検知させる)。
    // 復元後の入力は savedRef との差分として、通常どおり次の保存で送られる
    const handlePageShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      const sent = leaveSentRef.current;
      leaveSentRef.current = null;
      if (sent === null) return;
      void fetchMemo(sent.memoId)
        .then((memo) => {
          queryClient.setQueryData(queryKeys.memos.detail(sent.memoId), memo);
          if (memo.title !== sent.title || memo.content !== sent.content) {
            return;
          }
          revisionRef.current.set(sent.memoId, memo.revision);
          if (selectedIdRef.current === sent.memoId) {
            savedRef.current = { title: sent.title, content: sent.content };
          }
        })
        .catch(() => {
          setError(
            "ページの復元後にメモの最新の内容を取得できませんでした。保存できない場合は、ページを再読み込みしてください",
          );
        });
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    window.addEventListener("pagehide", handlePageHide);
    window.addEventListener("pageshow", handlePageShow);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      window.removeEventListener("pagehide", handlePageHide);
      window.removeEventListener("pageshow", handlePageShow);
    };
  }, [queryClient]);

  useEffect(() => {
    memosRef.current = memos;
  }, [memos]);

  useEffect(() => {
    return registerSelectMemoHandler((memoId) => {
      const target = memosRef.current.find((m) => m.id === memoId);
      if (target) handleSelect(target);
    });
  }, [registerSelectMemoHandler, handleSelect]);

  const { containerRef, onHandleMouseDown, posStyle, isDragging } =
    useDraggable();

  return (
    <div
      className="memo-panel"
      role="dialog"
      aria-label="メモ帳"
      style={posStyle}
      ref={containerRef}
    >
      <div
        className="memo-panel-header drag-handle"
        onMouseDown={onHandleMouseDown}
        style={{ cursor: isDragging ? "grabbing" : "grab" }}
      >
        <div className="memo-panel-title">
          <FileText size={16} aria-hidden="true" />
          <span>メモ帳</span>
          {saving && (
            <span className="memo-saving-indicator" aria-live="polite">
              保存中…
            </span>
          )}
        </div>
        <div className="memo-panel-actions">
          <button
            type="button"
            className="btn memo-add-btn"
            onClick={() => void handleCreate()}
            aria-label="新しいメモを作成"
            title="新しいメモ"
          >
            <Plus size={15} />
          </button>
          <button
            type="button"
            className="btn memo-close-btn"
            onClick={onClose}
            aria-label="メモ帳を閉じる"
            title="閉じる"
          >
            <X size={15} />
          </button>
        </div>
      </div>

      {displayError && (
        <div className="memo-error" role="alert">
          {displayError}
          <button
            type="button"
            className="memo-error-dismiss"
            onClick={() => {
              setError(null);
              setSaveError(null);
            }}
            aria-label="エラーを閉じる"
          >
            <X size={12} />
          </button>
        </div>
      )}

      <div className="memo-panel-body">
        <div className="memo-list" role="list" aria-label="メモ一覧">
          {loading && <div className="memo-list-empty">読み込み中…</div>}
          {!loading && memos.length === 0 && (
            <div className="memo-list-empty">
              メモがありません。「＋」で作成してください。
            </div>
          )}
          {memos.map((memo) => (
            <div
              key={memo.id}
              className={`memo-list-item${selectedId === memo.id ? " memo-list-item--active" : ""}`}
              role="listitem"
              onClick={() => handleSelect(memo)}
              onKeyDown={(e) => {
                if (e.target === e.currentTarget && e.key === "Enter") {
                  handleSelect(memo);
                }
              }}
              tabIndex={0}
              aria-current={selectedId === memo.id ? "true" : undefined}
            >
              <div className="memo-list-item-title">
                {memo.title.trim() || "（タイトルなし）"}
              </div>
              <div className="memo-list-item-meta">
                {formatDate(memo.updated_at)}
                {!isOwnedBy(memo.user_id, me) ? (
                  <span
                    className="memo-shared-badge"
                    title={`${memo.owner_username} さんから共有`}
                  >
                    <Users size={10} aria-hidden="true" />
                    {memo.owner_username}
                  </span>
                ) : (
                  memo.shared && (
                    <span className="memo-shared-badge" title="共有中">
                      <Users size={10} aria-hidden="true" />
                      共有中
                    </span>
                  )
                )}
                {memo.tasks.length > 0 && (
                  <span
                    className="memo-task-badge"
                    title={memo.tasks.map((t) => t.content).join(", ")}
                  >
                    {memo.tasks.length}件のタスク
                  </span>
                )}
              </div>
              {canManageMemo(memo, me) && (
                <button
                  type="button"
                  className="memo-delete-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    setDeleteTarget(memo);
                  }}
                  aria-label={`「${memo.title || "メモ"}」を削除`}
                  title="削除"
                >
                  <Trash2 size={12} />
                </button>
              )}
            </div>
          ))}
        </div>

        <div className="memo-editor">
          {selectedMemo === null && !loading ? (
            <div className="memo-editor-empty">
              メモを選択するか、新しいメモを作成してください。
            </div>
          ) : (
            <>
              <input
                type="text"
                className="memo-title-input"
                value={editTitle}
                onChange={(e) => handleTitleChange(e.target.value)}
                placeholder="タイトル"
                aria-label="メモタイトル"
                maxLength={MAX_MEMO_TITLE_LENGTH}
                disabled={!ready}
                readOnly={readOnly}
              />
              <textarea
                className="memo-content-input"
                value={editContent}
                onChange={(e) => handleContentChange(e.target.value)}
                placeholder="メモを入力…"
                aria-label="メモ内容"
                maxLength={MAX_MEMO_CONTENT_LENGTH}
                disabled={!ready}
                readOnly={readOnly}
              />
              {selectedMemo && (
                <MemoShareControl
                  memo={selectedMemo}
                  isOwner={isOwnedBy(selectedMemo.user_id, me)}
                  canManage={canManageMemo(selectedMemo, me)}
                  pending={setShared.isPending}
                  onChange={(shared, permission) =>
                    void handleShareChange(selectedMemo, shared, permission)
                  }
                />
              )}
              {selectedMemo && selectedMemo.tasks.length > 0 && (
                <div className="memo-linked-tasks">
                  <div className="memo-linked-tasks-label">関連タスク</div>
                  <div className="memo-linked-tasks-list">
                    {selectedMemo.tasks.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        className="memo-linked-task-chip"
                        onClick={() => openTask(t.id)}
                        aria-label={`「${t.content}」を開く`}
                      >
                        {t.content}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
      {deleteTarget && (
        <ConfirmDialog
          message={`「${deleteTarget.title.trim() || "タイトルなし"}」を削除しますか？この操作は取り消せません。`}
          onConfirm={() => {
            const id = deleteTarget.id;
            setDeleteTarget(null);
            void handleDelete(id);
          }}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}
