# ========================================================================
# Script Name : release.ps1
# Description : リリース手順を一括実行する (バージョン更新 / CHANGELOG / 品質チェック / Git コミット)
# Usage       : git fetch origin develop
#               git switch -c release/v1.1.0 origin/develop
#               ./release.ps1 -Version 1.1.0
#               ./release.ps1 -Bump Patch -DryRun
# Requires    : PowerShell 7.0+, Git, Node.js, pnpm, Docker
#
# 前提:
#   - release/v{version} ブランチ上で実行すること (ブランチ名と更新バージョンが一致必須)
#   - Git タグは Gitea 上で付与する (本スクリプトでは作成しない)
#   - 実処理は scripts/common/release.mjs。本スクリプトは引数を渡すだけ
#
# オプション:
#   -Bump Patch|Minor|Major   現在のバージョンから SemVer インクリメント
#   -Version x.y.z            明示的な新バージョン指定 (-Bump と排他)
#   -Date yyyy-MM-dd          リリース日 (既定: 本日)
#   -DryRun                   変更内容を表示するのみ
#   -SkipCheck                ライセンス・脆弱性・品質チェック・ビルド・E2E をスキップ
#   -SkipE2E                  E2E のみスキップ (PostgreSQL が無い環境向け)
#   -NoCommit                 Git コミットを作成しない
#   -AllowDirty               未コミット変更があっても続行する
#   -SkipDocker               Docker イメージのビルドと保存 (dist/docker/) をスキップ
# ========================================================================

#requires -Version 7.0

[CmdletBinding()]
param(
    [string]$Version,

    [ValidateSet('Patch', 'Minor', 'Major')]
    [string]$Bump,

    [string]$Date,

    [switch]$DryRun,
    [switch]$SkipCheck,
    [switch]$SkipE2E,
    [switch]$NoCommit,
    [switch]$AllowDirty,
    [switch]$SkipDocker
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$projectRoot = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$script = Join-Path $projectRoot 'scripts\common\release.mjs'

$nodeArgs = @($script)
if ($Version) { $nodeArgs += @('--version', $Version) }
if ($Bump) { $nodeArgs += @('--bump', $Bump.ToLowerInvariant()) }
if ($Date) { $nodeArgs += @('--date', $Date) }
if ($DryRun) { $nodeArgs += '--dry-run' }
if ($SkipCheck) { $nodeArgs += '--skip-check' }
if ($SkipE2E) { $nodeArgs += '--skip-e2e' }
if ($NoCommit) { $nodeArgs += '--no-commit' }
if ($AllowDirty) { $nodeArgs += '--allow-dirty' }
if ($SkipDocker) { $nodeArgs += '--skip-docker' }

& node @nodeArgs
exit $LASTEXITCODE
