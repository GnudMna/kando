# 開発規約

## Git 運用

### ブランチ

- 作業ブランチは最新の `origin/develop` から切り、Pull Request の向き先も `develop` にする。`main` へはリリースのときだけ、`release/v{version}` から取り込む ([ブランチの流れ](#ブランチの流れ))
- upstream は `develop` (`main`) にしない
- 1 ブランチ 1 目的にする。無関係な修正は別ブランチに分ける
- ブランチ名は `<prefix>/<kebab-case>`。後半は内容が分かる英小文字・数字・ハイフンで書く (例: `fix/ipc-line-limit`, `refactor/split-large-files`)
- prefix は次から選ぶ。新機能と既存機能の変更はどちらも `feature` を使う (`feat` / `update` は使わない)

| prefix     | 用途                         | コミットの Type   |
| :--------- | :--------------------------- | :---------------- |
| `feature`  | 新機能・既存機能の変更       | `Feat` / `Update` |
| `fix`      | 不具合修正                   | `Fix`             |
| `refactor` | 挙動を変えない内部の整理     | `Refactor`        |
| `perf`     | パフォーマンス改善           | `Perf`            |
| `chore`    | ビルド・依存・設定・開発環境 | `Chore`           |
| `docs`     | ドキュメント                 | `Docs`            |
| `test`     | テストの追加・修正           | `Test`            |
| `security` | 脆弱性・防御の強化           | `Security`        |
| `release`  | `release/v{version}` の形式  | `Release`         |

### ブランチの流れ

```text
feature/* (fix/* など)
  ↓ Squash
develop
  ↓ ブランチを切る
release/v{version}
  ↓ Merge Commit
main
  ↓ Merge Commit
develop
```

| 向き                             | マージ方法     | 内容                                                               |
| :------------------------------- | :------------- | :----------------------------------------------------------------- |
| 作業ブランチ → `develop`         | Squash         | 通常の変更。1 Pull Request が 1 コミットになる                     |
| `develop` → `release/v{version}` | ブランチを切る | リリース準備。バージョン更新と CHANGELOG の確定までをここで行う    |
| `release/v{version}` → `main`    | Merge Commit   | リリースの取り込み。`main` はリリース済みの状態だけを持つ          |
| `main` → `develop`               | Merge Commit   | `release/v{version}` のコミットと `main` の履歴を `develop` へ戻す |

- `release/v{version}` は `main` へ取り込んだ後に削除する
- `main` へ直接コミットしない。`develop` と `main` の差はリリース時の取り込みだけにする

### リリース

リリースは [Dev Container](setup.md#dev-containervs-code--cursor) 内で実行する (品質チェックと E2E が DB に接続し、イメージの保存に Docker CLI を使うため。ホストで実行すると中断する)。`release/v{version}` を `origin/develop` から切り、そのブランチ上で、コンテナ内のターミナルから次を実行する。

```bash
git fetch origin develop
git switch -c release/v1.1.0 origin/develop
pnpm run release --version 1.1.0   # または --bump patch|minor|major。--dry-run で変更内容だけ確認できる
```

- ルートと `backend` / `frontend` / `packages/types` の `package.json` の version を更新し、CHANGELOG の `Unreleased` を `## {version} - {日付}` へ移す
- 続けてライセンス・脆弱性チェック、品質チェック、ビルド、E2E を実行し、すべて通ったら `Release: v{version}` でコミットする。途中で失敗すると、更新したファイルを元に戻して止まる。修正してコミットしてから同じコマンドで再実行する。E2E を省くのは `--skip-e2e`
- 実 DB の結合テスト (`pnpm run test:integration`) は含まれない。先に実行しておく
- コミット後に `kando-backend:{version}` / `kando-frontend:{version}` の Docker イメージをビルドし、`dist/docker/` へ `.tar.gz` で保存する (`gunzip -c <file> | docker load` で読み込める)。省くのは `--skip-docker`。Dev Container はホストの Docker を使う (`docker-outside-of-docker`) ため、ホストで Docker が起動している必要がある
- ほかのオプション (`--skip-check`・`--no-commit`・`--allow-dirty`・`--date`) は `scripts/common/release.mjs` の先頭のコメントを参照する
- push・Pull Request・タグ付けは手動で行う。`release/v{version}` → `main` (Merge Commit)、`main` に Gitea 上でタグ `v{version}`、`main` → `develop` (Merge Commit) の順で、最後に `release/v{version}` を削除する

### worktree

`git worktree` で作ったブランチは `<ユーザー名>/<作業名>` のような自動の名前が付く。そのまま使わず、最初のコミットの前に規約の名前へ改める。

```powershell
git fetch origin develop

# 新しくブランチを切る (develop を checkout しない)
git switch -c <prefix>/<kebab-case> origin/develop

# 自動命名のブランチを使う (origin/develop より進んでいないことを確認する)
git branch -m <prefix>/<kebab-case>
```

- `develop` は別の worktree が checkout していることがあるため、worktree 内で `develop` を切り替えて `git pull` しない。常に `git fetch` して `origin/develop` を起点にする
- 起点が古いときは、未 push に限り `git rebase origin/develop` で取り込む

### コミット

- コミットメッセージは `<Type>: <日本語の要約>`。Type は上表の `Feat` / `Update` / `Fix` / `Refactor` / `Perf` / `Test` / `Docs` / `Chore` / `Security` (リリースは `Release: v{version}`)
- 要約は体言止めで、不具合は症状と修正を書く (例: `Fix: 列の並び替えで末尾のタスクが消える問題を修正`)。句点は付けない
- 1 コミット 1 目的にする。コードを変えたら、対応するテストとドキュメントを同じコミットに含める
- 利用者に影響する変更は [CHANGELOG.md](../../CHANGELOG.md) の `Unreleased` に同じコミットで追記する。書き方は [CHANGELOG の規約](#changelog) に従う
- `--no-verify` でのフックのスキップは、原因が分かっていて Pull Request に理由を書けるときだけにする

### CHANGELOG

[CHANGELOG.md](../../CHANGELOG.md) には利用者から見た変更を記載する。

各リリースは次の節で分類する (該当が無い節は省略する)。

| 節                   | 内容                                                   |
| :------------------- | :----------------------------------------------------- |
| **Breaking changes** | 互換性のない変更 (公開 API・環境変数・操作) と移行方法 |
| **Added**            | 新機能                                                 |
| **Changed**          | 既存機能の変更                                         |
| **Fixed**            | 不具合修正                                             |
| **Performance**      | 利用者が体感できる性能改善                             |
| **Security**         | 脆弱性・防御の強化                                     |
| **Removed**          | 削除した機能                                           |

項目は次のとおり書く。

- 利用者に影響する変更だけを書く。利用者から見える画面・操作・挙動の変化を基準にし、内部の仕組みの変更は書かない。API の仕様変更は、利用者がその API を直接使う場合に限り書く (同梱の画面だけが使う内部 API の変更は書かない)。テスト・リファクタリング・開発用スクリプト・ドキュメント整理・依存更新など、利用者から見えない変更は書かない (セキュリティ修正の依存更新は除く)
- 1 項目 1 文で、100 字程度までにする。補足は入れ子の箇条書きにする
- 文末は「〜した」とせず、「〜を追加」「〜を修正」のように体言止めにする (動詞は「〜する」の形)
- 利用者から見た症状と、変更後の挙動を書く。原因や内部実装の説明は書かない
- 識別子・キー名・ファイル名の列挙は避け、必要なものだけ書く (API 利用者向けの Breaking changes では、エンドポイント名やフィールド名を書いてよい)
- 直前のリリースとの差分として書く。`Unreleased` で追加・変更した機能の不具合を直したときは、Fixed に足さず元の項目を書き換える (リリース済みの版の利用者はその不具合に出会わないため)。性能の数値なども、直前のリリースとの比較にする
- 更新時に利用者の作業が要る変更 (環境変数の変更・再ログインなど) は Breaking changes に書く

### Pull Request

- 作成前に `pnpm run test` (整形チェック・lint・型チェック・単体/ルーターテスト) を通す。整形のずれは `pnpm run format` で直す。通せなかった項目は本文に書く
- 向き先は `develop`。リリースのときだけ [ブランチの流れ](#ブランチの流れ) の向きに従う
- タイトルはコミットメッセージと同じ `<Type>: <日本語の要約>` にする。`develop` への Squash で、タイトルとその参照番号がコミットの件名、本文がコミットの本文になる。テンプレート (`.gitea/default_merge_message/SQUASH_TEMPLATE.md`) は件名だけを定める。本文は Gitea が Pull Request の本文と `Co-authored-by:` から組み立てるため、テンプレートに `${PullRequestDescription}` を入れると本文が二重になる。リリースの Merge Commit は `MERGE_TEMPLATE.md` が件名と本文 (Pull Request の本文) を定める
- 本文は [テンプレート](../../.gitea/PULL_REQUEST_TEMPLATE.md) に沿って書く。項目は次のとおり

| 項目     | 内容                                   |
| :------- | :------------------------------------- |
| 概要     | 何を変えたか。不具合修正なら症状と原因 |
| 変更内容 | 具体的な変えた内容                     |
| 動作確認 | 実行した品質チェックと手動確認の内容   |
| 備考     | 備考                                   |

- 本文がそのままコミットの本文になるため、Squash 後も履歴として読める内容にする

## ドキュメント

コードを変えたら、対応するドキュメントを同じコミットで更新する。置き場所は次のとおり。

| 読み手                  | 場所                                                                  | 内容                                                       |
| :---------------------- | :-------------------------------------------------------------------- | :--------------------------------------------------------- |
| 利用者 (運用する人)     | [`docs/user/`](../user/)                                              | 導入・設定・使い方・バックアップ。内部の仕組みは書かない   |
| 開発者 (リポジトリ全体) | `docs/dev/`                                                           | 開発環境・テスト・アーキテクチャ・API・この規約            |
| 開発者 (パッケージ単位) | `backend/README.md`・`frontend/README.md`・`packages/types/README.md` | そのパッケージの実装上の決まり・環境変数・スクリプト・構成 |

- 同じ内容を複数の場所に書かない。ほかの文書にある内容はリンクで参照する
- 変更のたびに更新が要る主な箇所
  - API のエンドポイント・挙動: [api.md](api.md)
  - 環境変数: `.env.example` と [backend/README.md](../../backend/README.md) の表。Compose で渡す変数は [導入ガイド](../user/getting-started.md) の表も
  - DB マイグレーション: [backend/README.md のマイグレーション履歴](../../backend/README.md#マイグレーション履歴)
  - DB のテーブルや関連: [architecture.md のデータモデル](architecture.md#データモデル)
  - 画面の操作: [使い方](../user/usage.md)
  - ブラウザ (localStorage) に保存する設定: [使い方](../user/usage.md#ブラウザに保存される設定) と [frontend/README.md](../../frontend/README.md#ローカル保存される設定) の表
  - 開発用スクリプト: [setup.md の開発スクリプト](setup.md#開発スクリプト)
