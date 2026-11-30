import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { canonicalPayload } from "../middleware/canonicalPayload.js";
import { errorHandler } from "../middleware/errorHandler.js";
import { createCodeActivityRouter } from "../routes/codeActivity.js";
import { createEvalSaveUnlessStatus } from "./fixtures/studentProgressFloor.js";

const TEACHER_S1 = {
  role: "teacher",
  sessionId: "S1A",
  scope: "session",
  jti: "jti-teacher-s1",
};
const TEACHER_S2 = {
  role: "teacher",
  sessionId: "S2B",
  scope: "session",
  jti: "jti-teacher-s2",
};
const STUDENT_S1 = {
  role: "student",
  sessionId: "S1A",
  scope: "session",
  jti: "jti-student-s1",
};
const STUDENT_S2 = {
  role: "student",
  sessionId: "S2B",
  scope: "session",
  jti: "jti-student-s2",
};

const TOKENS = Object.freeze({
  "teacher-s1": TEACHER_S1,
  "teacher-s2": TEACHER_S2,
  "student-s1": STUDENT_S1,
  "student-s2": STUDENT_S2,
  "student-s1-estavel": {
    ...STUDENT_S1,
    jti: "jti-novo",
    studentKey: "aluno-estavel-1",
  },
  "revoked-teacher": {
    role: "teacher",
    sessionId: "S1A",
    jti: "jti-revoked",
  },
});

function createTokenService() {
  return {
    verifyTokenSignature: vi.fn((token) => {
      if (token === "bad-signature") {
        throw Object.assign(new Error("invalid signature"), {
          name: "JsonWebTokenError",
        });
      }
      if (token === "expired-token") {
        throw Object.assign(new Error("jwt expired"), {
          name: "TokenExpiredError",
        });
      }
      const user = TOKENS[token];
      if (!user) {
        throw Object.assign(new Error("invalid token"), {
          name: "JsonWebTokenError",
        });
      }
      return { ...user };
    }),
    isTokenRevoked: vi.fn(async (jti) => jti === "jti-revoked"),
  };
}

function createRedisMock() {
  const strings = new Map();
  const hashes = new Map();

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
    get: vi.fn(async (key) => strings.get(key) || null),
    del: vi.fn(async (key) => strings.delete(key)),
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

function createApp({ mode, tokenService } = {}) {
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
    req.id = "activity-auth-test-id";
    req.container = {
      getRedis: () => redis,
      getLogger: () => logger,
      getTokenService: () => tokenService || createTokenService(),
    };
    next();
  });
  app.set("io", { to });
  app.use(canonicalPayload);
  app.use(
    "/api/code-activity",
    createCodeActivityRouter({ activityAuthMode: mode }),
  );
  app.use(errorHandler);

  return { app, logger, redis };
}

function withToken(req, token) {
  return req.set("Authorization", `Bearer ${token}`);
}

function codeStartPayload(sessionId = "S1A") {
  return {
    sessionId,
    slideId: "slide-1",
    slideTitle: "Python",
    language: "python",
    sourceCode: 'print("oi")',
    totalLines: 1,
    mode: "typing",
    durationSeconds: 600,
  };
}

function codeProgressPayload(activityId, studentId = "vitima") {
  return {
    activityId,
    studentId,
    studentName: "Aluno",
    linesCompleted: 1,
    totalLines: 1,
    status: "typing",
  };
}

function warnEvents(logger) {
  return logger.warn.mock.calls
    .map(([, entry]) => entry)
    .filter((entry) => entry?.event === "activity_auth_would_deny");
}

async function startAndReport(app) {
  const started = await withToken(
    request(app).post("/api/code-activity/start"),
    "teacher-s1",
  ).send(codeStartPayload("S1A"));
  const activityId = started.body.data.activity.id;
  for (const token of ["student-s1", "student-s1-estavel"]) {
    await withToken(
      request(app).post("/api/code-activity/S1A/progress"),
      token,
    ).send(codeProgressPayload(activityId));
  }
  return activityId;
}

describe("code-activity: GET progress e POST session", () => {
  describe("enforce", () => {
    it("GET progress sem token, de outra sessão ou revogado é negado", async () => {
      const { app } = createApp({ mode: "enforce" });
      const url = "/api/code-activity/S1A/progress";

      expect((await request(app).get(url)).status).toBe(401);
      expect(
        (await withToken(request(app).get(url), "bad-signature")).status,
      ).toBe(401);
      expect(
        (await withToken(request(app).get(url), "student-s2")).status,
      ).toBe(403);
      expect(
        (await withToken(request(app).get(url), "teacher-s2")).status,
      ).toBe(403);
      expect(
        (await withToken(request(app).get(url), "revoked-teacher")).status,
      ).toBe(403);
    });

    it("professor vê todos; aluno vê só o próprio registro", async () => {
      const { app } = createApp({ mode: "enforce" });
      const activityId = await startAndReport(app);
      const url = `/api/code-activity/S1A/progress?activityId=${activityId}`;

      const teacher = await withToken(request(app).get(url), "teacher-s1");
      expect(teacher.status).toBe(200);
      expect(teacher.body.data.students.map((s) => s.studentId).sort()).toEqual(
        ["aluno-estavel-1", "jti-student-s1"],
      );

      const student = await withToken(request(app).get(url), "student-s1");
      expect(student.status).toBe(200);
      expect(student.body.data.students).toEqual([
        expect.objectContaining({ studentId: "jti-student-s1" }),
      ]);
      expect(student.body.data.summary.total).toBe(0);

      const stable = await withToken(
        request(app).get(url),
        "student-s1-estavel",
      );
      expect(stable.body.data.students).toEqual([
        expect.objectContaining({ studentId: "aluno-estavel-1" }),
      ]);
    });

    it("POST session exige professor da mesma sessão", async () => {
      const { app } = createApp({ mode: "enforce" });
      const url = "/api/code-activity/S1A/session";

      const anon = await request(app).post(url).send({ reason: "ended" });
      expect(anon.status).toBe(401);
      expect(anon.body.error.code).toBe("E_AUTH");
      expect(
        (
          await withToken(request(app).post(url), "student-s1").send({
            reason: "ended",
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await withToken(request(app).post(url), "teacher-s2").send({
            reason: "ended",
          })
        ).status,
      ).toBe(403);

      const ok = await withToken(request(app).post(url), "teacher-s1").send({
        reason: "restarted",
      });
      expect(ok.status).toBe(200);
      expect(ok.body.data).toEqual(
        expect.objectContaining({ sessionId: "S1A", reason: "restarted" }),
      );
    });
  });

  describe("warn e off", () => {
    it("warn deixa passar e loga o que seria negado", async () => {
      const { app, logger } = createApp({ mode: "warn" });

      const progress = await request(app).get(
        "/api/code-activity/S1A/progress",
      );
      expect(progress.status).not.toBe(401);
      const session = await request(app)
        .post("/api/code-activity/S1A/session")
        .send({ reason: "ended" });
      expect(session.status).toBe(200);

      const events = warnEvents(logger);
      expect(events.map((e) => e.requiredRole)).toEqual([
        "teacher|student",
        "teacher",
      ]);
      expect(events.every((e) => e.reason === "missing_token")).toBe(true);
    });

    it("off não checa nem loga", async () => {
      const { app, logger } = createApp({ mode: "off" });
      const session = await request(app)
        .post("/api/code-activity/S1A/session")
        .send({ reason: "ended" });
      expect(session.status).toBe(200);
      expect(warnEvents(logger)).toHaveLength(0);
    });
  });
});
