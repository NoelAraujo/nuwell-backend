import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { canonicalPayload } from "../middleware/canonicalPayload.js";
import { errorHandler } from "../middleware/errorHandler.js";
import { resolveActivityAuthMode } from "../middleware/activityAuth.js";
import { createCodeActivityRouter } from "../routes/codeActivity.js";
import { createLiveActivityRouter } from "../routes/liveActivity.js";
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
  app.use(
    "/api/live-activity",
    createLiveActivityRouter({ activityAuthMode: mode }),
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

function liveStartPayload(sessionId = "S1A") {
  return {
    kind: "open-response.text",
    sessionId,
    slideId: "slide-open",
    slideTitle: "Dificuldades",
    activityKey: "slide-open-primary",
    prompt: "Quais foram as dificuldades?",
    durationSeconds: 120,
  };
}

function liveProgressPayload(activityId, studentId = "vitima") {
  return {
    kind: "open-response.text",
    activityId,
    studentId,
    studentName: "Aluno",
    action: "join",
  };
}

function warnEvents(logger) {
  return logger.warn.mock.calls
    .map(([, entry]) => entry)
    .filter((entry) => entry?.event === "activity_auth_would_deny");
}

describe("ACTIVITY_AUTH", () => {
  it("resolve o padrão warn e faz fallback de valor inválido para warn", () => {
    expect(resolveActivityAuthMode("enforce")).toBe("enforce");
    expect(resolveActivityAuthMode("off")).toBe("off");
    expect(resolveActivityAuthMode("WARN")).toBe("warn");
    expect(resolveActivityAuthMode("inventado")).toBe("warn");
  });

  it("respeita ACTIVITY_AUTH do ambiente quando o router não recebe override", async () => {
    const previous = process.env.ACTIVITY_AUTH;
    process.env.ACTIVITY_AUTH = "enforce";
    try {
      const { app } = createApp();
      const response = await request(app)
        .post("/api/code-activity/start")
        .send(codeStartPayload("S1A"));

      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe("E_AUTH");
    } finally {
      if (previous === undefined) delete process.env.ACTIVITY_AUTH;
      else process.env.ACTIVITY_AUTH = previous;
    }
  });

  describe("warn (padrão): deixa passar e registra o que seria negado", () => {
    it("code start sem token continua 201 e loga sem token/dados", async () => {
      const { app, logger } = createApp({ mode: "warn" });

      const response = await request(app)
        .post("/api/code-activity/start")
        .send(codeStartPayload("S1A"));

      expect(response.status).toBe(201);
      const events = warnEvents(logger);
      expect(events).toHaveLength(1);
      expect(events[0]).toEqual(
        expect.objectContaining({
          event: "activity_auth_would_deny",
          mode: "warn",
          requiredRole: "teacher",
          reason: "missing_token",
          method: "POST",
          path: "/api/code-activity",
        }),
      );

      const logged = JSON.stringify(logger.warn.mock.calls);
      expect(logged).not.toContain("token-s1");
      expect(logged).not.toContain("S1A");
      expect(logged).not.toContain("vitima");
    });

    it("code start com token de aluno continua 201 e loga role_mismatch", async () => {
      const { app, logger } = createApp({ mode: "warn" });

      const response = await withToken(
        request(app).post("/api/code-activity/start"),
        "student-s1",
      ).send(codeStartPayload("S1A"));

      expect(response.status).toBe(201);
      expect(warnEvents(logger)).toEqual([
        expect.objectContaining({ reason: "role_mismatch" }),
      ]);
    });

    it("code end e progress sem token continuam abertos em warn", async () => {
      const { app } = createApp({ mode: "warn" });

      const started = await request(app)
        .post("/api/code-activity/start")
        .send(codeStartPayload("S1A"));
      const activityId = started.body.data.activity.id;

      const progress = await request(app)
        .post("/api/code-activity/S1A/progress")
        .send(codeProgressPayload(activityId));

      const ended = await request(app)
        .post("/api/code-activity/S1A/end")
        .send({ activityId });

      expect(progress.status).toBe(200);
      expect(ended.status).toBe(200);
    });

    it("warn não afrouxa a checagem do controller live já existente", async () => {
      const { app, logger } = createApp({ mode: "warn" });

      const response = await request(app)
        .post("/api/live-activity/S1A/end")
        .send({ kind: "open-response.text", activityId: "activity-x" });

      // O controller live já exige professor/sessão; warn só registra que o
      // novo guard negaria e deixa o controller decidir.
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe("E_AUTH");
      expect(warnEvents(logger)).toEqual([
        expect.objectContaining({ reason: "missing_token" }),
      ]);
    });

    it("off não bloqueia nem loga", async () => {
      const { app, logger } = createApp({ mode: "off" });

      const response = await request(app)
        .post("/api/code-activity/start")
        .send(codeStartPayload("S1A"));

      expect(response.status).toBe(201);
      expect(warnEvents(logger)).toHaveLength(0);
    });
  });

  describe("enforce: nega sem token, papel ou sessão errados", () => {
    it("nega code start/end/progress sem token com 401/E_AUTH", async () => {
      const { app } = createApp({ mode: "enforce" });

      const start = await request(app)
        .post("/api/code-activity/start")
        .send(codeStartPayload("S1A"));
      const end = await request(app)
        .post("/api/code-activity/S1A/end")
        .send({ activityId: "activity-x" });
      const progress = await request(app)
        .post("/api/code-activity/S1A/progress")
        .send(codeProgressPayload("activity-x"));

      for (const response of [start, end, progress]) {
        expect(response.status).toBe(401);
        expect(response.body.success).toBe(false);
        expect(response.body.error.code).toBe("E_AUTH");
        expect(response.body.requestId).toBe("activity-auth-test-id");
      }
    });

    it("nega live start/end/progress sem token com 401/E_AUTH", async () => {
      const { app } = createApp({ mode: "enforce" });

      const start = await request(app)
        .post("/api/live-activity/start")
        .send(liveStartPayload("S1A"));
      const end = await request(app)
        .post("/api/live-activity/S1A/end")
        .send({ kind: "open-response.text", activityId: "activity-x" });
      const progress = await request(app)
        .post("/api/live-activity/S1A/progress")
        .send(liveProgressPayload("activity-x"));

      for (const response of [start, end, progress]) {
        expect(response.status).toBe(401);
        expect(response.body.success).toBe(false);
        expect(response.body.error.code).toBe("E_AUTH");
      }
    });

    it("nega token de outro papel nas seis rotas cobertas", async () => {
      const { app } = createApp({ mode: "enforce" });

      const codeStart = await withToken(
        request(app).post("/api/code-activity/start"),
        "student-s1",
      ).send(codeStartPayload("S1A"));
      const codeEnd = await withToken(
        request(app).post("/api/code-activity/S1A/end"),
        "student-s1",
      ).send({ activityId: "activity-x" });
      const codeProgress = await withToken(
        request(app).post("/api/code-activity/S1A/progress"),
        "teacher-s1",
      ).send(codeProgressPayload("activity-x"));

      const liveStart = await withToken(
        request(app).post("/api/live-activity/start"),
        "student-s1",
      ).send(liveStartPayload("S1A"));
      const liveEnd = await withToken(
        request(app).post("/api/live-activity/S1A/end"),
        "student-s1",
      ).send({ kind: "open-response.text", activityId: "activity-x" });
      const liveProgress = await withToken(
        request(app).post("/api/live-activity/S1A/progress"),
        "teacher-s1",
      ).send(liveProgressPayload("activity-x"));

      for (const response of [
        codeStart,
        codeEnd,
        codeProgress,
        liveStart,
        liveEnd,
        liveProgress,
      ]) {
        expect(response.status).toBe(403);
        expect(response.body.error.code).toBe("E_AUTH");
        expect(response.body.error.message).toBe(
          "Token sem permissao para esta acao",
        );
      }
    });

    it("nega token de outra sessão nas seis rotas cobertas", async () => {
      const { app } = createApp({ mode: "enforce" });

      const codeStart = await withToken(
        request(app).post("/api/code-activity/start"),
        "teacher-s2",
      ).send(codeStartPayload("S1A"));
      const codeEnd = await withToken(
        request(app).post("/api/code-activity/S1A/end"),
        "teacher-s2",
      ).send({ activityId: "activity-x" });
      const codeProgress = await withToken(
        request(app).post("/api/code-activity/S1A/progress"),
        "student-s2",
      ).send(codeProgressPayload("activity-x"));

      const liveStart = await withToken(
        request(app).post("/api/live-activity/start"),
        "teacher-s2",
      ).send(liveStartPayload("S1A"));
      const liveEnd = await withToken(
        request(app).post("/api/live-activity/S1A/end"),
        "teacher-s2",
      ).send({ kind: "open-response.text", activityId: "activity-x" });
      const liveProgress = await withToken(
        request(app).post("/api/live-activity/S1A/progress"),
        "student-s2",
      ).send(liveProgressPayload("activity-x"));

      for (const response of [
        codeStart,
        codeEnd,
        codeProgress,
        liveStart,
        liveEnd,
        liveProgress,
      ]) {
        expect(response.status).toBe(403);
        expect(response.body.error.code).toBe("E_AUTH");
        expect(response.body.error.message).toBe(
          "Token nao pertence a esta sessao",
        );
      }
    });

    it("nega token revogado, inválido e expirado", async () => {
      const { app } = createApp({ mode: "enforce" });

      const revoked = await withToken(
        request(app).post("/api/code-activity/start"),
        "revoked-teacher",
      ).send(codeStartPayload("S1A"));
      const invalid = await withToken(
        request(app).post("/api/code-activity/start"),
        "bad-signature",
      ).send(codeStartPayload("S1A"));
      const expired = await withToken(
        request(app).post("/api/code-activity/start"),
        "expired-token",
      ).send(codeStartPayload("S1A"));

      expect(revoked.status).toBe(403);
      expect(revoked.body.error.message).toBe("Token revogado");
      expect(invalid.status).toBe(401);
      expect(invalid.body.error.message).toBe("Token invalido");
      expect(expired.status).toBe(401);
      expect(expired.body.error.message).toBe("Token expirado");
    });
  });

  describe("enforce: identidade estável do aluno (studentKey)", () => {
    it("usa o studentKey do token no lugar do jti e ignora o do corpo", async () => {
      const { app } = createApp({ mode: "enforce" });
      const started = await withToken(
        request(app).post("/api/code-activity/start"),
        "teacher-s1",
      ).send(codeStartPayload("S1A"));
      const activityId = started.body.data.activity.id;

      const payload = codeProgressPayload(activityId, "outro");
      const reported = await withToken(
        request(app).post("/api/code-activity/S1A/progress"),
        "student-s1-estavel",
      ).send(payload);
      expect(reported.status).toBe(200);

      const teacherView = await withToken(
        request(app).get(
          `/api/code-activity/S1A/progress?activityId=${activityId}`,
        ),
        "teacher-s1",
      );
      expect(teacherView.body.data.students).toEqual([
        expect.objectContaining({ studentId: "aluno-estavel-1" }),
      ]);
    });
  });

  describe("enforce: aceita o token correto e força studentId = jti", () => {
    it("code start/progress/end com professor e aluno da sessão", async () => {
      const { app } = createApp({ mode: "enforce" });

      const started = await withToken(
        request(app).post("/api/code-activity/start"),
        "teacher-s1",
      ).send(codeStartPayload("S1A"));
      expect(started.status).toBe(201);
      expect(started.body.data.activity.sessionId).toBe("S1A");
      const activityId = started.body.data.activity.id;

      const reported = await withToken(
        request(app).post("/api/code-activity/S1A/progress"),
        "student-s1",
      ).send(codeProgressPayload(activityId, "vitima"));

      expect(reported.status).toBe(200);

      const teacherView = await withToken(
        request(app).get(
          `/api/code-activity/S1A/progress?activityId=${activityId}`,
        ),
        "teacher-s1",
      );
      expect(teacherView.status).toBe(200);
      expect(teacherView.body.data.students).toEqual([
        expect.objectContaining({ studentId: "jti-student-s1" }),
      ]);

      const ended = await withToken(
        request(app).post("/api/code-activity/S1A/end"),
        "teacher-s1",
      ).send({ activityId });
      expect(ended.status).toBe(200);
      expect(ended.body.data.activity.status).toBe("ended");
    });

    it("live start/progress/end com professor e aluno da sessão", async () => {
      const { app } = createApp({ mode: "enforce" });

      const started = await withToken(
        request(app).post("/api/live-activity/start"),
        "teacher-s1",
      ).send(liveStartPayload("S1A"));
      expect(started.status).toBe(201);
      const activityId = started.body.data.activity.id;

      const reported = await withToken(
        request(app).post("/api/live-activity/S1A/progress"),
        "student-s1",
      ).send(liveProgressPayload(activityId, "vitima"));

      expect(reported.status).toBe(200);
      expect(reported.body.data.responses).toEqual([
        expect.objectContaining({ studentId: "jti-student-s1" }),
      ]);

      const teacherView = await withToken(
        request(app).get(
          `/api/live-activity/S1A/progress?kind=open-response.text&activityId=${activityId}`,
        ),
        "teacher-s1",
      );
      expect(teacherView.status).toBe(200);
      expect(teacherView.body.data.responses).toEqual([
        expect.objectContaining({ studentId: "jti-student-s1" }),
      ]);

      const ended = await withToken(
        request(app).post("/api/live-activity/S1A/end"),
        "teacher-s1",
      ).send({ kind: "open-response.text", activityId });
      expect(ended.status).toBe(200);
      expect(ended.body.data.activity.status).toBe("ended");
    });
  });
});
