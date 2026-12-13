import { RefreshCw } from "lucide-react";

/** `ServerUnavailableScreen` コンポーネントの props。 */
interface Props {
  /** 再試行ボタン押下時のコールバック */
  onRetry: () => void;
}

/**
 * サーバーに接続できず認証状態を確認できないときの画面。
 * 自動でも再確認するが、すぐ確かめたいときのために再試行ボタンを置く。
 * @param onRetry - 再試行コールバック
 * @returns 接続エラー画面の JSX 要素
 */
export function ServerUnavailableScreen({ onRetry }: Props) {
  return (
    <div className="login-screen">
      <div className="login-card">
        <div className="login-brand">
          <img
            src="/favicon.svg"
            alt=""
            className="app-logo login-logo"
            aria-hidden="true"
          />
          <h1 className="app-title login-title">Kando</h1>
        </div>

        <div className="login-form">
          <p className="login-error" role="alert">
            サーバーに接続できません。
          </p>
          <p className="server-unavailable-hint">
            起動中の場合はしばらく待つと自動で接続します。
          </p>
          <button
            type="button"
            className="btn btn-primary login-submit"
            onClick={onRetry}
          >
            <RefreshCw size={15} aria-hidden="true" />
            再試行
          </button>
        </div>
      </div>
    </div>
  );
}
