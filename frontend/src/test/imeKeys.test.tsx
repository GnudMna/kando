// 日本語変換の確定 (Enter) と取り消し (Escape) で、追加・保存・破棄が実行されないことのテスト
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { createRef, type ComponentProps, type ReactNode } from "react";
import { CommentSection } from "../components/CommentSection";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { DialogShell } from "../components/DialogShell";
import { InlineNameForm } from "../components/kanban/InlineNameForm";
import { KanbanRowsView } from "../components/kanban/KanbanRowsView";
import { ChecklistInput } from "../components/taskEdit/ChecklistInput";
import { SubtaskCard } from "../components/taskEdit/SubtaskCard";
import { SubtaskSection } from "../components/taskEdit/SubtaskSection";
import { CurrentUserContext } from "../context/currentUserContext";
import {
  createQueryWrapper,
  sampleBoardRows,
  taskWithSubtasks,
} from "./testUtils";

vi.stubEnv("VITE_E2E_TEST", "true");

/**
 * 変換確定の Enter では呼ばれず、通常の Enter では呼ばれることを確かめる。
 * @param input - 対象の入力欄
 * @param handler - Enter で呼ばれる関数
 */
function expectImeSafeEnter(input: HTMLElement, handler: () => void) {
  // Chrome / Firefox
  fireEvent.keyDown(input, { key: "Enter", isComposing: true });
  // Safari
  fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });
  expect(handler).not.toHaveBeenCalled();

  fireEvent.keyDown(input, { key: "Enter", keyCode: 13 });
  expect(handler).toHaveBeenCalledTimes(1);
}

/**
 * 変換取り消しの Escape では呼ばれず、通常の Escape では呼ばれることを確かめる。
 * @param target - キーを送る要素
 * @param handler - Escape で呼ばれる関数
 */
function expectImeSafeEscape(target: Element | Document, handler: () => void) {
  // Chrome / Firefox
  fireEvent.keyDown(target, { key: "Escape", isComposing: true });
  // Safari
  fireEvent.keyDown(target, { key: "Escape", keyCode: 229 });
  expect(handler).not.toHaveBeenCalled();

  fireEvent.keyDown(target, { key: "Escape", keyCode: 27 });
  expect(handler).toHaveBeenCalledTimes(1);
}

/**
 * 変換取り消しの Escape では入力欄が残り、通常の Escape では閉じることを確かめる。
 * @param input - 対象の入力欄
 */
function expectInputKeptWhileComposing(input: HTMLElement) {
  fireEvent.keyDown(input, { key: "Escape", isComposing: true });
  fireEvent.keyDown(input, { key: "Escape", keyCode: 229 });
  expect(input).toBeInTheDocument();

  fireEvent.keyDown(input, { key: "Escape", keyCode: 27 });
  expect(input).not.toBeInTheDocument();
}

const subtask = { ...taskWithSubtasks.subtasks[0], checklists: [] };

const subtaskProps = {
  editingSubtaskId: null,
  editingSubtaskContent: "",
  onEditingSubtaskContentChange: vi.fn(),
  parentDueDate: null,
  parentCompleted: false,
  dueSoonDays: 3,
  addingChecklist: null,
  newChecklistContent: "",
  onNewChecklistContentChange: vi.fn(),
  onStartAddingChecklist: vi.fn(),
  onCancelAddingChecklist: vi.fn(),
  onAddChecklist: vi.fn(),
  dragStateRef: { current: null },
  dragOverKey: null,
  onDragOverKeyChange: vi.fn(),
  onMoveChecklist: vi.fn(),
  onToggleChecklist: vi.fn(),
  onRemoveChecklist: vi.fn(),
  subtaskDragRef: { current: null },
};

const taskWithComment = [
  {
    id: 1,
    task_id: 10,
    content: "コメント1",
    position: 1000,
    user_id: 2,
    author_name: "bob",
    created_at: "2026-01-01T00:00:00.000Z",
  },
];

/** コメントの投稿者としてログインした状態で描画する。 */
function withUser({ children }: { children: ReactNode }) {
  return (
    <CurrentUserContext.Provider
      value={{ id: 2, username: "bob", is_admin: false }}
    >
      {children}
    </CurrentUserContext.Provider>
  );
}

const rowsProps: ComponentProps<typeof KanbanRowsView> = {
  rows: sampleBoardRows,
  dragSurfaceRef: createRef<HTMLDivElement>(),
  onDragEnd: vi.fn(),
  editingRowTitles: new Map(),
  onEditingRowTitleChange: vi.fn(),
  onSaveRowTitle: vi.fn(),
  addingColumnRowId: null,
  newColumnTitle: "",
  isSubmittingColumn: false,
  onNewColumnTitleChange: vi.fn(),
  onSubmitAddColumn: vi.fn(),
  onCancelAddColumn: vi.fn(),
  onStartAddColumn: vi.fn(),
  onRemoveRow: vi.fn(),
  confirmAction: vi.fn(),
  onRenameColumn: vi.fn(),
  onRemoveColumn: vi.fn(),
  onAddTask: vi.fn(),
  onDeleteTask: vi.fn(),
  onCopyTask: vi.fn(),
  onTaskUpdated: vi.fn(),
  onTaskPatched: vi.fn(),
  onEditTask: vi.fn(),
  taskDueHighlights: new Map(),
  dueSoonDays: 3,
};

describe("変換確定の Enter", () => {
  it("サブタスクを追加しない", () => {
    const onAddSubtask = vi.fn();
    render(
      <SubtaskSection
        {...subtaskProps}
        subtasks={[]}
        subtaskDragOverIndex={null}
        onSubtaskDragOverIndexChange={vi.fn()}
        onMoveSubtask={vi.fn()}
        onStartEditingSubtask={vi.fn()}
        onSaveSubtaskEdit={vi.fn()}
        onCancelSubtaskEdit={vi.fn()}
        onRemoveSubtask={vi.fn()}
        onSubtaskStartDateChange={vi.fn()}
        onSubtaskDueDateChange={vi.fn()}
        onToggleSubtaskCompleted={vi.fn()}
        addingSubtask
        newSubtaskContent="にほんご"
        onNewSubtaskContentChange={vi.fn()}
        onStartAddingSubtask={vi.fn()}
        onCancelAddingSubtask={vi.fn()}
        onAddSubtask={onAddSubtask}
      />,
    );

    expectImeSafeEnter(
      screen.getByPlaceholderText("サブタスク名..."),
      onAddSubtask,
    );
  });

  it("チェック項目を追加しない", () => {
    const onAdd = vi.fn();
    render(
      <ChecklistInput
        value="にほんご"
        onChange={vi.fn()}
        onAdd={onAdd}
        onCancel={vi.fn()}
      />,
    );

    expectImeSafeEnter(screen.getByPlaceholderText("チェック項目..."), onAdd);
  });

  it("サブタスクの編集を保存しない", () => {
    const onSaveEdit = vi.fn();
    render(
      <SubtaskCard
        {...subtaskProps}
        subtask={subtask}
        index={0}
        isDragOver={false}
        onDragOverIndexChange={vi.fn()}
        onMove={vi.fn()}
        editingSubtaskId={subtask.id}
        editingSubtaskContent="にほんご"
        onStartEditing={vi.fn()}
        onSaveEdit={onSaveEdit}
        onCancelEdit={vi.fn()}
        onRemove={vi.fn()}
        onStartDateChange={vi.fn()}
        onDueDateChange={vi.fn()}
        onToggleCompleted={vi.fn()}
      />,
    );

    expectImeSafeEnter(screen.getByDisplayValue("にほんご"), onSaveEdit);
  });

  it("カラム名を保存しない", () => {
    const onRenameColumn = vi.fn().mockResolvedValue(true);
    render(<KanbanRowsView {...rowsProps} onRenameColumn={onRenameColumn} />, {
      wrapper: createQueryWrapper(),
    });
    fireEvent.click(screen.getByText("カラム1"));

    expectImeSafeEnter(screen.getByDisplayValue("カラム1"), onRenameColumn);
  });

  it("行名を保存しない", () => {
    const onSaveRowTitle = vi.fn().mockResolvedValue(undefined);
    render(
      <KanbanRowsView
        {...rowsProps}
        editingRowTitles={new Map([[sampleBoardRows[0].id, "にほんご"]])}
        onSaveRowTitle={onSaveRowTitle}
      />,
      { wrapper: createQueryWrapper() },
    );

    expectImeSafeEnter(screen.getByDisplayValue("にほんご"), onSaveRowTitle);
  });
});

describe("変換取り消しの Escape", () => {
  it("行・ステータスの追加欄を閉じない", () => {
    const onCancel = vi.fn();
    render(
      <InlineNameForm
        label="行名"
        placeholder="行名を入力"
        value="にほんご"
        maxLength={200}
        isSubmitting={false}
        onChange={vi.fn()}
        onSubmit={vi.fn()}
        onCancel={onCancel}
      />,
    );

    expectImeSafeEscape(screen.getByLabelText("行名"), onCancel);
  });

  it("サブタスクの追加欄を閉じない", () => {
    const onCancel = vi.fn();
    render(
      <SubtaskSection
        {...subtaskProps}
        subtasks={[]}
        subtaskDragOverIndex={null}
        onSubtaskDragOverIndexChange={vi.fn()}
        onMoveSubtask={vi.fn()}
        onStartEditingSubtask={vi.fn()}
        onSaveSubtaskEdit={vi.fn()}
        onCancelSubtaskEdit={vi.fn()}
        onRemoveSubtask={vi.fn()}
        onSubtaskStartDateChange={vi.fn()}
        onSubtaskDueDateChange={vi.fn()}
        onToggleSubtaskCompleted={vi.fn()}
        addingSubtask
        newSubtaskContent="にほんご"
        onNewSubtaskContentChange={vi.fn()}
        onStartAddingSubtask={vi.fn()}
        onCancelAddingSubtask={onCancel}
        onAddSubtask={vi.fn()}
      />,
    );

    expectImeSafeEscape(
      screen.getByPlaceholderText("サブタスク名..."),
      onCancel,
    );
  });

  it("チェック項目の追加欄を閉じない", () => {
    const onCancel = vi.fn();
    render(
      <ChecklistInput
        value="にほんご"
        onChange={vi.fn()}
        onAdd={vi.fn()}
        onCancel={onCancel}
      />,
    );

    expectImeSafeEscape(
      screen.getByPlaceholderText("チェック項目..."),
      onCancel,
    );
  });

  it("サブタスクの編集を取り消さない", () => {
    const onCancelEdit = vi.fn();
    render(
      <SubtaskCard
        {...subtaskProps}
        subtask={subtask}
        index={0}
        isDragOver={false}
        onDragOverIndexChange={vi.fn()}
        onMove={vi.fn()}
        editingSubtaskId={subtask.id}
        editingSubtaskContent="にほんご"
        onStartEditing={vi.fn()}
        onSaveEdit={vi.fn()}
        onCancelEdit={onCancelEdit}
        onRemove={vi.fn()}
        onStartDateChange={vi.fn()}
        onDueDateChange={vi.fn()}
        onToggleCompleted={vi.fn()}
      />,
    );

    expectImeSafeEscape(screen.getByDisplayValue("にほんご"), onCancelEdit);
  });

  it("ステータス名の編集欄を閉じない", () => {
    render(<KanbanRowsView {...rowsProps} />, {
      wrapper: createQueryWrapper(),
    });
    fireEvent.click(screen.getByText("カラム1"));

    expectInputKeptWhileComposing(screen.getByDisplayValue("カラム1"));
  });

  it("行名の編集を取り消さない", () => {
    const onEditingRowTitleChange = vi.fn();
    render(
      <KanbanRowsView
        {...rowsProps}
        editingRowTitles={new Map([[sampleBoardRows[0].id, "にほんご"]])}
        onEditingRowTitleChange={onEditingRowTitleChange}
      />,
      { wrapper: createQueryWrapper() },
    );

    expectImeSafeEscape(
      screen.getByDisplayValue("にほんご"),
      onEditingRowTitleChange,
    );
  });

  it("コメントの編集欄と追加欄を閉じない", () => {
    render(
      <CommentSection
        comments={taskWithComment}
        taskId={10}
        onCommentsChange={vi.fn()}
      />,
      { wrapper: withUser },
    );

    fireEvent.click(screen.getByText("コメント1"));
    expectInputKeptWhileComposing(screen.getByDisplayValue("コメント1"));

    fireEvent.click(screen.getByRole("button", { name: /コメントを追加/ }));
    expectInputKeptWhileComposing(
      screen.getByPlaceholderText("コメントを入力..."),
    );
  });

  it("確認ダイアログを閉じない", () => {
    const onCancel = vi.fn();
    render(
      <ConfirmDialog
        message="削除しますか？"
        onConfirm={vi.fn()}
        onCancel={onCancel}
      />,
    );

    expectImeSafeEscape(document, onCancel);
  });

  it("ダイアログを閉じない", () => {
    const onClose = vi.fn();
    render(
      <DialogShell title="設定" onClose={onClose}>
        本文
      </DialogShell>,
    );

    expectImeSafeEscape(document, onClose);
  });
});
