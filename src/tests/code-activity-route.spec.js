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

function createApp() {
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
    req.id = "code-activity-route-test-id";
    req.container = {
      getRedis: () => redis,
      getLogger: () => logger,
      getTokenService: () => ({
        verifyTokenSignature: vi.fn(),
        isTokenRevoked: vi.fn(),
      }),
    };
    next();
  });
  app.set("io", { to });
  app.use(canonicalPayload);
  app.use("/api/code-activity", createCodeActivityRouter());
  app.use(errorHandler);

  return { app, emit, to };
}

describe("code activity routes", () => {
  it("starts code activity through registered activity adapter and broadcasts update", async () => {
    const { app, emit, to } = createApp();

    const response = await request(app).post("/api/code-activity/start").send({
      sessionId: "7F3A-1C2D",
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
    expect(response.body.data.activity.kind).toBe("code.typing");
    expect(response.body.data.activity.payload.unit).toBe("chars");
    expect(to).toHaveBeenCalledWith("session:7F3A-1C2D");
    expect(emit).toHaveBeenCalledWith(
      "update",
      expect.objectContaining({
        success: true,
        data: expect.objectContaining({ event: "code-activity:started" }),
      }),
    );
  });

  it("starts free code activity through the code.free adapter", async () => {
    const { app, emit, to } = createApp();

    const response = await request(app).post("/api/code-activity/start").send({
      sessionId: "7F3A-1C2D",
      slideId: "slide-free",
      slideTitle: "Julia",
      language: "julia",
      sourceCode: 'println("oi")',
      totalLines: 1,
      mode: "free",
      durationSeconds: 600,
    });

    expect(response.status).toBe(201);
    expect(response.body.success).toBe(true);
    expect(response.body.data.activity.kind).toBe("code.free");
    expect(response.body.data.activity.mode).toBe("free");
    expect(response.body.data.activity.sourceCode).toBe('println("oi")');
    expect(response.body.data.activity.payload.unit).toBe("lines");
    expect(to).toHaveBeenCalledWith("session:7F3A-1C2D");
    expect(emit).toHaveBeenCalledWith(
      "update",
      expect.objectContaining({
        success: true,
        data: expect.objectContaining({ event: "code-activity:started" }),
      }),
    );
  });

  it("rejects unregistered activity modes before service creation", async () => {
    const { app } = createApp();

    const response = await request(app).post("/api/code-activity/start").send({
      sessionId: "7F3A-1C2D",
      slideId: "slide-1",
      slideTitle: "Python",
      sourceCode: 'print("oi")',
      totalLines: 1,
      mode: "matrix",
      durationSeconds: 600,
    });

    expect(response.status).toBe(400);
    expect(response.body.success).toBe(false);
    expect(response.body.error.code).toBe("E_VALIDATION");
  });

  it("broadcasts session lifecycle changes to the old session room", async () => {
    const { app, emit, to } = createApp();

    const response = await request(app)
      .post("/api/code-activity/7F3A-1C2D/session")
      .send({ reason: "restarted" });

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data).toEqual(
      expect.objectContaining({
        sessionId: "7F3A-1C2D",
        reason: "restarted",
        notified: true,
      }),
    );
    expect(to).toHaveBeenCalledWith("session:7F3A-1C2D");
    expect(emit).toHaveBeenCalledWith(
      "update",
      expect.objectContaining({
        success: true,
        data: expect.objectContaining({
          event: "session:lifecycle",
          payload: expect.objectContaining({
            sessionId: "7F3A-1C2D",
            reason: "restarted",
          }),
        }),
      }),
    );
  });
});
