#!/bin/bash
# ========================================================================
# Script Name : release.sh
# Description : リリース手順を一括実行する (バージョン更新 / CHANGELOG / 品質チェック / Git コミット)
# Usage       : git fetch origin develop
#               git switch -c release/v1.1.0 origin/develop
#               ./release.sh --version 1.1.0
#               ./release.sh --bump patch --dry-run
# Requires    : Git, Node.js, pnpm, Docker
#
# 前提:
#   - release/v{version} ブランチ上で実行すること (ブランチ名と更新バージョンが一致必須)
#   - Git タグは Gitea 上で付与する (本スクリプトでは作成しない)
#   - 実処理は scripts/common/release.mjs。引数はそのまま渡す
#
# オプション:
#   --bump patch|minor|major  現在のバージョンから SemVer インクリメント
#   --version x.y.z           明示的な新バージョン指定 (--bump と排他)
#   --date yyyy-MM-dd         リリース日 (既定: 本日)
#   --dry-run                 変更内容を表示するのみ
#   --skip-check              ライセンス・脆弱性・品質チェック・ビルド・E2E をスキップ
#   --skip-e2e                E2E のみスキップ (PostgreSQL が無い環境向け)
#   --no-commit               Git コミットを作成しない
#   --allow-dirty             未コミット変更があっても続行する
#   --skip-docker             Docker イメージのビルドと保存 (dist/docker/) をスキップ
# ========================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPT_DIR/../common/cd-project-root.sh"

exec node "$PROJECT_ROOT/scripts/common/release.mjs" "$@"
