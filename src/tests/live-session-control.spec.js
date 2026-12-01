import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { canonicalPayload } from "../middleware/canonicalPayload.js";
import { errorHandler } from "../middleware/errorHandler.js";
import { createLiveActivityRouter } from "../routes/liveActivity.js";
import authRouter from "../routes/auth.js";

const TEACHER = { role: "teacher", sessionId: "SESSAO01", jti: "jti-prof" };
const STUDENT = { role: "student", sessionId: "SESSAO01", jti: "jti-aluno" };
const OTHER_TEACHER = {
  role: "teacher",
  sessionId: "OUTRA002",
  jti: "jti-prof2",
};
const TOKENS = {
  "teacher-token": TEACHER,
  "student-token": STUDENT,
  "other-teacher-token": OTHER_TEACHER,
};

function createTokenService() {
  const revoked = new Set();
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
    isTokenRevoked: vi.fn(async (jti) => revoked.has(jti)),
    revokeToken: vi.fn(async (jti) => {
      revoked.add(jti);
    }),
    createCapabilityToken: vi.fn(() => "novo-token"),
  };
}

function createRedisMock() {
  const strings = new Map();
  const sets = new Map();
  const setOf = (key) => sets.get(key) ?? sets.set(key, new Set()).get(key);
  const redis = {
    setEx: vi.fn(async (key, _ttl, value) => {
      strings.set(key, String(value));
      return "OK";
    }),
    set: vi.fn(async (key, value, options) => {
      if (options?.NX && strings.has(key)) return null;
      strings.set(key, String(value));
      return "OK";
    }),
    expire: vi.fn(async () => 1),
    get: vi.fn(async (key) => strings.get(key) ?? null),
    del: vi.fn(async (key) => {
      strings.delete(key);
      sets.delete(key);
      return 1;
    }),
    sAdd: vi.fn(async (key, value) =>
      setOf(key).has(value) ? 0 : (setOf(key).add(value), 1),
    ),
    sMembers: vi.fn(async (key) => [...setOf(key)]),
    zAdd: vi.fn(async () => 1),
  };
  return redis;
}

function createApp({ mode = "enforce" } = {}) {
  const redis = createRedisMock();
  const tokenService = createTokenService();
  const studentSocket = { data: { user: STUDENT }, disconnect: vi.fn() };
  const teacherSocket = { data: { user: TEACHER }, disconnect: vi.fn() };
  const io = {
    in: vi.fn(() => ({
      fetchSockets: vi.fn(async () => [studentSocket, teacherSocket]),
    })),
  };
  const logger = {
    warn: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
  };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.id = "live-session-control-test-id";
    req.container = {
      getRedis: () => redis,
      getLogger: () => logger,
      getTokenService: () => tokenService,
      getStatsService: () => null,
    };
    next();
  });
  app.set("io", io);
  app.use(canonicalPayload);
  app.use("/api/auth", authRouter);
  app.use(
    "/api/live-activity",
    createLiveActivityRouter({ activityAuthMode: mode }),
  );
  app.use(errorHandler);
  return { app, redis, tokenService, io, studentSocket, teacherSocket };
}

const auth = (req, token) => req.set("Authorization", `Bearer ${token}`);
const progress = (id) => ({
  kind: "open-response.text",
  activityId: id,
  studentId: "aluno",
  studentName: "Aluno",
  action: "join",
});

describe("controle da sessão ao vivo pelo professor", () => {
  it("pausar recusa envio do aluno com 409 E_SESSION_PAUSED e retomar libera", async () => {
    const { app } = createApp();
    const pausada = await auth(
      request(app).post("/api/live-activity/SESSAO01/session/pause"),
      "teacher-token",
    );
    expect(pausada.status).toBe(200);
    expect(pausada.body.data.paused).toBe(true);

    const bloqueado = await auth(
      request(app)
        .post("/api/live-activity/SESSAO01/progress")
        .send(progress("a1")),
      "student-token",
    );
    expect(bloqueado.status).toBe(409);
    expect(bloqueado.body.error.code).toBe("E_SESSION_PAUSED");

    const retomada = await auth(
      request(app).post("/api/live-activity/SESSAO01/session/resume"),
      "teacher-token",
    );
    expect(retomada.status).toBe(200);
    expect(retomada.body.data.paused).toBe(false);

    const liberado = await auth(
      request(app)
        .post("/api/live-activity/SESSAO01/progress")
        .send(progress("a1")),
      "student-token",
    );
    expect(liberado.status).not.toBe(409);
  });

  it("desconectar alunos invalida tokens de aluno e fecha só sockets de aluno", async () => {
    const { app, redis, tokenService, studentSocket, teacherSocket } =
      createApp();
    await redis.sAdd("session:SESSAO01:student-tokens", "jti-aluno");
    const resposta = await auth(
      request(app).post(
        "/api/live-activity/SESSAO01/session/disconnect-students",
      ),
      "teacher-token",
    );
    expect(resposta.status).toBe(200);
    expect(resposta.body.data.disconnectedStudents).toBe(1);
    expect(tokenService.revokeToken).toHaveBeenCalledWith(
      "jti-aluno",
      "system",
      expect.any(String),
    );
    expect(studentSocket.disconnect).toHaveBeenCalledWith(true);
    expect(teacherSocket.disconnect).not.toHaveBeenCalled();
  });

  it("reiniciar com código novo encerra o código antigo (410 E_SESSION_ENDED)", async () => {
    const { app, redis, tokenService } = createApp();
    await redis.sAdd("session:SESSAO01:tokens", "jti-prof");
    const resposta = await auth(
      request(app)
        .post("/api/live-activity/SESSAO01/session/restart")
        .send({ newSessionId: "PQRX2345" }),
      "teacher-token",
    );
    expect(resposta.status).toBe(200);
    expect(resposta.body.data.newSessionId).toBe("PQRX2345");
    expect(tokenService.revokeToken).toHaveBeenCalledWith(
      "jti-prof",
      "system",
      expect.any(String),
    );

    const entrada = await request(app).post("/api/auth").send({
      sessionId: "SESSAO01",
      role: "student",
      scope: "session",
      studentKey: "aluno-estavel-1",
    });
    expect(entrada.status).toBe(410);
    expect(entrada.body.error.code).toBe("E_SESSION_ENDED");
  });

  it("aluno não consegue chamar pausar, desconectar nem reiniciar", async () => {
    const { app } = createApp();
    for (const [path, body] of [
      ["pause", {}],
      ["disconnect-students", {}],
      ["restart", { newSessionId: "PQRX2345" }],
    ]) {
      const resposta = await auth(
        request(app)
          .post(`/api/live-activity/SESSAO01/session/${path}`)
          .send(body),
        "student-token",
      );
      expect(resposta.status).toBe(403);
      expect(resposta.body.error.code).toBe("E_AUTH");
    }
  });

  it("professor de outra sessão não controla a sessão alheia", async () => {
    const { app } = createApp();
    const resposta = await auth(
      request(app).post("/api/live-activity/SESSAO01/session/pause"),
      "other-teacher-token",
    );
    expect(resposta.status).toBe(403);
    expect(resposta.body.error.code).toBe("E_AUTH");
  });

  it("cada ação funciona sob ACTIVITY_AUTH=enforce com o professor autorizado", async () => {
    const { app } = createApp({ mode: "enforce" });
    for (const [path, body] of [
      ["pause", {}],
      ["resume", {}],
      ["disconnect-students", {}],
      ["restart", { newSessionId: "PQRX2345" }],
    ]) {
      const resposta = await auth(
        request(app)
          .post(`/api/live-activity/SESSAO01/session/${path}`)
          .send(body),
        "teacher-token",
      );
      expect(resposta.status).toBe(200);
    }
  });
});
