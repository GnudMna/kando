/**
 * ルート直下のスクリプト類 (e2e / scripts / playwright.config.mjs /
 * .claude/hooks / .devcontainer) 用の ESLint 設定。
 * 各 workspace (backend / frontend / packages/types) は自前の設定で検査する。
 */
import js from "@eslint/js";
import globals from "globals";

export default [
  {
    ignores: [
      "backend/**",
      "frontend/**",
      "packages/**",
      "**/node_modules/**",
      "**/coverage/**",
      "**/dist/**",
      "playwright-report/**",
      "test-results/**",
      "e2e/.auth/**",
    ],
  },
  js.configs.recommended,
  {
    files: ["**/*.{js,mjs,cjs}"],
    languageOptions: {
      globals: globals.node,
    },
    rules: {
      "no-unused-vars": [
        "error",
        { varsIgnorePattern: "^_", argsIgnorePattern: "^_" },
      ],
    },
  },
  {
    // page.evaluate() のコールバックはブラウザ側で実行される
    files: ["e2e/**/*.mjs"],
    languageOptions: {
      globals: globals.browser,
    },
  },
];
