import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CommentSection } from "../components/CommentSection";

const comments = [
  {
    id: 1,
    task_id: 10,
    content: "既存",
    position: 1000,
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
