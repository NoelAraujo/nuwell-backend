import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { canonicalPayload } from "../middleware/canonicalPayload.js";
import { errorHandler } from "../middleware/errorHandler.js";
import { createLiveActivityRouter } from "../routes/liveActivity.js";

const SESSION = "7F3A-1C2D";
const USERS = {
  "teacher-token": { role: "teacher", sessionId: SESSION, jti: "t-1" },
  "student-a": {
    role: "student",
    sessionId: SESSION,
    jti: "jti-a",
    studentKey: "student-key-a",
  },
  "student-b": {
    role: "student",
    sessionId: SESSION,
    jti: "jti-b",
    studentKey: "student-key-b",
  },
  "other-session": { role: "teacher", sessionId: "OTHER", jti: "t-2" },
  "revoked-token": { role: "teacher", sessionId: SESSION, jti: "revoked" },
};

function createRedis() {
  const strings = new Map();
  return {
    setEx: vi.fn(async (k, _t, v) => strings.set(k, v)),
    set: vi.fn(async (k, v) => strings.set(k, String(v))),
    expire: vi.fn(async () => 1),
    get: vi.fn(async (k) => strings.get(k) || null),
    del: vi.fn(async (k) => strings.delete(k)),
    incr: vi.fn(async () => 1),
    hSet: vi.fn(async () => 1),
    hGet: vi.fn(async () => null),
    hVals: vi.fn(async () => []),
    eval: vi.fn(async () => 1),
  };
}

function createApp(mode) {
  const redis = createRedis();
  const logger = {
    warn: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
  };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.id = "image-auth-test";
    req.container = {
      getRedis: () => redis,
      getLogger: () => logger,
      getTokenService: () => ({
        verifyTokenSignature: (token) => {
          if (!USERS[token]) {
            throw Object.assign(new Error("bad"), {
              name: "JsonWebTokenError",
            });
          }
          return USERS[token];
        },
        isTokenRevoked: async (jti) => jti === "revoked",
      }),
    };
    next();
  });
  app.set("io", { to: () => ({ emit: vi.fn() }) });
  app.use(canonicalPayload);
  app.use(
    "/api/live-activity",
    createLiveActivityRouter({ activityAuthMode: mode }),
  );
  app.use(errorHandler);
  return { app, logger };
}

async function seedImage(app) {
  const started = await request(app)
    .post("/api/live-activity/start")
    .set("Authorization", "Bearer teacher-token")
    .send({
      kind: "open-response.text",
      sessionId: SESSION,
      slideId: "s",
      slideTitle: "t",
      activityKey: "k",
      prompt: "p",
      durationSeconds: 120,
      allowImage: true,
    });
  const activityId = started.body.data.activity.id;
  const uploaded = await request(app)
    .post(`/api/live-activity/${SESSION}/open-response-image`)
    .set("Authorization", "Bearer student-a")
    .field("activityId", activityId)
    .field("studentId", "student-key-a")
    .attach("image", Buffer.from("89504e470d0a1a0a", "hex"), {
      filename: "r.png",
      contentType: "image/png",
    });
  expect(uploaded.status).toBe(201);
  return `/api/live-activity/${SESSION}/open-response/${activityId}/image/${uploaded.body.data.contentKey}`;
}

const get = (app, url, token) => {
  const r = request(app).get(url);
  return token ? r.set("Authorization", `Bearer ${token}`) : r;
};

describe("GET open-response image: autorizacao", () => {
  it("enforce: sem token 401 E_AUTH, token ruim 401, outra sessao 403, revogado 403", async () => {
    const { app } = createApp("enforce");
    const url = await seedImage(app);

    for (const [token, status] of [
      [null, 401],
      ["lixo", 401],
      ["other-session", 403],
      ["revoked-token", 403],
    ]) {
      const res = await get(app, url, token);
      expect(res.status).toBe(status);
      expect(res.body.error?.code ?? res.body.code).toBe("E_AUTH");
    }
  });

  it("enforce: professor e dono leem com cabecalhos seguros; outro aluno recebe 403", async () => {
    const { app } = createApp("enforce");
    const url = await seedImage(app);

    for (const token of ["teacher-token", "student-a"]) {
      const res = await get(app, url, token);
      expect(res.status).toBe(200);
      expect(res.headers["content-type"]).toContain("image/png");
      expect(res.headers["x-content-type-options"]).toBe("nosniff");
      expect(res.headers["cache-control"]).toBe("private, no-store");
    }

    const other = await get(app, url, "student-b");
    expect(other.status).toBe(403);
  });

  it("warn: deixa passar e loga activity_auth_would_deny", async () => {
    const { app, logger } = createApp("warn");
    const url = await seedImage(app);

    expect((await get(app, url)).status).toBe(200);
    expect((await get(app, url, "student-b")).status).toBe(200);
    const events = logger.warn.mock.calls.map((c) => c[1]?.event);
    expect(events.filter((e) => e === "activity_auth_would_deny")).toHaveLength(
      2,
    );
  });

  it("off: nao checa nada", async () => {
    const { app, logger } = createApp("off");
    const url = await seedImage(app);
    expect((await get(app, url)).status).toBe(200);
    expect(logger.warn).not.toHaveBeenCalled();
  });
});
