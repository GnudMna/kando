// TaskEditModal コンポーネントのユニットテスト
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TaskEditModal } from "../components/TaskEditModal";
import * as api from "../api";
import * as memosApi from "../api/memos";
import {
  baseTask,
  taskWithChecklists,
  taskWithSubtasks,
  createQueryWrapper,
} from "./testUtils";

vi.mock("../api");
vi.mock("../api/memos");

describe("TaskEditModal", () => {
  const onClose = vi.fn();
  const onTaskUpdated = vi.fn();

  /** メモキャッシュを温めてからモーダルを描画し、初期表示が安定するまで待つ。 */
  const renderModal = async (task = baseTask) => {
    render(
      <TaskEditModal
        task={task}
        onClose={onClose}
        onTaskUpdated={onTaskUpdated}
      />,
      { wrapper: createQueryWrapper() },
    );

    await waitFor(() => {
      expect(
        screen.getByRole("dialog", { name: "タスクを編集" }),
      ).toBeInTheDocument();
    });
  };

  /** 保存処理。非同期 state 更新が完了するまで待つ。 */
  const waitForSaveToSettle = async () => {
    await waitFor(() => {
      const saveButton = screen.queryByRole("button", {
        name: "保存して閉じる",
      });
      if (saveButton) {
        expect(saveButton).not.toBeDisabled();
      }
    });
  };

  beforeEach(() => {
    vi.clearAllMocks();
    onClose.mockReset();
    onTaskUpdated.mockReset();
    vi.mocked(memosApi.fetchMemos).mockResolvedValue([]);
  });

  it("タスク内容とモーダルタイトルが表示されること", async () => {
    await renderModal();
    expect(screen.getByLabelText("タスク内容")).toHaveValue("テストタスク");
  });

  it("閉じるボタンで onClose('dismiss') が呼ばれること", async () => {
    const user = userEvent.setup();
    await renderModal();
    await user.click(screen.getByLabelText("編集モーダルを閉じる"));
    expect(onClose).toHaveBeenCalledWith("dismiss");
  });

  it("未編集で Esc を押すと確認なしで onClose('dismiss') が呼ばれること", async () => {
    const user = userEvent.setup();
    await renderModal();
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledWith("dismiss");
  });

  it("編集後に×ボタンで閉じると確認が出て、破棄するまで閉じないこと", async () => {
    const user = userEvent.setup();
    await renderModal();
    await user.type(screen.getByLabelText("タスク内容"), "追記");
    await user.click(screen.getByLabelText("編集モーダルを閉じる"));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText("変更の破棄")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "破棄する" }));
    expect(onClose).toHaveBeenCalledWith("dismiss");
  });

  it("編集後に Esc を押すと確認が出て、「編集を続ける」で閉じずに戻れること", async () => {
    const user = userEvent.setup();
    await renderModal();
    await user.type(screen.getByLabelText("タスク内容"), "追記");
    await user.keyboard("{Escape}");
    expect(screen.getByText("変更の破棄")).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.queryByText("変更の破棄")).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByLabelText("タスク内容")).toHaveValue("テストタスク追記");
  });

  it("チェックリスト入力中の Esc は入力の取り消しだけでモーダルを閉じないこと", async () => {
    const user = userEvent.setup();
    await renderModal();
    await user.click(screen.getByText("チェック項目を追加"));
    await user.type(screen.getByPlaceholderText("チェック項目..."), "あ");
    await user.keyboard("{Escape}");
    expect(
      screen.queryByPlaceholderText("チェック項目..."),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("変更の破棄")).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("サブタスク入力中の Esc は入力の取り消しだけでモーダルを閉じないこと", async () => {
    const user = userEvent.setup();
    await renderModal();
    await user.click(screen.getByText("サブタスクを追加"));
    await user.keyboard("{Escape}");
    expect(screen.getByText("サブタスクを追加")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it.each([
    ["サブタスクを追加", "サブタスク名..."],
    ["チェック項目を追加", "チェック項目..."],
    ["コメントを追加", "コメントを入力..."],
  ])(
    "「%s」の入力を確定せずに×で閉じると確認が出ること",
    async (openLabel, placeholder) => {
      const user = userEvent.setup();
      await renderModal();
      await user.click(screen.getByText(openLabel));
      await user.type(screen.getByPlaceholderText(placeholder), "入力途中");
      await user.click(screen.getByLabelText("編集モーダルを閉じる"));
      expect(screen.getByText("変更の破棄")).toBeInTheDocument();
      expect(onClose).not.toHaveBeenCalled();
    },
  );

  it.each(["×", "Esc"])(
    "コメント権限で入力途中のまま %s で閉じると確認が出ること",
    async (how) => {
      const user = userEvent.setup();
      render(
        <TaskEditModal
          task={baseTask}
          onClose={onClose}
          onTaskUpdated={onTaskUpdated}
          permission="comment"
        />,
        { wrapper: createQueryWrapper() },
      );
      await user.click(screen.getByText("コメントを追加"));
      await user.type(
        screen.getByPlaceholderText("コメントを入力..."),
        "入力途中",
      );
      if (how === "×") {
        await user.click(screen.getByLabelText("編集モーダルを閉じる"));
      } else {
        await user.tab();
        await user.keyboard("{Escape}");
      }
      expect(screen.getByText("変更の破棄")).toBeInTheDocument();
      expect(onClose).not.toHaveBeenCalled();
    },
  );

  /** beforeunload を発火し、ブラウザの離脱確認が出るかを返す。 */
  const warnsBeforeLeave = () =>
    !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));

  it("未編集ならタブを閉じるときに警告しないこと", async () => {
    await renderModal();
    expect(warnsBeforeLeave()).toBe(false);
  });

  it("未保存の編集がある間だけ、タブを閉じるときに警告すること", async () => {
    const user = userEvent.setup();
    await renderModal();
    const input = screen.getByLabelText("タスク内容");
    await user.type(input, "追記");
    expect(warnsBeforeLeave()).toBe(true);

    await user.clear(input);
    await user.type(input, baseTask.content);
    expect(warnsBeforeLeave()).toBe(false);
  });

  it("確定していない入力があれば、タブを閉じるときに警告すること", async () => {
    const user = userEvent.setup();
    await renderModal();
    await user.click(screen.getByText("コメントを追加"));
    await user.type(
      screen.getByPlaceholderText("コメントを入力..."),
      "入力途中",
    );
    expect(warnsBeforeLeave()).toBe(true);
  });

  it("サブタスク名の編集中は、タブを閉じるときに警告すること", async () => {
    const user = userEvent.setup();
    await renderModal(taskWithSubtasks);
    await user.click(screen.getByText(taskWithSubtasks.subtasks[0].content));
    expect(warnsBeforeLeave()).toBe(false);

    await user.keyboard("追記");
    expect(warnsBeforeLeave()).toBe(true);
  });

  it("モーダルが閉じたあとは警告しないこと", async () => {
    const user = userEvent.setup();
    const { unmount } = render(
      <TaskEditModal
        task={baseTask}
        onClose={onClose}
        onTaskUpdated={onTaskUpdated}
      />,
      { wrapper: createQueryWrapper() },
    );
    await user.type(screen.getByLabelText("タスク内容"), "追記");
    unmount();
    expect(warnsBeforeLeave()).toBe(false);
  });

  it("入力欄を開いただけなら確認なしで閉じること", async () => {
    const user = userEvent.setup();
    await renderModal();
    await user.click(screen.getByText("コメントを追加"));
    await user.click(screen.getByText("サブタスクを追加"));
    await user.click(screen.getByLabelText("編集モーダルを閉じる"));
    expect(onClose).toHaveBeenCalledWith("dismiss");
  });

  it("確定していない入力も含めて保存すること", async () => {
    const user = userEvent.setup();
    vi.mocked(api.saveTaskSnapshot).mockResolvedValue(baseTask);
    await renderModal();
    await user.click(screen.getByText("コメントを追加"));
    await user.type(
      screen.getByPlaceholderText("コメントを入力..."),
      "途中のコメント",
    );
    await user.click(screen.getByText("サブタスクを追加"));
    await user.type(
      screen.getByPlaceholderText("サブタスク名..."),
      "途中のサブタスク",
    );
    await user.click(screen.getByText("チェック項目を追加"));
    await user.type(
      screen.getByPlaceholderText("チェック項目..."),
      "途中の項目",
    );
    await user.click(screen.getByRole("button", { name: "保存して閉じる" }));

    await waitFor(() => expect(onClose).toHaveBeenCalledWith("saved"));
    expect(api.saveTaskSnapshot).toHaveBeenCalledWith(
      1,
      expect.objectContaining({
        comments: [expect.objectContaining({ content: "途中のコメント" })],
        subtasks: [expect.objectContaining({ content: "途中のサブタスク" })],
        checklists: [expect.objectContaining({ content: "途中の項目" })],
      }),
    );
  });

  it("編集中で確定していないコメントも保存すること", async () => {
    const user = userEvent.setup();
    vi.mocked(api.saveTaskSnapshot).mockResolvedValue(baseTask);
    await renderModal({
      ...baseTask,
      comments: [
        {
          id: 5,
          task_id: 1,
          content: "元の本文",
          created_at: "2026-01-01T00:00:00.000Z",
          position: 1000,
          user_id: null,
          author_name: null,
        },
      ],
    });
    await user.click(screen.getByText("元の本文"));
    await user.type(screen.getByDisplayValue("元の本文"), "と追記");
    await user.click(screen.getByRole("button", { name: "保存して閉じる" }));

    await waitFor(() => expect(onClose).toHaveBeenCalledWith("saved"));
    expect(api.saveTaskSnapshot).toHaveBeenCalledWith(
      1,
      expect.objectContaining({
        comments: [{ id: 5, content: "元の本文と追記" }],
      }),
    );
  });

  it("別の追加欄を開いても、入力中のチェック項目が残ること", async () => {
    const user = userEvent.setup();
    await renderModal(taskWithSubtasks);
    const openButtons = screen.getAllByText("チェック項目を追加");
    await user.click(openButtons[0]);
    await user.type(
      screen.getByPlaceholderText("チェック項目..."),
      "切り替え前の項目",
    );
    await user.click(screen.getAllByText("チェック項目を追加")[0]);

    expect(screen.getByText("切り替え前の項目")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("チェック項目...")).toHaveValue("");
  });

  it("追加欄を開いたサブタスクが無くなっても、Esc が効くこと", async () => {
    const user = userEvent.setup();
    await renderModal(taskWithSubtasks);
    // 0 番目はタスク直下、1 番目が最初のサブタスクの追加ボタン
    await user.click(screen.getAllByText("チェック項目を追加")[1]);
    await user.click(
      screen.getByRole("button", {
        name: `サブタスク「${taskWithSubtasks.subtasks[0].content}」を削除`,
      }),
    );
    await user.keyboard("{Escape}");

    expect(screen.getByText("変更の破棄")).toBeInTheDocument();
  });

  it("IME 変換中の Esc ではモーダルを閉じないこと", async () => {
    await renderModal();
    fireEvent.keyDown(document, { key: "Escape", isComposing: true });
    // Safari は isComposing が false で keyCode 229 になる
    fireEvent.keyDown(document, { key: "Escape", keyCode: 229 });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("保存成功時に saveTaskSnapshot・onTaskUpdated・onClose が呼ばれること", async () => {
    const user = userEvent.setup();
    const savedTask = { ...baseTask, content: "更新後のタスク" };
    vi.mocked(api.saveTaskSnapshot).mockResolvedValue(savedTask);

    await renderModal();
    const textarea = screen.getByLabelText("タスク内容");
    await user.clear(textarea);
    await user.type(textarea, "更新後のタスク");
    await user.click(screen.getByRole("button", { name: "保存して閉じる" }));

    await waitFor(() => {
      expect(api.saveTaskSnapshot).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ content: "更新後のタスク" }),
      );
      expect(onTaskUpdated).toHaveBeenCalledWith(savedTask);
      expect(onClose).toHaveBeenCalledWith("saved");
    });
  });

  it("保存失敗時にエラーメッセージが表示されること", async () => {
    const user = userEvent.setup();
    vi.mocked(api.saveTaskSnapshot).mockRejectedValue(new Error("network"));

    await renderModal();
    await user.click(screen.getByRole("button", { name: "保存して閉じる" }));

    await waitFor(() => {
      expect(
        screen.getByText("保存中にエラーが発生しました。再試行してください。"),
      ).toBeInTheDocument();
    });
    await waitForSaveToSettle();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("チェックリスト項目をトグルして保存できること", async () => {
    const user = userEvent.setup();
    const savedTask = {
      ...taskWithChecklists,
      checklists: taskWithChecklists.checklists.map((item) =>
        item.id === 101 ? { ...item, completed: true } : item,
      ),
    };
    vi.mocked(api.saveTaskSnapshot).mockResolvedValue(savedTask);

    await renderModal(taskWithChecklists);
    await user.click(
      screen.getByRole("button", {
        name: "チェックリスト「チェック項目A」を完了にする",
      }),
    );
    await user.click(screen.getByRole("button", { name: "保存して閉じる" }));

    await waitFor(() => {
      expect(api.saveTaskSnapshot).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          checklists: expect.arrayContaining([
            expect.objectContaining({
              content: "チェック項目A",
              completed: true,
            }),
          ]),
        }),
      );
    });
  });

  it("チェックリスト項目を追加できること", async () => {
    const user = userEvent.setup();
    await renderModal();

    await user.click(screen.getByText("チェック項目を追加"));
    await user.type(
      screen.getByPlaceholderText("チェック項目..."),
      "新しいチェック項目",
    );
    await user.click(screen.getByRole("button", { name: "追加" }));

    expect(screen.getByText("新しいチェック項目")).toBeInTheDocument();
  });

  it("サブタスクを追加できること", async () => {
    const user = userEvent.setup();
    await renderModal();

    await user.click(screen.getByText("サブタスクを追加"));
    await user.type(
      screen.getByPlaceholderText("サブタスク名..."),
      "新しいサブタスク",
    );
    await user.click(screen.getByRole("button", { name: "追加" }));

    expect(screen.getByText("新しいサブタスク")).toBeInTheDocument();
  });

  it("完了状態をトグルできること", async () => {
    const user = userEvent.setup();
    await renderModal();
    await user.click(
      screen.getByRole("button", { name: "未完了（クリックで完了にする）" }),
    );
    expect(
      screen.getByRole("button", { name: "完了済み（クリックで戻す）" }),
    ).toBeInTheDocument();
  });

  it("メモ一覧取得後に空メッセージが表示されること", async () => {
    vi.mocked(memosApi.fetchMemos).mockResolvedValue([]);

    render(
      <TaskEditModal
        task={baseTask}
        onClose={onClose}
        onTaskUpdated={onTaskUpdated}
      />,
      { wrapper: createQueryWrapper() },
    );

    await waitFor(() => {
      expect(memosApi.fetchMemos).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(
        screen.getByText(
          "メモがありません。メモ帳からメモを作成してください。",
        ),
      ).toBeInTheDocument();
    });
  });

  it("期限付きタスクを保存できること", async () => {
    const user = userEvent.setup();
    const taskWithDue = { ...baseTask, due_date: "2026-12-25" };
    vi.mocked(api.saveTaskSnapshot).mockResolvedValue(taskWithDue);

    await renderModal(taskWithDue);
    expect(screen.getByLabelText("期限")).toHaveValue("2026-12-25");
    await user.click(screen.getByRole("button", { name: "保存して閉じる" }));

    await waitFor(() => {
      expect(api.saveTaskSnapshot).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ due_date: "2026-12-25" }),
      );
    });
  });

  it("チェックリスト項目を削除できること", async () => {
    const user = userEvent.setup();
    await renderModal(taskWithChecklists);
    await user.click(
      screen.getByRole("button", {
        name: "チェックリスト「チェック項目A」を削除",
      }),
    );
    expect(screen.queryByText("チェック項目A")).not.toBeInTheDocument();
  });

  it("サブタスクを削除できること", async () => {
    const user = userEvent.setup();
    await renderModal(taskWithSubtasks);
    await user.click(
      screen.getByRole("button", {
        name: "サブタスク「サブタスク1」を削除",
      }),
    );
    expect(screen.queryByText("サブタスク1")).not.toBeInTheDocument();
  });

  it("サブタスクの期限を設定して保存ペイロードに含めること", async () => {
    const user = userEvent.setup();
    vi.mocked(api.saveTaskSnapshot).mockResolvedValue(taskWithSubtasks);

    await renderModal(taskWithSubtasks);
    const input = screen.getByLabelText("サブタスク「サブタスク1」の期限");
    await user.type(input, "2026-08-15");
    await user.click(screen.getByRole("button", { name: "保存して閉じる" }));

    await waitFor(() => {
      expect(api.saveTaskSnapshot).toHaveBeenCalledWith(
        taskWithSubtasks.id,
        expect.objectContaining({
          subtasks: [
            expect.objectContaining({
              id: 201,
              content: "サブタスク1",
              due_date: "2026-08-15",
            }),
          ],
        }),
      );
    });
    await waitForSaveToSettle();
  });

  it("サブタスクの期限を空にすると null で保存すること", async () => {
    const user = userEvent.setup();
    vi.mocked(api.saveTaskSnapshot).mockResolvedValue(taskWithSubtasks);
    const task = {
      ...taskWithSubtasks,
      subtasks: [{ ...taskWithSubtasks.subtasks[0], due_date: "2026-08-15" }],
    };

    await renderModal(task);
    await user.clear(screen.getByLabelText("サブタスク「サブタスク1」の期限"));
    await user.click(screen.getByRole("button", { name: "保存して閉じる" }));

    await waitFor(() => {
      expect(api.saveTaskSnapshot).toHaveBeenCalledWith(
        task.id,
        expect.objectContaining({
          subtasks: [expect.objectContaining({ id: 201, due_date: null })],
        }),
      );
    });
    await waitForSaveToSettle();
  });

  it("サブタスクの期限が親タスクの期限より後なら注意を表示すること", async () => {
    await renderModal({
      ...taskWithSubtasks,
      due_date: "2026-08-10",
      subtasks: [{ ...taskWithSubtasks.subtasks[0], due_date: "2026-08-15" }],
    });

    expect(screen.getByRole("note")).toHaveTextContent(
      "親タスクの期限 (2026/08/10) より後です",
    );
  });

  it("サブタスクの期限が親タスクの期限以前なら注意を表示しないこと", async () => {
    await renderModal({
      ...taskWithSubtasks,
      due_date: "2026-08-15",
      subtasks: [{ ...taskWithSubtasks.subtasks[0], due_date: "2026-08-15" }],
    });

    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });

  it("サブタスクの完了を切り替えて保存ペイロードに含めること", async () => {
    const user = userEvent.setup();
    vi.mocked(api.saveTaskSnapshot).mockResolvedValue(taskWithSubtasks);

    await renderModal(taskWithSubtasks);
    await user.click(
      screen.getByRole("button", {
        name: "サブタスク「サブタスク1」を完了にする",
      }),
    );
    expect(screen.getByText("サブタスク1")).toHaveClass(
      "subtask-title-completed",
    );
    await user.click(screen.getByRole("button", { name: "保存して閉じる" }));

    await waitFor(() => {
      expect(api.saveTaskSnapshot).toHaveBeenCalledWith(
        taskWithSubtasks.id,
        expect.objectContaining({
          subtasks: [expect.objectContaining({ id: 201, completed: true })],
        }),
      );
    });
    await waitForSaveToSettle();
  });
});
