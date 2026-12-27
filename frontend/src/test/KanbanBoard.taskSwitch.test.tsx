// 編集画面を開いたまま別のタスクを開く操作のテスト
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { KanbanBoard } from "../components/kanban/KanbanBoard";
import { useBoard } from "../hooks/useBoard";
import { useAppNavigation } from "../context/useAppNavigation";
import * as api from "../api";
import * as memosApi from "../api/memos";
import {
  baseTask,
  createMockUseBoardReturn,
  createQueryWrapper,
  sampleBoardRows,
} from "./testUtils";
import type { Task } from "../types";

vi.mock("../hooks/useBoard");
vi.mock("../api");
vi.mock("../api/memos");

const otherTask: Task = { ...baseTask, id: 2, content: "別のタスク" };

/** メモの「関連タスク」と同じ経路でタスクを開くボタン。 */
function OpenTaskButtons() {
  const { openTask } = useAppNavigation();
  return (
    <>
      <button type="button" onClick={() => openTask(baseTask.id)}>
        Aを開く
      </button>
      <button type="button" onClick={() => openTask(otherTask.id)}>
        Bを開く
      </button>
    </>
  );
}

describe("KanbanBoard のタスク切り替え", () => {
  const user = userEvent.setup();
  const contentInput = () => screen.getByLabelText("タスク内容");
  const click = (name: string) =>
    fireEvent.click(screen.getByRole("button", { name }));

  /** タスク A を開き、内容を書き換える。 */
  const editTaskA = async () => {
    click("Aを開く");
    await screen.findByRole("dialog", { name: "タスクを編集" });
    await user.clear(contentInput());
    await user.type(contentInput(), "Aの編集");
  };

  beforeEach(() => {
    vi.clearAllMocks();
    const rows = structuredClone(sampleBoardRows);
    rows[0].columns[0].tasks.push(structuredClone(otherTask));
    vi.mocked(useBoard).mockReturnValue(
      createMockUseBoardReturn({ rows }) as ReturnType<typeof useBoard>,
    );
    vi.mocked(memosApi.fetchMemos).mockResolvedValue([]);
    vi.mocked(api.saveTaskSnapshot).mockImplementation(async (id) => ({
      ...baseTask,
      id,
    }));
    render(
      <>
        <OpenTaskButtons />
        <KanbanBoard />
      </>,
      { wrapper: createQueryWrapper() },
    );
  });

  it("未編集なら確認なしで切り替わり、切り替え先の内容で保存すること", async () => {
    click("Aを開く");
    await screen.findByRole("dialog", { name: "タスクを編集" });
    click("Bを開く");

    expect(contentInput()).toHaveValue("別のタスク");
    expect(screen.queryByText("変更の破棄")).not.toBeInTheDocument();
    click("保存して閉じる");
    await vi.waitFor(() =>
      expect(api.saveTaskSnapshot).toHaveBeenCalledWith(
        2,
        expect.objectContaining({ content: "別のタスク" }),
      ),
    );
  });

  it("未保存の編集があると確認が出て、「編集を続ける」で元のタスクに残ること", async () => {
    await editTaskA();
    click("Bを開く");

    expect(screen.getByText("変更の破棄")).toBeInTheDocument();
    click("編集を続ける");
    expect(contentInput()).toHaveValue("Aの編集");
    expect(screen.queryByText("変更の破棄")).not.toBeInTheDocument();
  });

  it("「破棄する」で切り替わり、前の編集内容を引き継がないこと", async () => {
    await editTaskA();
    click("Bを開く");
    click("破棄する");

    expect(contentInput()).toHaveValue("別のタスク");
  });

  it("同じタスクを開き直しても入力中の内容が残ること", async () => {
    await editTaskA();
    click("Aを開く");

    expect(contentInput()).toHaveValue("Aの編集");
    expect(screen.queryByText("変更の破棄")).not.toBeInTheDocument();
  });

  it("保存中に別のタスクを開くと、保存の完了後に切り替わること", async () => {
    let finishSave: (task: Task) => void = () => {};
    vi.mocked(api.saveTaskSnapshot).mockReturnValue(
      new Promise<Task>((resolve) => {
        finishSave = resolve;
      }),
    );
    await editTaskA();
    click("保存して閉じる");
    click("Bを開く");

    expect(contentInput()).toHaveValue("Aの編集");
    expect(screen.queryByText("変更の破棄")).not.toBeInTheDocument();
    finishSave({ ...baseTask, content: "Aの編集" });
    await vi.waitFor(() => expect(contentInput()).toHaveValue("別のタスク"));
  });

  it("閉じた画面の保存が後から終わっても、今の画面を閉じないこと", async () => {
    let finishSave: (task: Task) => void = () => {};
    vi.mocked(api.saveTaskSnapshot).mockReturnValue(
      new Promise<Task>((resolve) => {
        finishSave = resolve;
      }),
    );
    await editTaskA();
    click("保存して閉じる");
    click("編集モーダルを閉じる");
    click("破棄する");
    click("Bを開く");

    finishSave({ ...baseTask, content: "Aの編集" });
    // 保存後の処理は、ボードへの反映と画面を閉じる呼び出しが続けて走る
    const { updateTask } = vi.mocked(useBoard).mock.results[0].value;
    await vi.waitFor(() => expect(updateTask).toHaveBeenCalled());
    expect(contentInput()).toHaveValue("別のタスク");
  });

  it("新規タスクの下書きからも、確認を経て切り替わること", async () => {
    fireEvent.click(screen.getAllByRole("button", { name: /タスクを追加/ })[0]);
    await screen.findByRole("dialog", { name: "タスクを編集" });
    await user.type(contentInput(), "の下書き");
    fireEvent.click(screen.getAllByRole("button", { name: /タスクを追加/ })[1]);

    expect(screen.getByText("変更の破棄")).toBeInTheDocument();
    click("破棄する");
    expect(contentInput()).toHaveValue("新しいタスク");
  });
});
