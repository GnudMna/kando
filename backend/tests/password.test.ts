import { describe, expect, it } from "vitest";
import {
  BCRYPT_ROUNDS,
  DUMMY_HASH,
  getHashCost,
  hashPassword,
  verifyPassword,
} from "../src/password.js";

describe("password", () => {
  it("hashPassword は BCRYPT_ROUNDS のハッシュを作り verifyPassword で照合できる", async () => {
    const hash = await hashPassword("validpassword12");

    expect(hash).toHaveLength(60);
    expect(getHashCost(hash)).toBe(BCRYPT_ROUNDS);
    expect(await verifyPassword("validpassword12", hash)).toBe(true);
    expect(await verifyPassword("wrongpassword12", hash)).toBe(false);
  });

  it("bcryptjs で作成済みの既存ハッシュも照合できる", async () => {
    // bcryptjs で hashSync("legacy-password", 4) して生成した値
    const legacyHash =
      "$2b$04$GNeJ2gmqowZj4XEBT7y1/efM4Vqe4OKMq6lTSmTRMdXrkXtqW/bsi";

    expect(await verifyPassword("legacy-password", legacyHash)).toBe(true);
    expect(await verifyPassword("other-password", legacyHash)).toBe(false);
  });

  it("形式が不正なハッシュは例外ではなく不一致になる", async () => {
    expect(await verifyPassword("validpassword12", "not-a-hash")).toBe(false);
  });

  it("DUMMY_HASH は実際の cost で生成される", async () => {
    expect(getHashCost(await DUMMY_HASH)).toBe(BCRYPT_ROUNDS);
  });
});
