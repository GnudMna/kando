import { hash, parseOptions, verify } from "@node-rs/bcrypt";

/** bcrypt コスト係数 */
export const BCRYPT_ROUNDS = 12;

/**
 * パスワードを bcrypt でハッシュ化する。
 * ネイティブ実装をスレッドプールで実行するため、計算中もイベントループは止まらない。
 * @param password - 平文のパスワード
 * @returns bcrypt ハッシュ
 */
export function hashPassword(password: string): Promise<string> {
  return hash(password, { cost: BCRYPT_ROUNDS });
}

/**
 * パスワードが bcrypt ハッシュと一致するかを返す。
 * 形式が不正なハッシュは例外ではなく不一致として扱う。
 * @param password - 平文のパスワード
 * @param passwordHash - 保存済みの bcrypt ハッシュ
 * @returns 一致すれば `true`
 */
export function verifyPassword(
  password: string,
  passwordHash: string,
): Promise<boolean> {
  return verify(password, passwordHash);
}

/**
 * ハッシュに含まれるコスト係数を返す。
 * @param passwordHash - bcrypt ハッシュ
 * @returns コスト係数
 */
export function getHashCost(passwordHash: string): number {
  return parseOptions(passwordHash).cost;
}

/**
 * ユーザーが存在しない場合のタイミング攻撃対策用ダミーハッシュ。
 * 起動時に実際の cost で一度だけ生成し、ログインのたびに使い回す。
 */
export const DUMMY_HASH: Promise<string> = hashPassword(
  "dummy-password-for-timing",
);
// 起動直後に reject されても未処理の拒否にならないよう、使用時に改めて待つ
DUMMY_HASH.catch(() => undefined);
