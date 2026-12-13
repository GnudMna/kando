/**
 * E2E 専用 DB の名前検証と接続先 URL の組み立て。
 * DROP DATABASE を伴うため、誤って開発 DB を消さないよう副作用のない関数に切り出している。
 */

/** E2E 専用 DB 名として許可する形式（英小文字・数字・_ で、_e2e で終わる） */
const E2E_DB_NAME_PATTERN = /^[a-z0-9_]+_e2e$/;

/**
 * E2E 専用 DB の接続先 URL を組み立てる。
 * @param {string} baseUrl - 接続先サーバーと認証情報の取得元（DATABASE_URL）
 * @param {string} dbName - E2E 専用 DB 名
 * @returns {{ e2eUrl: string, adminUrl: string }} E2E 専用 DB の URL と、作成・削除用の管理 DB の URL
 * @throws {Error} DB 名が `_e2e` で終わる形式でない場合、または baseUrl が指す DB と同名の場合
 */
export function resolveE2eDatabase(baseUrl, dbName) {
  if (!E2E_DB_NAME_PATTERN.test(dbName)) {
    throw new Error(
      `E2E_DB_NAME は英小文字・数字・_ のみで、_e2e で終わる必要があります: ${dbName}`,
    );
  }
  const e2e = new URL(baseUrl);
  // 開発 DB を _e2e で終わる名前にしている場合に、同じ DB を削除しないための守り
  if (decodeURIComponent(e2e.pathname.slice(1)) === dbName) {
    throw new Error(
      `E2E_DB_NAME が DATABASE_URL の DB と同じです。別の名前を指定してください: ${dbName}`,
    );
  }
  e2e.pathname = `/${dbName}`;
  const admin = new URL(baseUrl);
  admin.pathname = "/postgres";
  return { e2eUrl: e2e.toString(), adminUrl: admin.toString() };
}
