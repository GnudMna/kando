import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { KanbanBoard } from "../components/kanban/KanbanBoard";
import { useBoard } from "../hooks/useBoard";
import {
  createMockUseBoardReturn,
  createQueryWrapper,
  sampleBoardRows,
} from "./testUtils";

vi.mock("../hooks/useBoard", () => ({ useBoard: vi.fn() }));

const row = sampleBoardRows[0];
const forms = [
  { name: "行名", action: "renameRow", current: row.title },
  {
    name: "ステータス名",
    action: "renameColumn",
    current: row.columns[0].title,
  },
] as const;

describe.each(forms)("$name の変更", ({ action, current }) => {
  const rename = vi.fn<(id: number, title: string) => Promise<boolean>>();

  beforeEach(() => {
    rename.mockReset();
    vi.mocked(useBoard).mockReturnValue(
      createMockUseBoardReturn({
        [action]: rename,
      }) as ReturnType<typeof useBoard>,
    );
  });

  const startEditing = (value: string) => {
    render(<KanbanBoard />, { wrapper: createQueryWrapper() });
    fireEvent.click(screen.getByRole("button", { name: current }));
    const input = screen.getByDisplayValue(current);
    fireEvent.change(input, { target: { value } });
    return input;
  };

  const pressEnter = (input: HTMLElement) =>
    act(async () => {
      fireEvent.keyDown(input, { key: "Enter" });
    });

  it("失敗したら入力した内容を残し、再試行できること", async () => {
    rename.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const input = startEditing("変更後の名前");

    await pressEnter(input);
    expect(screen.getByDisplayValue("変更後の名前")).toBeInTheDocument();

    await pressEnter(input);
    expect(rename).toHaveBeenCalledTimes(2);
    expect(input).not.toBeInTheDocument();
  });

  it("応答待ちの間の blur では再送信しないこと", async () => {
    let resolve: (ok: boolean) => void = () => {};
    rename.mockReturnValue(new Promise((r) => (resolve = r)));
    const input = startEditing("変更後の名前");

    await pressEnter(input);
    fireEvent.blur(input);
    expect(rename).toHaveBeenCalledTimes(1);

    await act(async () => resolve(true));
    expect(input).not.toBeInTheDocument();
  });

  it("応答待ちの間に入力を変えたら、成功しても閉じないこと", async () => {
    let resolve: (ok: boolean) => void = () => {};
    rename.mockReturnValue(new Promise((r) => (resolve = r)));
    const input = startEditing("変更後の名前");

    await pressEnter(input);
    fireEvent.change(input, { target: { value: "さらに変更" } });
    await act(async () => resolve(true));

    expect(screen.getByDisplayValue("さらに変更")).toBeInTheDocument();
  });

  it("入力欄に 200 文字の上限があること", () => {
    expect(startEditing("x")).toHaveAttribute("maxlength", "200");
  });
});

describe("複数の行名の編集", () => {
  it("保存に失敗した入力が、別の行名の編集を始めても残ること", async () => {
    let resolve: (ok: boolean) => void = () => {};
    const renameRow = vi.fn(() => new Promise<boolean>((r) => (resolve = r)));
    vi.mocked(useBoard).mockReturnValue(
      createMockUseBoardReturn({ renameRow }) as ReturnType<typeof useBoard>,
    );
    render(<KanbanBoard />, { wrapper: createQueryWrapper() });

    fireEvent.click(screen.getByRole("button", { name: row.title }));
    const input = screen.getByDisplayValue(row.title);
    fireEvent.change(input, { target: { value: "変更後の名前" } });
    fireEvent.blur(input);
    const other = sampleBoardRows[1].title;
    fireEvent.click(screen.getByRole("button", { name: other }));
    await act(async () => resolve(false));

    expect(screen.getByDisplayValue("変更後の名前")).toBeInTheDocument();
    expect(screen.getByDisplayValue(other)).toBeInTheDocument();
  });
});
