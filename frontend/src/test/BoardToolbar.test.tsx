// BoardToolbar コンポーネントのユニットテスト
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { BoardToolbar } from "../components/kanban/BoardToolbar";
import { MAX_DUE_SOON_DAYS } from "../utils/dueDate";

/**
 * 既定の props で描画する。
 * @param overrides - 上書きする props
 */
function renderToolbar(
  overrides: Partial<ComponentProps<typeof BoardToolbar>> = {},
) {
  const props: ComponentProps<typeof BoardToolbar> = {
    isAddingRow: false,
    newRowTitle: "",
    isSubmittingRow: false,
    onNewRowTitleChange: vi.fn(),
    onSubmitAddRow: vi.fn(),
    onCancelAddRow: vi.fn(),
    onStartAddRow: vi.fn(),
    searchQuery: "",
    onSearchQueryChange: vi.fn(),
    isSearchActive: false,
    dueSoonDays: 3,
    onDueSoonDaysChange: vi.fn(),
    boardStats: { rows: 1, columns: 2, tasks: 3 },
    matchedTaskCount: 0,
    isSearchTruncated: false,
    isDeferredSearchActive: false,
    activeViewMode: "kanban",
    onViewModeChange: vi.fn(),
    ...overrides,
  };
  render(<BoardToolbar {...props} />);
  return props;
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });

describe("BoardToolbar", () => {
  it("表示モードの切り替えを伝える", () => {
    const props = renderToolbar();

    fireEvent.click(button(/リスト/));
    fireEvent.click(button(/ガント/));
    fireEvent.click(button(/かんばん/));

    expect(vi.mocked(props.onViewModeChange).mock.calls).toEqual([
      ["list"],
      ["gantt"],
      ["kanban"],
    ]);
  });

  it("検索中はリスト以外を選べず、キーワードを消せる", () => {
    const props = renderToolbar({
      isSearchActive: true,
      searchQuery: "abc",
      activeViewMode: "list",
    });

    expect(button(/かんばん/)).toBeDisabled();
    expect(button(/ガント/)).toBeDisabled();
    fireEvent.click(button("検索キーワードをクリア"));
    expect(props.onSearchQueryChange).toHaveBeenCalledWith("");
  });

  it("件数の上限で打ち切られたことを知らせる", () => {
    renderToolbar({
      isSearchActive: true,
      isDeferredSearchActive: true,
      isSearchTruncated: true,
      matchedTaskCount: 100,
    });

    expect(screen.getByRole("status")).toHaveTextContent("一部のみ表示");
    expect(screen.getByText("件ヒット")).toHaveTextContent("100 件ヒット");
  });

  it.each([
    ["5", 5],
    ["-2", 0],
    ["2.9", 2],
    [String(MAX_DUE_SOON_DAYS + 10), MAX_DUE_SOON_DAYS],
  ])("期限間近の日数 %s は %s にする", (input, expected) => {
    const props = renderToolbar();

    fireEvent.change(screen.getByLabelText("期限間近の強調"), {
      target: { value: input },
    });

    expect(props.onDueSoonDaysChange).toHaveBeenCalledWith(expected);
  });

  it("日数の入力を消しても値を変えない", () => {
    const props = renderToolbar();

    fireEvent.change(screen.getByLabelText("期限間近の強調"), {
      target: { value: "" },
    });

    expect(props.onDueSoonDaysChange).not.toHaveBeenCalled();
  });

  it("行の追加を開始し、入力フォームで確定する", () => {
    const props = renderToolbar();
    fireEvent.click(button(/行を追加/));
    expect(props.onStartAddRow).toHaveBeenCalled();
  });

  it("追加中はタイトルを送信・取り消しできる", () => {
    const props = renderToolbar({ isAddingRow: true, newRowTitle: "新しい行" });

    fireEvent.click(button("追加"));
    fireEvent.click(button("キャンセル"));

    expect(props.onSubmitAddRow).toHaveBeenCalledTimes(1);
    expect(props.onCancelAddRow).toHaveBeenCalledTimes(1);
  });
});
