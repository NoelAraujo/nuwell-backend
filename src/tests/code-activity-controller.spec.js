import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { canonicalPayload } from "../middleware/canonicalPayload.js";
import { errorHandler } from "../middleware/errorHandler.js";
import { createCodeActivityRouter } from "../routes/codeActivity.js";

function createRedisMock() {
  const strings = new Map();
  const hashes = new Map();

  return {
    setEx: vi.fn(async (key, _ttl, value) => {
      strings.set(key, value);
      return "OK";
    }),
    expire: vi.fn(async () => 1),
    get: vi.fn(async (key) => strings.get(key) || null),
    del: vi.fn(async (key) => strings.delete(key)),
    hSet: vi.fn(async (key, field, value) => {
      if (!hashes.has(key)) {
        hashes.set(key, new Map());
      }
      hashes.get(key).set(field, value);
      return 1;
    }),
    hVals: vi.fn(async (key) =>
      Array.from((hashes.get(key) || new Map()).values()),
    ),
  };
}

function createApp({ tokenService } = {}) {
  const redis = createRedisMock();
  const logger = {
    warn: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
  };
  const emit = vi.fn();
  const to = vi.fn(() => ({ emit }));
  const app = express();

  app.use(express.json());
  app.use((req, _res, next) => {
    req.id = "code-activity-controller-test-id";
    req.container = {
      getRedis: () => redis,
      getLogger: () => logger,
      getTokenService: () =>
        tokenService || {
          verifyTokenSignature: vi.fn(),
          isTokenRevoked: vi.fn(async () => false),
        },
    };
    next();
  });
  app.set("io", { to });
  app.use(canonicalPayload);
  app.use("/api/code-activity", createCodeActivityRouter());
  app.use(errorHandler);

  return { app, emit, to };
}

describe("CodeActivityController characterization", () => {
  it("preserva start 201 sem Authorization, usando sessionId do body", async () => {
    const { app } = createApp();

    const response = await request(app).post("/api/code-activity/start").send({
      sessionId: "ROOM-NOAUTH",
      slideId: "slide-1",
      slideTitle: "Python",
      language: "python",
      sourceCode: 'print("oi")',
      totalLines: 1,
      mode: "typing",
      durationSeconds: 600,
    });

    expect(response.status).toBe(201);
    expect(response.body.success).toBe(true);
    expect(response.body.data.activity.sessionId).toBe("ROOM-NOAUTH");
  });

  it("preserva 403 quando o token vem revogado (jti + isTokenRevoked = true)", async () => {
    const tokenService = {
      verifyTokenSignature: vi.fn(() => ({
        jti: "revoked-jti",
        sessionId: "ROOM-REVOKED",
        role: "teacher",
      })),
      isTokenRevoked: vi.fn(async () => true),
    };
    const { app } = createApp({ tokenService });

    const response = await request(app)
      .post("/api/code-activity/start")
      .set("Authorization", "Bearer revoked-token")
      .send({
        sessionId: "ROOM-REVOKED",
        slideId: "slide-1",
        slideTitle: "Python",
        language: "python",
        sourceCode: 'print("oi")',
        totalLines: 1,
        mode: "typing",
        durationSeconds: 600,
      });

    expect(response.status).toBe(403);
    expect(response.body.success).toBe(false);
    expect(response.body.error.code).toBe("E_AUTH");
    expect(tokenService.verifyTokenSignature).toHaveBeenCalledWith(
      "revoked-token",
    );
    expect(tokenService.isTokenRevoked).toHaveBeenCalledWith("revoked-jti");
  });

  it("cai reason para 'ended' quando nao esta em SESSION_LIFECYCLE_REASONS", async () => {
    const { app } = createApp();

    const response = await request(app)
      .post("/api/code-activity/ROOM-LIFECYCLE/session")
      .send({ reason: "abducted-by-aliens" });

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data).toMatchObject({
      sessionId: "ROOM-LIFECYCLE",
      reason: "ended",
      notified: true,
    });
  });

  it("rejeita sessionId maior que 64 caracteres no lifecycle", async () => {
    const { app } = createApp();
    const tooLong = "A".repeat(65);

    const response = await request(app)
      .post(`/api/code-activity/${tooLong}/session`)
      .send({ reason: "ended" });

    expect(response.status).toBe(400);
    expect(response.body.success).toBe(false);
    expect(response.body.error.code).toBe("E_VALIDATION");
  });
});
