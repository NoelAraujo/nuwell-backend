import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { canonicalPayload } from "../middleware/canonicalPayload.js";
import { errorHandler } from "../middleware/errorHandler.js";
import { createLiveActivityRouter } from "../routes/liveActivity.js";
import { createEvalSaveUnlessStatus } from "./fixtures/studentProgressFloor.js";

const SESSION = "S1A";

const TOKENS = Object.freeze({
  "teacher-s1": {
    role: "teacher",
    sessionId: SESSION,
    scope: "session",
    jti: "jti-teacher-s1",
  },
  "student-a": {
    role: "student",
    sessionId: SESSION,
    scope: "session",
    jti: "jti-student-a",
  },
  "student-a-again": {
    role: "student",
    sessionId: SESSION,
    scope: "session",
    jti: "jti-student-a-again",
  },
  "student-b": {
    role: "student",
    sessionId: SESSION,
    scope: "session",
    jti: "jti-student-b",
  },
});

function createTokenService() {
  return {
    verifyTokenSignature: vi.fn((token) => {
      const user = TOKENS[token];
      if (!user) {
        throw Object.assign(new Error("invalid token"), {
          name: "JsonWebTokenError",
        });
      }
      return { ...user };
    }),
    isTokenRevoked: vi.fn(async () => false),
  };
}

function createRedisMock() {
  const strings = new Map();
  const hashes = new Map();
  const sets = new Map();
  const setOf = (key) => sets.get(key) ?? sets.set(key, new Set()).get(key);

  return {
    setEx: vi.fn(async (key, _ttl, value) => {
      strings.set(key, value);
      return "OK";
    }),
    set: vi.fn(async (key, value) => {
      strings.set(key, String(value));
      return "OK";
    }),
    expire: vi.fn(async () => 1),
    sAdd: vi.fn(async (key, value) =>
      setOf(key).has(value) ? 0 : (setOf(key).add(value), 1),
    ),
    sRem: vi.fn(async (key, value) => (setOf(key).delete(value) ? 1 : 0)),
    sMembers: vi.fn(async (key) => [...setOf(key)]),
    get: vi.fn(async (key) => strings.get(key) || null),
    del: vi.fn(async (key) => strings.delete(key)),
    incr: vi.fn(async (key) => {
      const next = parseInt(strings.get(key) || "0", 10) + 1;
      strings.set(key, String(next));
      return next;
    }),
    hSet: vi.fn(async (key, field, value) => {
      if (!hashes.has(key)) hashes.set(key, new Map());
      hashes.get(key).set(field, value);
      return 1;
    }),
    hGet: vi.fn(async (key, field) => hashes.get(key)?.get(field) || null),
    hDel: vi.fn(async (key, field) => hashes.get(key)?.delete(field) || 0),
    hVals: vi.fn(async (key) =>
      Array.from((hashes.get(key) || new Map()).values()),
    ),
    hGetAll: vi.fn(async (key) =>
      Object.fromEntries(hashes.get(key) || new Map()),
    ),
    eval: vi.fn(createEvalSaveUnlessStatus(hashes)),
  };
}

function createApp(mode) {
  const redis = createRedisMock();
  const app = express();

  app.use(express.json());
  app.use((req, _res, next) => {
    req.id = "live-student-progress-test-id";
    req.container = {
      getRedis: () => redis,
      getLogger: () => ({
        warn: vi.fn(),
        error: vi.fn(),
        info: vi.fn(),
        debug: vi.fn(),
      }),
      getTokenService: () => createTokenService(),
    };
    next();
  });
  app.set("io", { to: vi.fn(() => ({ emit: vi.fn() })) });
  app.use(canonicalPayload);
  app.use(
    "/api/live-activity",
    createLiveActivityRouter({ activityAuthMode: mode }),
  );
  app.use(errorHandler);

  return { app, redis };
}

function withToken(req, token) {
  return req.set("Authorization", `Bearer ${token}`);
}

async function startOpenResponse(app) {
  const response = await withToken(
    request(app).post("/api/live-activity/start"),
    "teacher-s1",
  ).send({
    kind: "open-response.text",
    sessionId: SESSION,
    slideId: "slide-open",
    slideTitle: "Derivada",
    activityKey: "slide-open-primary",
    prompt: "Explique taxa de variacao.",
    durationSeconds: 120,
  });

  expect(response.status).toBe(201);
  return response.body.data.activity.id;
}

function studentIds(progress) {
  return [...(progress.students || []), ...(progress.responses || [])].map(
    (item) => item.studentId,
  );
}

async function answer(app, token, activityId, studentId) {
  return withToken(
    request(app).post(`/api/live-activity/${SESSION}/progress`),
    token,
  ).send({
    kind: "open-response.text",
    activityId,
    studentId,
    studentName: `Aluno ${studentId}`,
    action: "submit",
    text: `Resposta de ${studentId}`,
  });
}

function getProgress(app, token) {
  return withToken(
    request(app).get(
      `/api/live-activity/${SESSION}/progress?kind=open-response.text`,
    ),
    token,
  );
}

describe("GET do aluno devolve o próprio progresso sem expor colegas", () => {
  it("warn: aluno recupera o próprio registro pelo studentId estável", async () => {
    const { app } = createApp("warn");
    const activityId = await startOpenResponse(app);

    const reported = await answer(app, "student-a", activityId, "stable-a");
    expect(reported.status).toBe(200);

    const own = await getProgress(app, "student-a");
    expect(own.status).toBe(200);
    expect(own.body.data.responses).toEqual([
      expect.objectContaining({ studentId: "stable-a" }),
    ]);
  });

  it("warn: aluno que recarrega (token novo) recupera a resposta pelo rename", async () => {
    const { app } = createApp("warn");
    const activityId = await startOpenResponse(app);

    await answer(app, "student-a", activityId, "stable-a");

    // A recarga perde o token, mas o frontend refaz o rename com o mesmo
    // studentId estável antes de buscar o progresso.
    const renamed = await withToken(
      request(app).post(`/api/live-activity/${SESSION}/student/rename`),
      "student-a-again",
    ).send({ name: "Ana", studentId: "stable-a" });
    expect(renamed.status).toBe(200);

    const own = await getProgress(app, "student-a-again");
    expect(own.status).toBe(200);
    expect(own.body.data.responses).toEqual([
      expect.objectContaining({ studentId: "stable-a" }),
    ]);
  });

  it("warn: outro aluno não vê o registro alheio", async () => {
    const { app } = createApp("warn");
    const activityId = await startOpenResponse(app);

    await answer(app, "student-a", activityId, "stable-a");

    const beforeAnswering = await getProgress(app, "student-b");
    expect(beforeAnswering.status).toBe(200);
    expect(studentIds(beforeAnswering.body.data)).not.toContain("stable-a");

    await answer(app, "student-b", activityId, "stable-b");
    const own = await getProgress(app, "student-b");
    expect(own.status).toBe(200);
    expect(own.body.data.responses).toEqual([
      expect.objectContaining({ studentId: "stable-b" }),
    ]);
    expect(studentIds(own.body.data)).not.toContain("stable-a");
  });

  it("enforce: aluno recupera o próprio registro gravado com o jti", async () => {
    const { app } = createApp("enforce");
    const activityId = await startOpenResponse(app);

    const reported = await answer(app, "student-a", activityId, "stable-a");
    expect(reported.status).toBe(200);

    const own = await getProgress(app, "student-a");
    expect(own.status).toBe(200);
    expect(own.body.data.responses).toEqual([
      expect.objectContaining({ studentId: "jti-student-a" }),
    ]);

    const other = await getProgress(app, "student-b");
    expect(other.status).toBe(200);
    expect(studentIds(other.body.data)).not.toContain("jti-student-a");
  });
});
