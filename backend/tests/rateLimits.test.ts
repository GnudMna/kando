import express from "express";
import request from "supertest";
import { describe, it } from "vitest";
import { signAuthToken } from "../src/authToken.js";
import {
  API_LIMIT,
  AUTH_FAILURE_LIMIT,
  AUTH_FAILURE_LIMIT_PER_IP,
  AUTH_FAILURE_LIMIT_PER_USERNAME,
  applyRateLimits,
} from "../src/rateLimits.js";

/**
 * レートリミットテスト用の Express アプリを生成する。
 * login は `ok` ボディが true のときだけ成功(200)、それ以外は 401 を返す。
 * @param options - applyRateLimits に渡すオプション
 * @returns リミッターと簡易ルートを登録した Express アプリ
 */
function createApp(options?: { disableAuthLimit?: boolean }) {
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json());
  applyRateLimits(app, options);
  app.get("/api/auth/status", (_req, res) => {
    res.json({ hasUsers: true });
  });
  app.post("/api/auth/login", (req, res) => {
    res.status(req.body?.ok ? 200 : 401).json({});
  });
  return app;
}

describe("applyRateLimits", () => {
  it("login の失敗が上限を超えると 429 を返す", async () => {
    const app = createApp();
    for (let i = 0; i < AUTH_FAILURE_LIMIT; i++) {
      await request(app).post("/api/auth/login").send({}).expect(401);
    }
    await request(app).post("/api/auth/login").send({}).expect(429);
  });

  it("成功した login は上限に数えない", async () => {
    const app = createApp();
    for (let i = 0; i < AUTH_FAILURE_LIMIT * 2; i++) {
      await request(app).post("/api/auth/login").send({ ok: true }).expect(200);
    }
  });

  it("status は認証専用リミッターの対象外", async () => {
    const app = createApp();
    for (let i = 0; i < AUTH_FAILURE_LIMIT * 2; i++) {
      await request(app).get("/api/auth/status").expect(200);
    }
  });

  it("IP ごとに別カウントになる", async () => {
    const app = createApp();
    for (let i = 0; i < AUTH_FAILURE_LIMIT; i++) {
      await request(app)
        .post("/api/auth/login")
        .set("X-Forwarded-For", "203.0.113.1")
        .send({})
        .expect(401);
    }
    await request(app)
      .post("/api/auth/login")
      .set("X-Forwarded-For", "203.0.113.1")
      .send({})
      .expect(429);
    await request(app)
      .post("/api/auth/login")
      .set("X-Forwarded-For", "203.0.113.2")
      .send({})
      .expect(401);
  });

  it("同じ IP の別ユーザー名は、失敗したユーザー名の制限に巻き込まれない", async () => {
    const app = createApp();
    for (let i = 0; i < AUTH_FAILURE_LIMIT; i++) {
      await request(app)
        .post("/api/auth/login")
        .send({ username: "alice" })
        .expect(401);
    }
    await request(app)
      .post("/api/auth/login")
      .send({ username: " alice " })
      .expect(429);
    await request(app)
      .post("/api/auth/login")
      .send({ username: "bob" })
      .expect(401);
  });

  it("大文字小文字だけが違うユーザー名は同じ制限として数える", async () => {
    const app = createApp();
    for (let i = 0; i < AUTH_FAILURE_LIMIT; i++) {
      await request(app)
        .post("/api/auth/login")
        .send({ username: "alice" })
        .expect(401);
    }
    await request(app)
      .post("/api/auth/login")
      .send({ username: "ALICE" })
      .expect(429);
  });

  it("他の IP から失敗を重ねられても、別の IP の同じユーザー名は止まらない", async () => {
    const app = createApp();
    for (let i = 0; i < AUTH_FAILURE_LIMIT; i++) {
      await request(app)
        .post("/api/auth/login")
        .set("X-Forwarded-For", "203.0.113.1")
        .send({ username: "alice" })
        .expect(401);
    }
    await request(app)
      .post("/api/auth/login")
      .set("X-Forwarded-For", "203.0.113.1")
      .send({ username: "alice" })
      .expect(429);
    await request(app)
      .post("/api/auth/login")
      .set("X-Forwarded-For", "203.0.113.2")
      .send({ username: "alice" })
      .expect(401);
  });

  it("IP を変えても同じユーザー名の失敗は合算して止める", async () => {
    const app = createApp();
    for (let i = 0; i < AUTH_FAILURE_LIMIT_PER_USERNAME; i++) {
      await request(app)
        .post("/api/auth/login")
        .set("X-Forwarded-For", `10.${i >> 8}.${i & 255}.1`)
        .send({ username: "alice" })
        .expect(401);
    }
    await request(app)
      .post("/api/auth/login")
      .set("X-Forwarded-For", "198.51.100.1")
      .send({ username: "alice" })
      .expect(429);
  }, 60_000);

  it("ユーザー名を変えながらの失敗は IP 単位で止める", async () => {
    const app = createApp();
    for (let i = 0; i < AUTH_FAILURE_LIMIT_PER_IP; i++) {
      await request(app)
        .post("/api/auth/login")
        .send({ username: `user${i}` })
        .expect(401);
    }
    await request(app)
      .post("/api/auth/login")
      .send({ username: "another" })
      .expect(429);
  });

  it("全 API の上限は未認証なら IP ごと、偽造トークンでは逃れられない", async () => {
    const app = createApp();
    for (let i = 0; i < API_LIMIT; i++) {
      await request(app)
        .get("/api/auth/status")
        .set("Authorization", `Bearer forged-${i}`)
        .expect(200);
    }
    await request(app)
      .get("/api/auth/status")
      .set("Authorization", "Bearer forged-last")
      .expect(429);
  }, 60_000);

  it("全 API の上限は認証済みユーザーごとに数える", async () => {
    process.env.AUTH_SECRET = "test-secret-for-rate-limit";
    const sessionId = "11111111-1111-4111-8111-111111111111";
    const tokenA = await signAuthToken(1, sessionId);
    const tokenB = await signAuthToken(2, sessionId);
    const app = createApp();
    for (let i = 0; i < API_LIMIT; i++) {
      await request(app)
        .get("/api/auth/status")
        .set("Authorization", `Bearer ${tokenA}`)
        .expect(200);
    }
    await request(app)
      .get("/api/auth/status")
      .set("Authorization", `Bearer ${tokenA}`)
      .expect(429);
    // 同じ IP でも別ユーザー、未認証は残りの枠を使える
    await request(app)
      .get("/api/auth/status")
      .set("Authorization", `Bearer ${tokenB}`)
      .expect(200);
    await request(app).get("/api/auth/status").expect(200);
  }, 60_000);

  it("disableAuthLimit では認証専用リミッターを適用しない", async () => {
    const app = createApp({ disableAuthLimit: true });
    for (let i = 0; i < AUTH_FAILURE_LIMIT * 2; i++) {
      await request(app).post("/api/auth/login").send({}).expect(401);
    }
  });
});
