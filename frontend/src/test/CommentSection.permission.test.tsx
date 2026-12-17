import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import { CommentSection } from "../components/CommentSection";
import { CurrentUserContext } from "../context/currentUserContext";

const comments = [
  {
    id: 1,
    task_id: 10,
    content: "既存",
    position: 1000,
    user_id: null,
    author_name: null,
    created_at: "2026-12-01T00:00:00.000Z",
  },
];

describe("CommentSection の権限", () => {
  it("閲覧のみでは追加・削除・編集を出さない", () => {
    render(
      <CommentSection
        comments={comments}
        taskId={10}
        onCommentsChange={vi.fn()}
        permission="view"
      />,
    );

    expect(screen.getByText("既存")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /コメントを追加/ })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "コメント「既存」を削除" }),
    ).toBeNull();
    expect(screen.queryByTitle("クリックして編集")).toBeNull();
  });

  it("コメント権限では投稿だけができる", async () => {
    const onPostComment = vi.fn().mockResolvedValue(undefined);
    const onCommentsChange = vi.fn();
    render(
      <CommentSection
        comments={comments}
        taskId={10}
        onCommentsChange={onCommentsChange}
        permission="comment"
        onPostComment={onPostComment}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /コメントを追加/ }));
    fireEvent.change(screen.getByPlaceholderText("コメントを入力..."), {
      target: { value: "新規" },
    });
    fireEvent.click(screen.getByRole("button", { name: "追加" }));

    await waitFor(() => expect(onPostComment).toHaveBeenCalledWith("新規"));
    expect(onCommentsChange).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("button", { name: "コメント「既存」を削除" }),
    ).toBeNull();
  });
});

describe("CommentSection の投稿者", () => {
  const me = { id: 2, username: "bob", is_admin: false };
  const authored = [
    { ...comments[0], user_id: 2, author_name: "bob", content: "自分の投稿" },
    {
      ...comments[0],
      id: 2,
      user_id: 3,
      author_name: "carol",
      content: "他人の投稿",
    },
  ];
  const renderSection = (
    props: Partial<ComponentProps<typeof CommentSection>>,
  ) =>
    render(
      <CurrentUserContext.Provider value={me}>
        <CommentSection
          comments={authored}
          taskId={10}
          onCommentsChange={vi.fn()}
          {...props}
        />
      </CurrentUserContext.Provider>,
    );
  const deleteButton = (content: string) =>
    screen.queryByRole("button", { name: `コメント「${content}」を削除` });

  it("投稿者名を表示し、記録がなければ投稿者不明にする", () => {
    renderSection({ comments: [...authored, { ...comments[0], id: 3 }] });

    expect(screen.getByText("carol")).toBeInTheDocument();
    expect(screen.getByText("投稿者不明")).toBeInTheDocument();
  });

  it("編集権限があっても、他人のコメントは編集・削除できない", () => {
    renderSection({ permission: "edit" });

    expect(screen.getAllByTitle("クリックして編集")).toHaveLength(1);
    expect(deleteButton("自分の投稿")).toBeInTheDocument();
    expect(deleteButton("他人の投稿")).toBeNull();
  });

  it("行の所有者は他人のコメントを削除できるが編集はできない", () => {
    renderSection({ permission: "edit", isRowOwner: true });

    expect(screen.getAllByTitle("クリックして編集")).toHaveLength(1);
    expect(deleteButton("他人の投稿")).toBeInTheDocument();
  });

  it("コメント権限では自分のコメントをすぐに編集できる", async () => {
    const onUpdateComment = vi.fn().mockResolvedValue(undefined);
    renderSection({ permission: "comment", onUpdateComment });

    fireEvent.click(screen.getByTitle("クリックして編集"));
    fireEvent.change(screen.getByDisplayValue("自分の投稿"), {
      target: { value: "直した" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() =>
      expect(onUpdateComment).toHaveBeenCalledWith(1, "直した"),
    );
  });

  it("コメント権限の削除は確認してから実行する", () => {
    const onDeleteComment = vi.fn().mockResolvedValue(undefined);
    renderSection({ permission: "comment", onDeleteComment });

    fireEvent.click(deleteButton("自分の投稿")!);
    expect(onDeleteComment).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "削除する" }));

    expect(onDeleteComment).toHaveBeenCalledWith(1);
  });
});
