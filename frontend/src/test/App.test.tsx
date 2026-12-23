import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../App";
import { useAuth } from "../hooks/useAuth";
import { createQueryWrapper } from "./testUtils";

vi.mock("../hooks/useAuth");
vi.mock("../components/kanban/KanbanBoard", () => ({
  KanbanBoard: () => <div data-testid="kanban-board">KanbanBoard</div>,
}));
vi.mock("../components/MemoPanel", () => ({
  MemoPanel: ({ onClose }: { onClose: () => void }) => (
    <div data-testid="memo-panel">
      <button type="button" onClick={onClose}>
        メモを閉じる
      </button>
    </div>
  ),
}));

describe("App", () => {
  const login = vi.fn();
  const register = vi.fn();
  const logout = vi.fn();
  const confirmLogout = vi.fn();
  const cancelLogout = vi.fn();
  const clearError = vi.fn();
  const retry = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    document.documentElement.dataset.theme = "";
  });

  const renderApp = () => render(<App />, { wrapper: createQueryWrapper() });

  it("認証確認中は何も表示しない", () => {
    vi.mocked(useAuth).mockReturnValue({
      status: "checking",
      login,
      register,
      logout,
      logoutUnsaved: false,
      confirmLogout,
      cancelLogout,
      error: null,
      clearError,
      retry,
    });

    const { container } = renderApp();
    expect(container).toBeEmptyDOMElement();
  });

  it("サーバーに接続できないときは接続エラーと再試行ボタンを表示する", async () => {
    vi.mocked(useAuth).mockReturnValue({
      status: "unavailable",
      login,
      register,
      logout,
      logoutUnsaved: false,
      confirmLogout,
      cancelLogout,
      error: null,
      clearError,
      retry,
    });

    renderApp();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "サーバーに接続できません",
    );
    expect(
      screen.queryByRole("button", { name: "ログイン" }),
    ).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "再試行" }));
    expect(retry).toHaveBeenCalled();
  });

  it("未登録時は登録画面を表示する", () => {
    vi.mocked(useAuth).mockReturnValue({
      status: "unregistered",
      login,
      register,
      logout,
      logoutUnsaved: false,
      confirmLogout,
      cancelLogout,
      error: null,
      clearError,
      retry,
    });

    renderApp();
    expect(
      screen.getByRole("button", { name: "アカウントを作成" }),
    ).toBeInTheDocument();
  });

  it("未ログイン時はログイン画面を表示する", () => {
    vi.mocked(useAuth).mockReturnValue({
      status: "unauthenticated",
      login,
      register,
      logout,
      logoutUnsaved: false,
      confirmLogout,
      cancelLogout,
      error: null,
      clearError,
      retry,
    });

    renderApp();
    expect(
      screen.getByRole("button", { name: "ログイン" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "新規登録" }),
    ).not.toBeInTheDocument();
  });

  it("認証済み時はボードとヘッダーを表示する", () => {
    vi.mocked(useAuth).mockReturnValue({
      status: "authenticated",
      login,
      register,
      logout,
      logoutUnsaved: false,
      confirmLogout,
      cancelLogout,
      error: null,
      clearError,
      retry,
    });

    renderApp();
    expect(screen.getByText("Kando")).toBeInTheDocument();
    expect(screen.getByTestId("kanban-board")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "ログアウト" }),
    ).toBeInTheDocument();
  });

  it("テーマ切替で data-theme を更新する", async () => {
    const user = userEvent.setup();
    vi.mocked(useAuth).mockReturnValue({
      status: "authenticated",
      login,
      register,
      logout,
      logoutUnsaved: false,
      confirmLogout,
      cancelLogout,
      error: null,
      clearError,
      retry,
    });

    renderApp();
    expect(document.documentElement.dataset.theme).toBe("dark");

    await user.click(
      screen.getByRole("button", { name: "ライトモードに切り替え" }),
    );
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(window.localStorage.getItem("kando-theme")).toBe("light");
  });

  it("テーマ未保存なら OS のカラースキーム設定に従う", () => {
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query: string) =>
        ({
          matches: query === "(prefers-color-scheme: light)",
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
        }) as MediaQueryList,
    );
    vi.mocked(useAuth).mockReturnValue({
      status: "authenticated",
      login,
      register,
      logout,
      logoutUnsaved: false,
      confirmLogout,
      cancelLogout,
      error: null,
      clearError,
      retry,
    });

    renderApp();
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(window.localStorage.getItem("kando-theme")).toBeNull();
  });

  it("保存済みのテーマは OS 設定より優先する", () => {
    window.localStorage.setItem("kando-theme", "dark");
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query: string) =>
        ({
          matches: true,
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
        }) as MediaQueryList,
    );
    vi.mocked(useAuth).mockReturnValue({
      status: "authenticated",
      login,
      register,
      logout,
      logoutUnsaved: false,
      confirmLogout,
      cancelLogout,
      error: null,
      clearError,
      retry,
    });

    renderApp();
    expect(document.documentElement.dataset.theme).toBe("dark");
  });

  it("保存できない入力があるときは、破棄してログアウトするかを確認する", async () => {
    vi.mocked(useAuth).mockReturnValue({
      status: "authenticated",
      login,
      register,
      logout,
      logoutUnsaved: true,
      confirmLogout,
      cancelLogout,
      error: null,
      clearError,
      retry,
    });

    renderApp();
    await userEvent.click(screen.getByRole("button", { name: "キャンセル" }));
    expect(cancelLogout).toHaveBeenCalledTimes(1);
    expect(confirmLogout).not.toHaveBeenCalled();

    await userEvent.click(
      screen.getByRole("button", { name: "破棄してログアウト" }),
    );
    expect(confirmLogout).toHaveBeenCalledTimes(1);
  });
});
