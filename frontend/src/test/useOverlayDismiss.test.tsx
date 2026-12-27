// オーバーレイのクリックでダイアログを閉じる判定のテスト
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DialogShell } from "../components/DialogShell";

const setup = () => {
  const onClose = vi.fn();
  render(
    <DialogShell title="設定" onClose={onClose}>
      <input aria-label="名前" />
    </DialogShell>,
  );
  const overlay = screen.getByRole("dialog").parentElement!;
  const input = screen.getByRole("textbox", { name: "名前" });
  return { onClose, overlay, input, user: userEvent.setup() };
};

/** `from` で左ボタンを押し、`to` まで移動して離す */
const drag = (
  user: ReturnType<typeof userEvent.setup>,
  from: Element,
  to: Element,
) =>
  user.pointer([
    { keys: "[MouseLeft>]", target: from },
    { target: to },
    { keys: "[/MouseLeft]" },
  ]);

describe("オーバーレイのクリックで閉じる判定", () => {
  it("オーバーレイのクリックで閉じること", async () => {
    const { onClose, overlay, user } = setup();
    await user.click(overlay);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("ダイアログ内で押して枠外で離しても閉じないこと", async () => {
    const { onClose, overlay, input, user } = setup();
    await drag(user, input, overlay);
    // user-event は押下と解放の要素が違うと click を出さないため、ブラウザと同じく共通の親で発火させる
    fireEvent.click(overlay);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("枠外で押してダイアログ内で離しても閉じないこと", async () => {
    const { onClose, overlay, input, user } = setup();
    await drag(user, overlay, input);
    fireEvent.click(overlay);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("ドラッグの後でも、次のオーバーレイのクリックでは閉じること", async () => {
    const { onClose, overlay, input, user } = setup();
    await drag(user, input, overlay);
    await user.click(overlay);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
