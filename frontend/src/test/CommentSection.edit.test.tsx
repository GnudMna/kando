// CommentSection の編集・並べ替え・失敗時のユニットテスト
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { CommentSection } from "../components/CommentSection";
import { CurrentUserContext } from "../context/currentUserContext";

const me = { id: 2, username: "bob", is_admin: false };

const comments = [1, 2].map((id) => ({
  id,
  task_id: 10,
  content: `コメント${id}`,
  position: id * 1000,
  user_id: 2,
  author_name: "bob",
  created_at: `2026-01-0${id}T00:00:00.000Z`,
}));

/**
 * ログイン中のユーザーを与えて描画する。
 * @param overrides - 上書きする props
 */
function renderSection(
  overrides: Partial<ComponentProps<typeof CommentSection>> = {},
) {
  const onCommentsChange = vi.fn();
  render(
    <CurrentUserContext.Provider value={me}>
      <CommentSection
        comments={comments}
        taskId={10}
        onCommentsChange={onCommentsChange}
        {...overrides}
      />
    </CurrentUserContext.Provider>,
  );
  return { onCommentsChange };
}

const click = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole("button", { name }));
const shownOrder = () =>
  screen.getAllByTitle("クリックして編集").map((node) => node.textContent);

/** 指定したコメントの編集を始め、入力欄を返す。 */
function startEditing(content: string) {
  fireEvent.click(screen.getByText(content));
  return screen.getByDisplayValue(content);
}

describe("CommentSection の表示順", () => {
  it("最新順が既定で、古い順と手動順に切り替えられる", () => {
    renderSection();

    expect(shownOrder()).toEqual(["コメント2", "コメント1"]);
    click("古い順");
    expect(shownOrder()).toEqual(["コメント1", "コメント2"]);
    click("手動順");
    expect(shownOrder()).toEqual(["コメント1", "コメント2"]);
  });

  it("手動順ではドラッグで並べ替える", () => {
    const { onCommentsChange } = renderSection();
    click("手動順");
    const [first, second] = screen
      .getAllByTitle("クリックして編集")
      .map((node) => node.closest(".task-comment-item")!);

    fireEvent.dragStart(first, { dataTransfer: {} });
    fireEvent.dragOver(second);
    fireEvent.drop(second);

    expect(onCommentsChange).toHaveBeenCalledWith([comments[1], comments[0]]);
  });
});

describe("CommentSection の編集", () => {
  it("Ctrl+Enter で前後の空白を除いて反映する", () => {
    const { onCommentsChange } = renderSection();
    const input = startEditing("コメント1");

    fireEvent.change(input, { target: { value: " 変更 " } });
    fireEvent.keyDown(input, { key: "Enter", ctrlKey: true });

    expect(onCommentsChange).toHaveBeenCalledWith([
      { ...comments[0], content: "変更" },
      comments[1],
    ]);
  });

  it.each([
    [
      "Escape",
      (input: HTMLElement) => fireEvent.keyDown(input, { key: "Escape" }),
    ],
    [
      "空にして保存",
      (input: HTMLElement) => {
        fireEvent.change(input, { target: { value: "  " } });
        click("保存");
      },
    ],
  ])("%s では内容を変えずに編集を終える", (_label, finish) => {
    const { onCommentsChange } = renderSection();

    finish(startEditing("コメント1"));

    expect(onCommentsChange).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("削除は配列から取り除く", () => {
    const { onCommentsChange } = renderSection();

    click("コメント「コメント1」を削除");

    expect(onCommentsChange).toHaveBeenCalledWith([comments[1]]);
  });
});

describe("CommentSection のコメント権限での失敗", () => {
  const failing = () => vi.fn().mockRejectedValue(new Error("通信に失敗"));

  it("投稿に失敗したら入力を残してエラーを示す", async () => {
    renderSection({ permission: "comment", onPostComment: failing() });
    click(/コメントを追加/);
    const input = screen.getByPlaceholderText("コメントを入力...");

    fireEvent.change(input, { target: { value: "新規" } });
    click("追加");

    expect(await screen.findByRole("alert")).toHaveTextContent("通信に失敗");
    expect(input).toHaveValue("新規");
  });

  it("更新に失敗したら編集を閉じずにエラーを示す", async () => {
    renderSection({ permission: "comment", onUpdateComment: failing() });
    const input = startEditing("コメント1");

    fireEvent.change(input, { target: { value: "直した" } });
    click("保存");

    expect(await screen.findByRole("alert")).toHaveTextContent("通信に失敗");
    expect(input).toHaveValue("直した");
  });

  it("削除に失敗したらエラーを示す", async () => {
    renderSection({ permission: "comment", onDeleteComment: failing() });

    click("コメント「コメント1」を削除");
    click("削除する");

    expect(await screen.findByRole("alert")).toHaveTextContent("通信に失敗");
  });
});

describe("CommentSection の編集先の切り替え", () => {
  it("別のコメントを編集し始めると、編集中の内容を反映する", () => {
    const { onCommentsChange } = renderSection();
    fireEvent.change(startEditing("コメント1"), {
      target: { value: "変更" },
    });

    startEditing("コメント2");

    expect(onCommentsChange).toHaveBeenCalledWith([
      { ...comments[0], content: "変更" },
      comments[1],
    ]);
  });

  it("コメント権限では投稿せず、編集中の入力を残して知らせる", () => {
    const onUpdateComment = vi.fn();
    renderSection({ permission: "comment", onUpdateComment });
    const input = startEditing("コメント1");
    fireEvent.change(input, { target: { value: "変更" } });

    fireEvent.click(screen.getByText("コメント2"));

    expect(input).toHaveValue("変更");
    expect(screen.getByRole("alert")).toHaveTextContent("保存するかキャンセル");
    expect(onUpdateComment).not.toHaveBeenCalled();
    click("キャンセル");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("コメント権限でも、変更が無ければ切り替える", () => {
    renderSection({ permission: "comment" });
    startEditing("コメント1");

    expect(startEditing("コメント2")).toBeInTheDocument();
  });
});
