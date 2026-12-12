/**
 * 開発モードで backend（:3001）と frontend（:5173）を起動する。
 * Usage: node scripts/common/dev.mjs [--install|-i]
 */
import {
  installIfRequested,
  pnpm,
  spawnPnpm,
  superviseUntilExit,
} from "./lib.mjs";

console.log("Kando を開発モードで起動します...\n");
installIfRequested();

pnpm("バックエンドの DB マイグレーション", [
  "--filter",
  "./backend",
  "run",
  "migrate:dev",
]);
// Vite 8 は起動時に依存関係を走査するため、@kando/types の dist が先に必要
pnpm("共有型パッケージのビルド", ["--filter", "@kando/types", "run", "build"]);

const backend = spawnPnpm("バックエンド API (Port 3001)", [
  "--filter",
  "./backend",
  "run",
  "dev",
]);
const frontend = spawnPnpm("フロントエンド Vite (Port 5173)", [
  "--filter",
  "./frontend",
  "run",
  "dev",
  "--host",
]);

console.log(
  "\n開発サーバーが起動しました。終了するには Ctrl+C を押してください。",
);
await superviseUntilExit([backend, frontend]);
