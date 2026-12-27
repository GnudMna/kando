// ConfirmDialog コンポーネントのユニットテスト
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ConfirmDialog } from "../components/ConfirmDialog";

describe("ConfirmDialog", () => {
  it("メッセージが表示されること", () => {
    render(
      <ConfirmDialog
        message="本当に削除しますか？"
        onConfirm={() => {}}
        onCancel={() => {}}
      />,
    );
    expect(
      screen.getByRole("dialog", { name: "削除の確認" }),
    ).toBeInTheDocument();
    expect(screen.getByText("本当に削除しますか？")).toBeInTheDocument();
  });

  it("削除ボタン押下で onConfirm が呼ばれること", () => {
    const onConfirm = vi.fn();
    render(
      <ConfirmDialog
        message="削除しますか？"
        onConfirm={onConfirm}
        onCancel={() => {}}
      />,
    );
    fireEvent.click(screen.getByText("削除する"));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("キャンセルボタン押下で onCancel が呼ばれること", () => {
    const onCancel = vi.fn();
    render(
      <ConfirmDialog
        message="削除しますか？"
        onConfirm={() => {}}
        onCancel={onCancel}
      />,
    );
    fireEvent.click(screen.getByText("キャンセル"));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("オーバーレイクリックで onCancel が呼ばれること", () => {
    const onCancel = vi.fn();
    render(
      <ConfirmDialog
        message="削除しますか？"
        onConfirm={() => {}}
        onCancel={onCancel}
      />,
    );
    fireEvent.click(screen.getByTestId("confirm-dialog-overlay"));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("ダイアログ内で押して枠外で離しても onCancel が呼ばれないこと", () => {
    const onCancel = vi.fn();
    render(
      <ConfirmDialog
        message="削除しますか？"
        onConfirm={() => {}}
        onCancel={onCancel}
      />,
    );
    const overlay = screen.getByTestId("confirm-dialog-overlay");
    fireEvent.mouseDown(screen.getByText("削除しますか？"));
    fireEvent.mouseUp(overlay);
    // ブラウザは押下と解放の要素が違うと、共通の親であるオーバーレイで click を発火する
    fireEvent.click(overlay);
    expect(onCancel).not.toHaveBeenCalled();
  });
});
