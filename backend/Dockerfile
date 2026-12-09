# =============================================================================
# バックエンド単体 Dockerfile
# 本番環境でも使えるように、ビルドとランタイムを分離したマルチステージ構成にしています
# =============================================================================

# ---- ビルドステージ ----
FROM node:26-alpine AS backend-build
RUN npm install -g pnpm@11.13.1
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY backend/package.json ./backend/
COPY packages/types ./packages/types
RUN pnpm install --frozen-lockfile --filter "./backend..."
COPY backend ./backend
RUN pnpm --filter @kando/types run build && pnpm --filter ./backend run build

# ---- 本番ランタイムステージ ----
FROM node:26-alpine AS backend-runtime
RUN npm install -g pnpm@11.13.1
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY backend/package.json ./backend/
COPY packages/types/package.json ./packages/types/
COPY --from=backend-build /app/packages/types/dist ./packages/types/dist
RUN pnpm install --frozen-lockfile --prod --filter "./backend..."
COPY --from=backend-build /app/backend/dist ./backend/dist
COPY --from=backend-build /app/backend/openapi ./backend/openapi
COPY backend/migrations ./backend/migrations

# root で動かさない。ランタイムはファイルを書き込まないので、読み取り権限だけで足りる
USER node

# pnpm --filter ./backend run と同じく backend ディレクトリを cwd にする
WORKDIR /app/backend

EXPOSE 3001
# マイグレーション後に exec で sh を node に置き換え、node を PID 1 にする。
# これで docker stop の SIGTERM が server.ts のシャットダウン処理まで届く
CMD ["sh", "-c", "node dist/migrate.js && exec node dist/server.js"]
