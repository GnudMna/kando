import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Router } from "express";
import { asyncHandler } from "../middleware/asyncHandler.js";

const router = Router();

const currentDir = dirname(fileURLToPath(import.meta.url));
/** ソース実行時は `src/routes/`、本番は `dist/routes/` のどちらも 2 つ上が backend ルート。 */
const backendRoot = join(currentDir, "..", "..");
const specPath = join(backendRoot, "openapi", "openapi.json");
/** `swagger-ui-dist` パッケージの配置先。 */
const swaggerUiRoot = dirname(
  createRequire(import.meta.url).resolve("swagger-ui-dist/package.json"),
);
/** 配信する Swagger UI のファイル。パッケージ内のほかのファイルは公開しない。 */
const swaggerUiFiles = ["swagger-ui.css", "swagger-ui-bundle.js"];

/** ビルド時に生成した OpenAPI 仕様(初回読み込み後キャッシュ)。 */
let cachedSpec: Record<string, unknown> | null = null;

/**
 * ビルド済み OpenAPI JSON を読み込む。
 * @returns パース済み OpenAPI ドキュメント
 */
function loadOpenApiSpec(): Record<string, unknown> {
  if (cachedSpec) {
    return cachedSpec;
  }
  const raw = readFileSync(specPath, "utf-8");
  cachedSpec = JSON.parse(raw) as Record<string, unknown>;
  return cachedSpec;
}

/**
 * GET /api/openapi.json
 * OpenAPI 3.1 仕様を JSON で返す。
 */
router.get(
  "/openapi.json",
  asyncHandler((_req, res) => {
    res.json(loadOpenApiSpec());
  }),
);

/**
 * GET /api/docs/swagger-ui.css, /api/docs/swagger-ui-bundle.js
 * Swagger UI の静的ファイルを返す。外部 CDN は使わず、同じオリジンから配信する。
 */
for (const file of swaggerUiFiles) {
  router.get(`/docs/${file}`, (_req, res, next) => {
    // root を指定しないと、pnpm の `.pnpm` ディレクトリがドットファイル扱いになり 404 になる
    res.sendFile(file, { root: swaggerUiRoot }, (err) => {
      if (err) next(err);
    });
  });
}

/**
 * GET /api/docs
 * Swagger UI で API 仕様を閲覧する HTML ページを返す。
 */
router.get("/docs", (_req, res) => {
  const nonce = randomBytes(16).toString("base64");
  // インライン実行はこのページだけに許可し、インラインスクリプトは nonce で限定する
  res.setHeader(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      `script-src 'self' 'nonce-${nonce}'`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data:",
      "font-src 'self'",
      "connect-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'none'",
    ].join("; "),
  );
  res.type("html").send(`<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Kando API Docs</title>
  <link rel="stylesheet" href="/api/docs/swagger-ui.css" />
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="/api/docs/swagger-ui-bundle.js"></script>
  <script nonce="${nonce}">
    SwaggerUIBundle({
      url: "/api/openapi.json",
      dom_id: "#swagger-ui",
      deepLinking: true,
      // 仕様の検証に外部サービス (validator.swagger.io) を使わない
      validatorUrl: null,
      presets: [SwaggerUIBundle.presets.apis],
      layout: "BaseLayout",
    });
  </script>
</body>
</html>`);
});

/** OpenAPI 仕様配信ルーター。 */
export default router;
