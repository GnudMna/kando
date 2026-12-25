import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { KanbanBoard } from "../components/kanban/KanbanBoard";
import { useBoard } from "../hooks/useBoard";
import { createMockUseBoardReturn, createQueryWrapper } from "./testUtils";

vi.mock("../hooks/useBoard", () => ({ useBoard: vi.fn() }));

/** 解決のタイミングをテストから指定できる追加処理を作る。 */
function createDeferredAdd() {
  const resolvers: ((ok: boolean) => void)[] = [];
  const add = vi.fn(
    () => new Promise<boolean>((resolve) => resolvers.push(resolve)),
  );
  const settle = (index: number, ok: boolean) =>
    act(async () => resolvers[index](ok));
  return { add, settle };
}

const forms = [
  {
    name: "行",
    action: "addRow",
    open: /行を追加/,
    label: "行のタイトル",
  },
  {
    name: "ステータス",
    action: "addColumn",
    open: /ステータスを追加/,
    label: "ステータス名",
  },
] as const;

describe.each(forms)("$name の追加フォーム", ({ action, open, label }) => {
  const deferred = { current: createDeferredAdd() };

  beforeEach(() => {
    deferred.current = createDeferredAdd();
    vi.mocked(useBoard).mockReturnValue(
      createMockUseBoardReturn({
        [action]: deferred.current.add,
      }) as ReturnType<typeof useBoard>,
    );
  });

  const openForm = () =>
    fireEvent.click(screen.getAllByRole("button", { name: open })[0]);

  const typeAndSubmit = (value: string) => {
    const input = screen.getByLabelText(label);
    fireEvent.change(input, { target: { value } });
    fireEvent.submit(input.closest("form")!);
    return input;
  };

  const renderAndSubmit = () => {
    render(<KanbanBoard />, { wrapper: createQueryWrapper() });
    openForm();
    return typeAndSubmit("追加する名前");
  };

  it("応答待ちの間に再送信しても 1 回しか追加されないこと", async () => {
    const input = renderAndSubmit();
    fireEvent.submit(input.closest("form")!);

    expect(deferred.current.add).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "追加" })).toBeDisabled();
    expect(input).toHaveAttribute("readonly");

    await deferred.current.settle(0, true);
    expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
  });

  it("追加に失敗したときは入力が残り、再送信できること", async () => {
    const input = renderAndSubmit();
    await deferred.current.settle(0, false);

    expect(screen.getByLabelText(label)).toHaveValue("追加する名前");
    fireEvent.submit(input.closest("form")!);
    expect(deferred.current.add).toHaveBeenCalledTimes(2);
  });

  it("キャンセル後に開き直したフォームは、前の応答で閉じないこと", async () => {
    renderAndSubmit();
    fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));
    openForm();
    typeAndSubmit("次の名前");
    expect(deferred.current.add).toHaveBeenCalledTimes(2);

    await deferred.current.settle(0, true);
    expect(screen.getByLabelText(label)).toHaveValue("次の名前");
    expect(screen.getByRole("button", { name: "追加" })).toBeDisabled();
  });
});
