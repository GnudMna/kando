import { describe, expect, it } from "vitest";
import {
  DEV_AUTH_SECRET,
  MIN_AUTH_SECRET_BYTES,
  isCookieSecure,
  productionEnvError,
  trustProxyHops,
} from "../src/productionEnv.js";

describe("productionEnvError", () => {
  it("本番以外では検査しない", () => {
    expect(productionEnvError({ NODE_ENV: "development" })).toBeNull();
  });

  it("本番で CORS_ORIGIN が無いと失敗する", () => {
    expect(
      productionEnvError({
        NODE_ENV: "production",
        AUTH_SECRET: "a-real-secret-value",
      }),
    ).toMatch(/CORS_ORIGIN/);
  });

  it("本番で AUTH_SECRET が無いと失敗する", () => {
    expect(
      productionEnvError({
        NODE_ENV: "production",
        CORS_ORIGIN: "http://localhost:8080",
      }),
    ).toMatch(/AUTH_SECRET/);
  });

  it("本番で開発用シークレットは拒否する", () => {
    expect(
      productionEnvError({
        NODE_ENV: "production",
        CORS_ORIGIN: "http://localhost:8080",
        AUTH_SECRET: DEV_AUTH_SECRET,
      }),
    ).toMatch(/development placeholder/);
  });

  it("本番で AUTH_SECRET が 32 バイト未満だと失敗する", () => {
    expect(
      productionEnvError({
        NODE_ENV: "production",
        CORS_ORIGIN: "http://localhost:8080",
        AUTH_SECRET: "a".repeat(MIN_AUTH_SECRET_BYTES - 1),
      }),
    ).toMatch(/at least 32 bytes/);
  });

  it("本番で AUTH_SECRET がちょうど 32 バイトなら成功する", () => {
    expect(
      productionEnvError({
        NODE_ENV: "production",
        CORS_ORIGIN: "http://localhost:8080",
        AUTH_SECRET: "a".repeat(MIN_AUTH_SECRET_BYTES),
      }),
    ).toBeNull();
  });

  it("文字数ではなく UTF-8 のバイト数で長さを判定する", () => {
    // 「あ」は 3 バイトなので 10 文字 = 30 バイトで不足
    expect(
      productionEnvError({
        NODE_ENV: "production",
        CORS_ORIGIN: "http://localhost:8080",
        AUTH_SECRET: "あ".repeat(10),
      }),
    ).toMatch(/at least 32 bytes/);
  });

  it("本番で必須値が揃っていれば成功する", () => {
    expect(
      productionEnvError({
        NODE_ENV: "production",
        CORS_ORIGIN: "http://localhost:8080",
        AUTH_SECRET: "a-real-secret-value-0123456789abcdef",
      }),
    ).toBeNull();
  });
});

describe("trustProxyHops", () => {
  it("未指定・空文字なら 1 段", () => {
    expect(trustProxyHops({})).toBe(1);
    expect(trustProxyHops({ TRUST_PROXY: "  " })).toBe(1);
  });

  it("0 以上の整数を段数として返す", () => {
    expect(trustProxyHops({ TRUST_PROXY: "0" })).toBe(0);
    expect(trustProxyHops({ TRUST_PROXY: "2" })).toBe(2);
  });

  it("整数以外は null を返す", () => {
    expect(trustProxyHops({ TRUST_PROXY: "-1" })).toBeNull();
    expect(trustProxyHops({ TRUST_PROXY: "1.5" })).toBeNull();
    expect(trustProxyHops({ TRUST_PROXY: "true" })).toBeNull();
  });
});

describe("isCookieSecure", () => {
  it("COOKIE_SECURE の明示を優先する", () => {
    expect(
      isCookieSecure({ NODE_ENV: "production", COOKIE_SECURE: "false" }),
    ).toBe(false);
    expect(
      isCookieSecure({ NODE_ENV: "development", COOKIE_SECURE: "true" }),
    ).toBe(true);
  });

  it("未指定時は本番だけ Secure にする", () => {
    expect(isCookieSecure({ NODE_ENV: "production" })).toBe(true);
    expect(isCookieSecure({ NODE_ENV: "development" })).toBe(false);
  });
});
