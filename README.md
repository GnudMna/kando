<div align="center">
  <img src="frontend/public/favicon.svg" width="128" height="128" alt="Kando Logo">
  <h1 align="center">Kando</h1>
  <p>複数のプロジェクトを 1 画面で管理する、セルフホスト型のかんばんアプリ</p>

[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite)](https://vite.dev/)
[![Node.js](https://img.shields.io/badge/Node.js-26%2B-339933?logo=node.js)](https://nodejs.org/)
[![Express](https://img.shields.io/badge/Express-5-lightgrey?logo=express&logoColor=white)](https://expressjs.com/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-18-4169E1?logo=postgresql)](https://www.postgresql.org/)
[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker)](https://www.docker.com/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow?logo=opensourceinitiative)](LICENSE)

</div>

---

## ✨ 主な機能

- 🗂️ **行ベースのかんばん**: 行 (プロジェクト) ごとにステータス列を持ち、行を作ると「未着手 / 進行中 / 完了」を自動で用意。行の並び順は利用者ごとに変えられる
- 🔀 **ドラッグ&ドロップ**: ステータス・タスクの並び替えと、ステータス間のタスク移動。編集画面ではサブタスク・チェックリスト・コメントも並び替えられ、スマートフォンでは長押しでドラッグする
- 🧾 **3 つの表示**: かんばん・リスト・ガントチャートをワンクリックで切り替え。ガントチャートはバーのドラッグで日付を変更できる
- 🧰 **タスクの詳細管理**: 開始日・期限・完了状態・サブタスク・チェックリスト・コメント・関連メモを 1 つの画面で編集
- 📅 **期限の強調**: 期限切れ・期限間近 (0〜30 日で調整) のタスクを色で表示
- 🔎 **横断検索**: タスク名・サブタスク・チェックリスト・コメントをすべての行から検索
- 📋 **タスクのコピー**: サブタスク・チェックリスト・コメントごと複製
- 📝 **メモ帳**: 自動保存のメモをタスクと相互にリンク
- 🌓 **ライト / ダークテーマ**: 初期値は OS の設定に追従
- 👥 **複数ユーザーと共有**: 初回登録したユーザーが管理者になり、ほかのユーザーを追加できる。行とメモは相手ができることを権限で選んで共有でき、変更は互いの画面へ自動で反映
- 🔐 **ログイン**: ログアウトは端末ごと。パスワードは自分で変更でき、管理者が再設定もできる

画面ごとの操作は [使い方](docs/user/usage.md) を参照してください。

## 🚀 クイックスタート

Docker と Docker Compose があれば、リポジトリのルートで次を実行するだけで起動します。

```bash
echo "AUTH_SECRET=$(openssl rand -hex 32)" > .env   # 初回だけ。既存の .env は上書きされる
docker compose up --build -d
```

http://localhost:8080 を開き、初回セットアップ画面でユーザーを登録すると使い始められます。

`AUTH_SECRET` (32 バイト以上) は必須で、変えるとログインが無効になります。Windows (PowerShell) での作り方、環境変数の一覧、HTTPS での公開、更新の手順は [導入ガイド](docs/user/getting-started.md) を参照してください。

## 📘 ドキュメント

### 利用者向け

| ドキュメント                                  | 内容                                                   |
| --------------------------------------------- | ------------------------------------------------------ |
| [導入ガイド](docs/user/getting-started.md)    | 起動・初回セットアップ・環境変数・HTTPS での公開・更新 |
| [使い方](docs/user/usage.md)                  | 画面の構成と操作                                       |
| [DB バックアップ / 復元](docs/user/backup.md) | データのバックアップと復元                             |
| [CHANGELOG.md](CHANGELOG.md)                  | 変更履歴と更新時の注意                                 |

### 開発者向け

| ドキュメント                                         | 内容                                                                 |
| ---------------------------------------------------- | -------------------------------------------------------------------- |
| [docs/dev/setup.md](docs/dev/setup.md)               | ローカル開発・環境変数・開発スクリプト                               |
| [docs/dev/testing.md](docs/dev/testing.md)           | テストの実行方法                                                     |
| [docs/dev/architecture.md](docs/dev/architecture.md) | アーキテクチャ・データモデル・セキュリティヘッダー・プロジェクト構成 |
| [docs/dev/api.md](docs/dev/api.md)                   | API リファレンス (エンドポイント・認証・共通仕様)                    |
| [docs/dev/contributing.md](docs/dev/contributing.md) | Git 運用・CHANGELOG・ドキュメントの置き場所                          |
| [backend/README.md](backend/README.md)               | backend の構成・環境変数・起動・マイグレーション                     |
| [frontend/README.md](frontend/README.md)             | frontend の実装上の決まり・キャッシュ同期・構成                      |
| [packages/types/README.md](packages/types/README.md) | 共有型・Zod スキーマ・OpenAPI 生成                                   |

## 📄 ライセンス

[MIT](LICENSE) © 2026 GnudMna
