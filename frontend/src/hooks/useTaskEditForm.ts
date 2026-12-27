import { useState, useRef, useEffect, useMemo } from "react";
import type { Task, LocalTask, TempId } from "../types";
import * as api from "../api";
import { fetchTask } from "../api/tasks";
import { ApiError, UserChangedError } from "../api/client";
import { isStartAfterDue, normalizeDueDateValue } from "../utils/dueDate";
import { POSITION_GAP } from "../utils/constants";
import { isTemp } from "../utils/localId";
import {
  appendChecklistItem,
  appendSubtask,
  applyDrafts,
  commitOrphanedDrafts,
  type CommentDraft,
} from "../utils/taskDrafts";
import { reapplyTaskEdits } from "../utils/taskMerge";
import { taskNeedsDetailLoad } from "../utils/taskSummary";
import { useMemoMutations, useMemosQuery } from "./useMemos";
import { useOperationError } from "../context/useOperationError";

interface UseTaskEditFormOptions {
  task: Task;
  onClose: (reason: "saved" | "dismiss") => void;
  onTaskUpdated: (task: Task) => void;
  /**
   * 指定すると新規タスクの下書きとして扱い、保存時に既存タスクの更新ではなく作成する。
   * 下書きはサーバーに存在しないため、関連メモの追加・解除も保存まで保留する。
   * @param payload - 保存ペイロード
   * @param memoIds - 保存と同時に紐付ける関連メモ ID
   */
  onCreate?: (
    payload: api.TaskSnapshotPayload,
    memoIds: number[],
  ) => Promise<Task>;
}

/**
 * タスク本体の開始日・期限日を `YYYY-MM-DD` に正規化する。引数を直接書き換える。
 * @param task - 正規化するタスク
 */
function normalizeTaskDates(task: LocalTask): void {
  task.start_date = normalizeDueDateValue(task.start_date ?? null);
  task.due_date = normalizeDueDateValue(task.due_date);
}

/**
 * 開始日が期限日より後になっているタスク・サブタスクを探し、保存前に知らせる文言を返す。
 * @param task - 編集中のタスク
 * @returns エラー文言。問題が無ければ `null`
 */
function findDateRangeError(task: LocalTask): string | null {
  if (isStartAfterDue(task.start_date, task.due_date)) {
    return "開始日が期限より後になっています。日付を見直してください。";
  }
  const subtask = task.subtasks.find((s) =>
    isStartAfterDue(s.start_date, s.due_date),
  );
  if (subtask) {
    return `サブタスク「${subtask.content}」の開始日が期限より後になっています。日付を見直してください。`;
  }
  return null;
}

/**
 * TaskEditModal のローカル編集状態と保存ロジックを管理する。
 * @param options - 編集対象タスクとコールバック
 * @returns フォーム state と操作ハンドラー
 */
export function useTaskEditForm({
  task,
  onClose,
  onTaskUpdated,
  onCreate,
}: UseTaskEditFormOptions) {
  const [localTask, setLocalTask] = useState<LocalTask>(() => {
    const cloned = structuredClone(task) as LocalTask;
    normalizeTaskDates(cloned);
    return cloned;
  });
  const localTaskRef = useRef(localTask);
  useEffect(() => {
    localTaskRef.current = localTask;
  }, [localTask]);
  // 未保存判定の基準。初期表示と詳細読み込み完了時点の内容を JSON で保持する
  const [baseline, setBaseline] = useState(() => JSON.stringify(localTask));
  const [editingSubtaskId, setEditingSubtaskId] = useState<
    number | TempId | null
  >(null);
  const [editingSubtaskContent, setEditingSubtaskContent] = useState("");
  const [newSubtaskContent, setNewSubtaskContent] = useState("");
  const [addingSubtask, setAddingSubtask] = useState(false);
  const [addingChecklist, setAddingChecklist] = useState<
    "task" | number | TempId | null
  >(null);
  const dragStateRef = useRef<{
    parentKey: "task" | number | TempId;
    index: number;
  } | null>(null);
  const [dragOverKey, setDragOverKey] = useState<{
    parentKey: "task" | number | TempId;
    index: number;
  } | null>(null);
  // サブタスク自体の並べ替え用。チェックリストのドラッグ(dragStateRef)とは別に持ち、互いに干渉させない
  const subtaskDragRef = useRef<number | null>(null);
  const [subtaskDragOverIndex, setSubtaskDragOverIndex] = useState<
    number | null
  >(null);
  const [newChecklistContent, setNewChecklistContent] = useState("");
  const [commentDraft, setCommentDraft] = useState<CommentDraft>({
    newContent: "",
    editing: null,
  });
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [hasConflict, setHasConflict] = useState(false);
  const [isReloading, setIsReloading] = useState(false);
  const [loadedTaskId, setLoadedTaskId] = useState<number | null>(() =>
    taskNeedsDetailLoad(task) ? null : task.id,
  );
  const isLoadingDetails =
    taskNeedsDetailLoad(task) && loadedTaskId !== task.id;
  const detailsReady = !isLoadingDetails;
  const { data: memos, isError: memosLoadFailed } = useMemosQuery();
  const { syncTaskLinks } = useMemoMutations();
  const { reportError } = useOperationError();
  const allMemos = memos ?? (memosLoadFailed ? [] : null);
  // サーバー上の関連付け状態。編集中の選択(linkedOverride)はこれとの差分を保存時に反映する
  const initialLinkedMemoIds = useMemo(
    () =>
      new Set(
        (memos ?? [])
          .filter((m) => m.tasks.some((t) => t.id === task.id))
          .map((m) => m.id),
      ),
    [memos, task.id],
  );
  const [linkedOverride, setLinkedOverride] = useState<Set<number> | null>(
    null,
  );
  const linkedMemoIds = linkedOverride ?? initialLinkedMemoIds;
  const setLinkedMemoIds = (updater: (prev: Set<number>) => Set<number>) =>
    setLinkedOverride((prev) => updater(prev ?? initialLinkedMemoIds));
  const linkedMemosChanged =
    linkedOverride !== null &&
    (linkedOverride.size !== initialLinkedMemoIds.size ||
      [...linkedOverride].some((id) => !initialLinkedMemoIds.has(id)));
  const drafts = {
    subtaskContent: newSubtaskContent,
    checklistParent: addingChecklist,
    checklistContent: newChecklistContent,
    comment: commentDraft,
  };
  const draftsRef = useRef(drafts);
  useEffect(() => {
    draftsRef.current = drafts;
  });
  /** 入力欄に、まだ「追加」「保存」を押していない内容があるか。 */
  const hasPendingInput = applyDrafts(localTask, drafts) !== localTask;
  /** 保存していない編集内容があるか。 */
  const isDirty =
    hasPendingInput ||
    (!isLoadingDetails &&
      (JSON.stringify(localTask) !== baseline || linkedMemosChanged));
  const [showMemoPicker, setShowMemoPicker] = useState(false);

  useEffect(() => {
    if (!taskNeedsDetailLoad(task)) return;

    let cancelled = false;
    fetchTask(task.id)
      .then((fullTask) => {
        if (cancelled) return;
        const cloned = structuredClone(fullTask) as LocalTask;
        normalizeTaskDates(cloned);
        setLocalTask(cloned);
        setBaseline(JSON.stringify(cloned));
        setLoadedTaskId(task.id);
      })
      .catch(() => {
        if (!cancelled) {
          setSaveError(
            "タスク詳細の読み込みに失敗しました。再試行してください。",
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [task]);

  const saveAndClose = async () => {
    if (!detailsReady || isLoadingDetails) {
      setSaveError(
        "タスク詳細の読み込み中です。完了してから保存してください。",
      );
      return;
    }
    // 「追加」を押し忘れた入力も保存する。失敗時は入力欄に残したいので state は変えない
    const submitted = applyDrafts(localTask, drafts);
    const dateRangeError = findDateRangeError(submitted);
    if (dateRangeError) {
      setSaveError(dateRangeError);
      return;
    }
    setSaveError(null);
    setHasConflict(false);
    setIsSaving(true);
    try {
      const final: LocalTask = structuredClone(submitted) as LocalTask;
      normalizeTaskDates(final);
      const payload: api.TaskSnapshotPayload = {
        content: final.content,
        start_date: final.start_date,
        due_date: final.due_date,
        completed: final.completed,
        checklists: final.checklists.map((checklist) => ({
          id: isTemp(checklist.id) ? undefined : checklist.id,
          content: checklist.content,
          completed: checklist.completed,
        })),
        subtasks: final.subtasks.map((subtask) => ({
          id: isTemp(subtask.id) ? undefined : subtask.id,
          content: subtask.content,
          start_date: normalizeDueDateValue(subtask.start_date ?? null),
          due_date: normalizeDueDateValue(subtask.due_date ?? null),
          completed: subtask.completed ?? false,
          checklists: subtask.checklists.map((checklist) => ({
            id: isTemp(checklist.id) ? undefined : checklist.id,
            content: checklist.content,
            completed: checklist.completed,
          })),
        })),
        comments: final.comments.map((comment) => ({
          id: isTemp(comment.id) ? undefined : comment.id,
          content: comment.content,
        })),
        revision: final.revision,
      };

      // 別画面で削除済みのメモは紐付けない
      const existingMemoIds = new Set((memos ?? []).map((m) => m.id));
      const link = [...linkedMemoIds].filter(
        (id) => existingMemoIds.has(id) && !initialLinkedMemoIds.has(id),
      );
      const unlink = [...initialLinkedMemoIds].filter(
        (id) => !linkedMemoIds.has(id),
      );

      let savedTask: Task;
      if (onCreate) {
        savedTask = await onCreate(payload, link);
      } else {
        savedTask = await api.saveTaskSnapshot(task.id, payload);
        // タスクは保存済みのため、紐付け失敗は保存失敗にせず通知のみ行う
        const failed = await syncTaskLinks(savedTask.id, { link, unlink });
        if (failed)
          reportError("関連メモの紐付けに失敗しました", failed.reason);
      }
      onTaskUpdated(savedTask);
      onClose("saved");
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setSaveError(err.message);
        // 新規作成(onCreate)の 409 は最新の内容が無いため再適用の対象外
        setHasConflict(!onCreate);
      } else if (err instanceof ApiError && err.status === 400) {
        setSaveError(`入力内容に問題があります: ${err.message}`);
      } else if (err instanceof ApiError && err.status === 413) {
        setSaveError(
          "コメントやサブタスクの量が多すぎて保存できません。不要なコメントやサブタスクを削除してから保存してください。",
        );
      } else if (err instanceof UserChangedError) {
        setSaveError(err.message);
      } else {
        setSaveError("保存中にエラーが発生しました。再試行してください。");
      }
    } finally {
      setIsSaving(false);
    }
  };

  /**
   * 競合(409)後に最新のタスクを読み込み、編集内容を再適用する。
   * 他の人が変えていない部分は最新に更新され、自分が変えた部分は残る。
   * 再適用後は最新の `revision` を持つため、そのまま保存し直せる。
   */
  const reloadAndReapply = async () => {
    setSaveError(null);
    setIsReloading(true);
    try {
      const latest = structuredClone(await fetchTask(task.id)) as LocalTask;
      normalizeTaskDates(latest);
      // 読み込み中も入力できるため、呼び出し時点ではなく現在の編集内容へ適用する
      const base = JSON.parse(baseline) as LocalTask;
      const current = localTaskRef.current;
      let result = reapplyTaskEdits(base, current, latest);
      // 再適用で反映先が無くなる入力は、先に確定して編集内容に含める
      const committed = commitOrphanedDrafts(
        current,
        result.task,
        draftsRef.current,
      );
      if (committed.task !== current) {
        result = reapplyTaskEdits(base, committed.task, latest);
      }
      if (committed.checklist) {
        setAddingChecklist(null);
        setNewChecklistContent("");
      }
      const { task: merged, revived } = result;
      setLocalTask(merged);
      setBaseline(JSON.stringify(latest));
      setHasConflict(false);
      setSaveError(
        revived > 0
          ? `最新の内容を読み込み、編集を再適用しました。他の人が削除した項目への編集 ${revived} 件は、新しい項目として残しています。内容を確認して保存してください。`
          : "最新の内容を読み込み、あなたの編集を再適用しました。内容を確認して保存してください。",
      );
    } catch {
      setSaveError("最新の内容の読み込みに失敗しました。再試行してください。");
    } finally {
      setIsReloading(false);
    }
  };

  const addSubtask = () => {
    if (!newSubtaskContent.trim()) return;
    setLocalTask((prev) => appendSubtask(prev, newSubtaskContent));
    setNewSubtaskContent("");
    setAddingSubtask(false);
  };

  /**
   * サブタスクの開始日をローカル状態で変更する。保存はモーダルの一括保存で行う。
   * @param subtaskId - 対象サブタスク ID
   * @param startDate - 新しい開始日。空文字・`null` は開始日の解除
   */
  const setSubtaskStartDate = (
    subtaskId: number | TempId,
    startDate: string | null,
  ) => {
    setLocalTask((prev) => ({
      ...prev,
      subtasks: prev.subtasks.map((s) =>
        s.id === subtaskId ? { ...s, start_date: startDate || null } : s,
      ),
    }));
  };

  /**
   * サブタスクの期限をローカル状態で変更する。保存はモーダルの一括保存で行う。
   * @param subtaskId - 対象サブタスク ID
   * @param dueDate - 新しい期限日。空文字・`null` は期限解除
   */
  const setSubtaskDueDate = (
    subtaskId: number | TempId,
    dueDate: string | null,
  ) => {
    setLocalTask((prev) => ({
      ...prev,
      subtasks: prev.subtasks.map((s) =>
        s.id === subtaskId ? { ...s, due_date: dueDate || null } : s,
      ),
    }));
  };

  /**
   * サブタスクの完了状態をローカル状態で切り替える。保存はモーダルの一括保存で行う。
   * @param subtaskId - 対象サブタスク ID
   */
  const toggleSubtaskCompleted = (subtaskId: number | TempId) => {
    setLocalTask((prev) => ({
      ...prev,
      subtasks: prev.subtasks.map((s) =>
        s.id === subtaskId ? { ...s, completed: !s.completed } : s,
      ),
    }));
  };

  const saveSubtaskEdit = (subtaskId: number | TempId) => {
    if (!editingSubtaskContent.trim()) {
      setEditingSubtaskId(null);
      return;
    }
    setLocalTask((prev) => ({
      ...prev,
      subtasks: prev.subtasks.map((s) =>
        s.id === subtaskId ? { ...s, content: editingSubtaskContent } : s,
      ),
    }));
    setEditingSubtaskId(null);
  };

  const removeSubtask = (subId: number | TempId) => {
    setLocalTask((prev) => ({
      ...prev,
      subtasks: prev.subtasks.filter((s) => s.id !== subId),
    }));
  };

  /**
   * サブタスクを並べ替える。保存はモーダルの一括保存で行い、順序は配列の順で送る。
   * @param fromIndex - 移動元の位置
   * @param toIndex - 移動先の位置
   */
  const moveSubtask = (fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex) return;
    setLocalTask((prev) => {
      if (!prev.subtasks[fromIndex] || toIndex < 0) return prev;
      const subtasks = [...prev.subtasks];
      const [item] = subtasks.splice(fromIndex, 1);
      subtasks.splice(toIndex, 0, item);
      return {
        ...prev,
        subtasks: subtasks.map((s, i) => ({
          ...s,
          position: (i + 1) * POSITION_GAP,
        })),
      };
    });
  };

  const addChecklistItem = (
    type: "task" | "subtask",
    subtaskId: number | TempId | null = null,
  ) => {
    if (!newChecklistContent.trim()) return;
    const parent = type === "task" ? "task" : subtaskId;
    if (parent !== null) {
      setLocalTask((prev) =>
        appendChecklistItem(prev, parent, newChecklistContent),
      );
    }
    setNewChecklistContent("");
    setAddingChecklist(null);
  };

  /**
   * チェック項目の追加欄を開く。別の追加欄に入力中の内容は、先に項目として追加する。
   * @param parent - `"task"` かサブタスク ID
   */
  const startAddingChecklist = (parent: "task" | number | TempId) => {
    if (addingChecklist !== null) {
      setLocalTask((prev) =>
        appendChecklistItem(prev, addingChecklist, newChecklistContent),
      );
    }
    setAddingChecklist(parent);
    setNewChecklistContent("");
  };

  const moveChecklistItem = (
    parentKey: "task" | number | TempId,
    fromIndex: number,
    toIndex: number,
  ) => {
    if (fromIndex === toIndex) return;
    setLocalTask((prev) => {
      if (parentKey === "task") {
        const checklists = [...prev.checklists];
        const [item] = checklists.splice(fromIndex, 1);
        checklists.splice(toIndex, 0, item);
        return { ...prev, checklists };
      }
      return {
        ...prev,
        subtasks: prev.subtasks.map((s) => {
          if (s.id !== parentKey) return s;
          const checklists = [...s.checklists];
          const [item] = checklists.splice(fromIndex, 1);
          checklists.splice(toIndex, 0, item);
          return { ...s, checklists };
        }),
      };
    });
  };

  const toggleChecklist = (
    itemId: number | TempId,
    type: "task" | "subtask",
    subtaskId: number | TempId | null = null,
  ) => {
    setLocalTask((prev) => {
      if (type === "task") {
        return {
          ...prev,
          checklists: prev.checklists.map((c) =>
            c.id === itemId ? { ...c, completed: !c.completed } : c,
          ),
        };
      }
      return {
        ...prev,
        subtasks: prev.subtasks.map((s) =>
          s.id === subtaskId
            ? {
                ...s,
                checklists: s.checklists.map((c) =>
                  c.id === itemId ? { ...c, completed: !c.completed } : c,
                ),
              }
            : s,
        ),
      };
    });
  };

  const removeChecklist = (
    itemId: number | TempId,
    type: "task" | "subtask",
    subtaskId: number | TempId | null = null,
  ) => {
    setLocalTask((prev) => {
      if (type === "task") {
        return {
          ...prev,
          checklists: prev.checklists.filter((c) => c.id !== itemId),
        };
      }
      return {
        ...prev,
        subtasks: prev.subtasks.map((s) =>
          s.id === subtaskId
            ? { ...s, checklists: s.checklists.filter((c) => c.id !== itemId) }
            : s,
        ),
      };
    });
  };

  return {
    localTask,
    setLocalTask,
    editingSubtaskId,
    setEditingSubtaskId,
    editingSubtaskContent,
    setEditingSubtaskContent,
    newSubtaskContent,
    setNewSubtaskContent,
    addingSubtask,
    setAddingSubtask,
    addingChecklist,
    setAddingChecklist,
    dragStateRef,
    dragOverKey,
    setDragOverKey,
    subtaskDragRef,
    subtaskDragOverIndex,
    setSubtaskDragOverIndex,
    newChecklistContent,
    setNewChecklistContent,
    saveError,
    isSaving,
    hasConflict,
    isReloading,
    reloadAndReapply,
    isLoadingDetails,
    isDirty,
    hasPendingInput,
    setCommentDraft,
    allMemos,
    linkedMemoIds,
    setLinkedMemoIds,
    memoLinkError: memosLoadFailed ? "メモ一覧の読み込みに失敗しました" : null,
    showMemoPicker,
    setShowMemoPicker,
    saveAndClose,
    addSubtask,
    saveSubtaskEdit,
    setSubtaskStartDate,
    setSubtaskDueDate,
    toggleSubtaskCompleted,
    removeSubtask,
    moveSubtask,
    addChecklistItem,
    startAddingChecklist,
    moveChecklistItem,
    toggleChecklist,
    removeChecklist,
  };
}
