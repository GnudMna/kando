// KanbanRowsView のドラッグ処理と未取得の行のユニットテスト
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { createRef, type ComponentProps, type ReactNode } from "react";
import type * as Dnd from "@hello-pangea/dnd";
import { KanbanRowsView } from "../components/kanban/KanbanRowsView";
import { createQueryWrapper, sampleBoardRows } from "./testUtils";

/** `DragDropContext` に渡されたハンドラー。実際のドラッグは jsdom で再現できない。 */
const dnd = vi.hoisted(() => ({
  props: null as null | {
    onBeforeDragStart: () => void;
    onDragEnd: (result: unknown) => void;
  },
}));

vi.mock("@hello-pangea/dnd", async (importOriginal) => {
  const actual = await importOriginal<typeof Dnd>();
  return {
    ...actual,
    DragDropContext: (
      props: ComponentProps<typeof actual.DragDropContext> & {
        children: ReactNode;
      },
    ) => {
      dnd.props = props as unknown as typeof dnd.props;
      return <actual.DragDropContext {...props} />;
    },
  };
});

/**
 * 描画する。
 * @param overrides - 上書きする props
 */
function renderView(
  overrides: Partial<ComponentProps<typeof KanbanRowsView>> = {},
) {
  const dragSurfaceRef = createRef<HTMLDivElement>();
  const onDragEnd = vi.fn().mockResolvedValue(undefined);
  const noop = vi.fn().mockResolvedValue(undefined);
  render(
    <div ref={dragSurfaceRef} data-testid="surface">
      <KanbanRowsView
        rows={structuredClone(sampleBoardRows)}
        dragSurfaceRef={dragSurfaceRef}
        onDragEnd={onDragEnd}
        editingRowTitles={new Map()}
        onEditingRowTitleChange={noop}
        onSaveRowTitle={noop}
        addingColumnRowId={null}
        newColumnTitle=""
        isSubmittingColumn={false}
        onNewColumnTitleChange={noop}
        onSubmitAddColumn={noop}
        onCancelAddColumn={noop}
        onStartAddColumn={noop}
        onRemoveRow={noop}
        confirmAction={noop}
        onRenameColumn={noop}
        onRemoveColumn={noop}
        onAddTask={noop}
        onDeleteTask={noop}
        onCopyTask={noop}
        onTaskUpdated={noop}
        onTaskPatched={noop}
        onEditTask={noop}
        taskDueHighlights={new Map()}
        dueSoonDays={3}
        {...overrides}
      />
    </div>,
    { wrapper: createQueryWrapper() },
  );
  return { onDragEnd, surface: screen.getByTestId("surface") };
}

describe("KanbanRowsView のドラッグ", () => {
  it("ドラッグ中だけ is-dragging を付け、結果を呼び出し元へ渡す", () => {
    const { onDragEnd, surface } = renderView();
    const result = { draggableId: "task-1" };

    dnd.props!.onBeforeDragStart();
    expect(surface).toHaveClass("is-dragging");
    dnd.props!.onDragEnd(result);

    expect(surface).not.toHaveClass("is-dragging");
    expect(onDragEnd).toHaveBeenCalledWith(result);
  });

  it("中身が未取得の行はカラムを描画しない", () => {
    renderView({ unloadedRowIds: new Set([1]) });

    expect(screen.queryByText("カラム1")).not.toBeInTheDocument();
    expect(screen.getByText("カラム3")).toBeInTheDocument();
  });
});
