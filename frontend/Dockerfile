# =============================================================================
# フロントエンド専用の Dockerfile
# 本番用のマルチステージビルドで、Vite ビルド成果物を nginx で配信します
# =============================================================================

# ---- ステージ1: ビルド ----
# マニフェストとロックファイルを先にコピーして、ソース変更時に pnpm install のキャッシュを再利用する
FROM node:26-alpine AS build
RUN npm install -g pnpm@11.13.1

WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY frontend/package.json ./frontend/
COPY packages/types ./packages/types
RUN pnpm install --frozen-lockfile --filter "./frontend..." --filter @kando/types
COPY frontend ./frontend
# @kando/types の dist は .dockerignore で除外されるため、Vite ビルド前に生成する
RUN pnpm --filter @kando/types run build && pnpm --filter ./frontend run build

# ---- ステージ2: 配信 ----
# ビルド成果物のみを非 root で動く nginx (unprivileged, alpine-slim) イメージにコピーして静的ファイルを配信する
FROM nginxinc/nginx-unprivileged:alpine-slim
# カスタム nginx 設定を配置する
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
# ビルド済み静的ファイルを nginx の配信ディレクトリにコピーする
COPY --from=build /app/frontend/dist /usr/share/nginx/html
# HTTP ポートを公開する
EXPOSE 8080
# nginx をフォアグラウンドで起動する（デーモンモードを無効化）
CMD ["nginx", "-g", "daemon off;"]
