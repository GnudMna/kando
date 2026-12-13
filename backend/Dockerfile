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
RUN pnpm install --frozen-lockfile --filter "./backend..." --filter @kando/types
COPY backend ./backend
RUN pnpm --filter @kando/types run build && pnpm --filter ./backend run build

# ---- 本番依存ステージ ----
# pnpm とそのキャッシュ・ストアをランタイムに持ち込まないため、本番依存のインストールはここで済ませる
FROM node:26-alpine AS backend-deps
RUN npm install -g pnpm@11.13.1
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY backend/package.json ./backend/
COPY packages/types/package.json ./packages/types/
COPY --from=backend-build /app/packages/types/dist ./packages/types/dist
RUN pnpm install --frozen-lockfile --prod --filter "./backend..." --filter @kando/types

# ---- 本番ランタイムステージ ----
# pnpm は入れない。依存はシンボリックリンクごと backend-deps からコピーする
FROM node:26-alpine AS backend-runtime
WORKDIR /app
COPY --from=backend-deps /app/package.json ./
COPY --from=backend-deps /app/node_modules ./node_modules
COPY --from=backend-deps /app/packages ./packages
COPY --from=backend-deps /app/backend/package.json ./backend/
COPY --from=backend-deps /app/backend/node_modules ./backend/node_modules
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
