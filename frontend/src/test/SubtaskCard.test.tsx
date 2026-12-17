// SubtaskCard コンポーネントのユニットテスト
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { SubtaskCard } from "../components/taskEdit/SubtaskCard";
import { taskWithSubtasks } from "./testUtils";

const subtask = { ...taskWithSubtasks.subtasks[0], checklists: [] };

/**
 * 既定の props で描画する。
 * @param overrides - 上書きする props
 */
function renderCard(
  overrides: Partial<ComponentProps<typeof SubtaskCard>> = {},
) {
  const props: ComponentProps<typeof SubtaskCard> = {
    subtask,
    index: 2,
    subtaskDragRef: { current: null },
    isDragOver: false,
    onDragOverIndexChange: vi.fn(),
    onMove: vi.fn(),
    editingSubtaskId: null,
    editingSubtaskContent: "",
    onEditingSubtaskContentChange: vi.fn(),
    onStartEditing: vi.fn(),
    onSaveEdit: vi.fn(),
    onCancelEdit: vi.fn(),
    onRemove: vi.fn(),
    onStartDateChange: vi.fn(),
    onDueDateChange: vi.fn(),
    onToggleCompleted: vi.fn(),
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
    ...overrides,
  };
  const view = render(<SubtaskCard {...props} />);
  return { props, card: view.container.firstElementChild!, ...view };
}

describe("SubtaskCard", () => {
  it("完了切替・削除・編集開始を呼び出し元へ伝える", () => {
    const { props } = renderCard();

    fireEvent.click(
      screen.getByLabelText("サブタスク「サブタスク1」を完了にする"),
    );
    fireEvent.click(screen.getByLabelText("サブタスク「サブタスク1」を削除"));
    fireEvent.click(screen.getByText("サブタスク1"));

    expect(props.onToggleCompleted).toHaveBeenCalledWith(201);
    expect(props.onRemove).toHaveBeenCalledWith(201);
    expect(props.onStartEditing).toHaveBeenCalledWith(subtask);
  });

  it("編集中は Enter とフォーカス移動で保存し、Escape で取り消す", () => {
    const { props } = renderCard({
      editingSubtaskId: 201,
      editingSubtaskContent: "編集中",
    });
    const input = screen.getByDisplayValue("編集中");

    fireEvent.change(input, { target: { value: "変更" } });
    expect(props.onEditingSubtaskContentChange).toHaveBeenCalledWith("変更");
    fireEvent.keyDown(input, { key: "Escape" });
    expect(props.onCancelEdit).toHaveBeenCalledTimes(1);
    expect(props.onSaveEdit).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.blur(input);
    expect(props.onSaveEdit).toHaveBeenCalledTimes(2);
  });

  it("日付の入力を伝え、消した場合は null にする", () => {
    const { props } = renderCard({
      subtask: { ...subtask, start_date: "2030-01-01" },
    });

    fireEvent.change(
      screen.getByLabelText("サブタスク「サブタスク1」の開始日"),
      {
        target: { value: "" },
      },
    );
    fireEvent.change(screen.getByLabelText("サブタスク「サブタスク1」の期限"), {
      target: { value: "2030-02-01" },
    });

    expect(props.onStartDateChange).toHaveBeenCalledWith(201, null);
    expect(props.onDueDateChange).toHaveBeenCalledWith(201, "2030-02-01");
  });

  it("開始日が期限より後、期限が親より後なら警告する", () => {
    renderCard({
      subtask: {
        ...subtask,
        start_date: "2030-03-01",
        due_date: "2030-02-01",
      },
      parentDueDate: "2030-01-01",
    });

    expect(screen.getByText("開始日が期限より後です")).toBeInTheDocument();
    expect(
      screen.getByText(/親タスクの期限 .* より後です/),
    ).toBeInTheDocument();
  });

  it("サブタスクのドラッグ中はドロップ先へ移動する", () => {
    const subtaskDragRef = { current: 0 as number | null };
    const { props, card } = renderCard({ subtaskDragRef });

    fireEvent.dragOver(card, { dataTransfer: {} });
    expect(props.onDragOverIndexChange).toHaveBeenCalledWith(2);
    fireEvent.drop(card);

    expect(props.onMove).toHaveBeenCalledWith(0, 2);
    expect(subtaskDragRef.current).toBeNull();
  });

  it("サブタスク以外のドラッグは受け付けない", () => {
    const { props, card } = renderCard();

    fireEvent.dragOver(card);
    fireEvent.drop(card);

    expect(props.onDragOverIndexChange).not.toHaveBeenCalled();
    expect(props.onMove).not.toHaveBeenCalled();
  });

  it("ハンドルのドラッグ開始で移動元を記録し、終了で消す", () => {
    const subtaskDragRef = { current: null as number | null };
    renderCard({ subtaskDragRef });
    const handle = screen.getByRole("img", {
      name: "サブタスク「サブタスク1」をドラッグして並べ替え",
    });
    const setDragImage = vi.fn();

    fireEvent.dragStart(handle, { dataTransfer: { setDragImage } });
    expect(subtaskDragRef.current).toBe(2);
    expect(setDragImage).toHaveBeenCalled();
    fireEvent.dragEnd(handle);
    expect(subtaskDragRef.current).toBeNull();
  });
});
