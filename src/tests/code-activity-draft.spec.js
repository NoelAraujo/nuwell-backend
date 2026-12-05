import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { canonicalPayload } from "../middleware/canonicalPayload.js";
import { errorHandler } from "../middleware/errorHandler.js";
import { createCodeActivityRouter } from "../routes/codeActivity.js";
import { registerCodeDraftEvents } from "../services/websocket/codeDraftEvents.js";

const SESSION = "S1";

const TOKENS = Object.freeze({
  "teacher-s1": {
    role: "teacher",
    sessionId: SESSION,
    jti: "jti-teacher-s1",
  },
  "teacher-s2": {
    role: "teacher",
    sessionId: "S2",
    jti: "jti-teacher-s2",
  },
  "student-a": {
    role: "student",
    sessionId: SESSION,
    jti: "jti-student-a",
  },
  "student-b": {
    role: "student",
    sessionId: SESSION,
    jti: "jti-student-b",
  },
  "student-s2": {
    role: "student",
    sessionId: "S2",
    jti: "jti-student-s2",
  },
});

function createTokenService({ revoked = new Set() } = {}) {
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
  };
}

function createRedisMock() {
  const strings = new Map();

  return {
    strings,
    setEx: vi.fn(async (key, _ttl, value) => {
      strings.set(key, String(value));
      return "OK";
    }),
    get: vi.fn(async (key) => strings.get(key) ?? null),
    del: vi.fn(async (key) => strings.delete(key)),
    eval: vi.fn(async (script, { keys, arguments: args }) => {
      const key = keys[0];
      const current = strings.get(key) ?? null;

      if (script.includes("if current then return current end")) {
        if (current !== null) return current;
        strings.set(key, args[0]);
        return args[0];
      }

      if (script.includes("if current ~= ARGV[1] then return 0 end")) {
        if (current === null) return -1;
        if (current !== args[0]) return 0;
        strings.set(key, args[1]);
        return 1;
      }

      throw new Error("script Lua inesperado no teste");
    }),
  };
}

function activityKey(sessionId, activityId) {
  return `code-activity:session:${sessionId}:activity:${activityId}`;
}

function seedActivity(
  redis,
  {
    sessionId = SESSION,
    activityId = "A1",
    status = "active",
    kind = "code.typing",
    mode = kind === "code.free" ? "free" : undefined,
    sourceCode = "print('oi')",
  } = {},
) {
  redis.strings.set(
    activityKey(sessionId, activityId),
    JSON.stringify({
      id: activityId,
      sessionId,
      status,
      activityType: "code",
      kind,
      ...(mode ? { mode } : {}),
      sourceCode,
      payload: { sourceCode },
    }),
  );
}

function createApp({ activityAuthMode = "off", tokenService } = {}) {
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
    req.id = "code-draft-test-id";
    req.container = {
      getRedis: () => redis,
      getLogger: () => logger,
      getTokenService: () => tokenService || createTokenService(),
    };
    next();
  });
  app.set("io", { to });
  app.use(canonicalPayload);
  app.use("/api/code-activity", createCodeActivityRouter({ activityAuthMode }));
  app.use(errorHandler);

  return { app, redis, logger, emit, to };
}

const withToken = (req, token) => req.set("Authorization", `Bearer ${token}`);

const draftUrl = (activityId, studentId) =>
  `/api/code-activity/${SESSION}/draft?activityId=${activityId}${
    studentId ? `&studentId=${encodeURIComponent(studentId)}` : ""
  }`;

function editBody(activityId, revisao, codigo, extra = {}) {
  return {
    activityId,
    comando: { tipo: "editar", revisao, codigo },
    ...extra,
  };
}

describe("code-activity draft: autorização HTTP", () => {
  it("exige token real mesmo com ACTIVITY_AUTH em warn/off", async () => {
    for (const activityAuthMode of ["warn", "off"]) {
      const { app, redis } = createApp({ activityAuthMode });
      seedActivity(redis);

      const get = await request(app).get(draftUrl("A1"));
      expect(get.status).toBe(401);
      expect(get.body.error.code).toBe("E_AUTH");

      const patch = await request(app)
        .patch(`/api/code-activity/${SESSION}/draft`)
        .send(editBody("A1", 0, "x"));
      expect(patch.status).toBe(401);
      expect(patch.body.error.code).toBe("E_AUTH");
    }
  });

  it("aluno lê só a própria cópia; professor seleciona aluno da mesma sessão", async () => {
    const { app, redis } = createApp();
    seedActivity(redis);

    const own = await withToken(request(app).get(draftUrl("A1")), "student-a");
    expect(own.status).toBe(200);
    expect(own.body.data.documento).toMatchObject({
      codigo: "",
      revisao: 0,
      editor: "student",
      entregue: false,
    });

    const other = await withToken(
      request(app).get(draftUrl("A1", "jti-student-b")),
      "student-a",
    );
    expect(other.status).toBe(403);
    expect(other.body.error.code).toBe("E_AUTH");

    const missingStudent = await withToken(
      request(app).get(draftUrl("A1")),
      "teacher-s1",
    );
    expect(missingStudent.status).toBe(400);
    expect(missingStudent.body.error.code).toBe("E_VALIDATION");

    const teacher = await withToken(
      request(app).get(draftUrl("A1", "jti-student-a")),
      "teacher-s1",
    );
    expect(teacher.status).toBe(200);
    expect(teacher.body.data.documento.codigo).toBe("");

    const crossSession = await withToken(
      request(app).get(draftUrl("A1", "jti-student-a")),
      "teacher-s2",
    );
    expect(crossSession.status).toBe(403);
    expect(crossSession.body.error.code).toBe("E_AUTH");
  });

  it("inicia a edição livre com o sourceCode da atividade e mantém os modos guiados vazios", async () => {
    const { app, redis } = createApp();
    const sourceCode = 'print("Olá, Universo")\na_ua = 5.203';
    seedActivity(redis, {
      activityId: "FREE1",
      kind: "code.free",
      mode: "free",
      sourceCode,
    });
    seedActivity(redis, { activityId: "TYPING1" });

    const free = await withToken(
      request(app).get(draftUrl("FREE1")),
      "student-a",
    );
    expect(free.status).toBe(200);
    expect(free.body.data.documento).toMatchObject({
      codigo: sourceCode,
      revisao: 0,
      editor: "student",
      entregue: false,
    });

    const typing = await withToken(
      request(app).get(draftUrl("TYPING1")),
      "student-a",
    );
    expect(typing.body.data.documento.codigo).toBe("");
  });
});

describe("code-activity draft: comandos, CAS e eventos", () => {
  it("edita com papel do token, ignora ids/papel do corpo e recusa revisão velha", async () => {
    const { app, redis } = createApp();
    seedActivity(redis);

    const edited = await withToken(
      request(app)
        .patch(`/api/code-activity/${SESSION}/draft`)
        .send(
          editBody("A1", 0, "return 1", {
            studentId: "jti-student-a",
            comando: {
              tipo: "editar",
              revisao: 0,
              codigo: "return 1",
              papel: "teacher",
            },
          }),
        ),
      "student-a",
    );
    expect(edited.status).toBe(200);
    expect(edited.body.data.documento).toMatchObject({
      codigo: "return 1",
      revisao: 1,
      editor: "student",
    });

    const stale = await withToken(
      request(app)
        .patch(`/api/code-activity/${SESSION}/draft`)
        .send(editBody("A1", 0, "return 2")),
      "student-a",
    );
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe("E_DRAFT_REVISION");

    const oversized = await withToken(
      request(app)
        .patch(`/api/code-activity/${SESSION}/draft`)
        .send(editBody("A1", 1, "a".repeat(16_385))),
      "student-a",
    );
    expect(oversized.status).toBe(400);
    expect(oversized.body.error.code).toBe("E_VALIDATION");

    const crossStudent = await withToken(
      request(app)
        .patch(`/api/code-activity/${SESSION}/draft`)
        .send(editBody("A1", 1, "hack", { studentId: "jti-student-b" })),
      "student-a",
    );
    expect(crossStudent.status).toBe(403);
    expect(crossStudent.body.error.code).toBe("E_AUTH");
  });

  it("assumir/devolver/entregar respeitam lock e entrega", async () => {
    const { app, redis } = createApp();
    seedActivity(redis, { activityId: "A2" });

    const assumed = await withToken(
      request(app)
        .patch(`/api/code-activity/${SESSION}/draft`)
        .send({
          activityId: "A2",
          studentId: "jti-student-a",
          comando: { tipo: "assumir", revisao: 0 },
        }),
      "teacher-s1",
    );
    expect(assumed.status).toBe(200);
    expect(assumed.body.data.documento).toMatchObject({
      editor: "teacher",
      revisao: 1,
    });

    const studentLocked = await withToken(
      request(app)
        .patch(`/api/code-activity/${SESSION}/draft`)
        .send(editBody("A2", 1, "student")),
      "student-a",
    );
    expect(studentLocked.status).toBe(409);
    expect(studentLocked.body.error.code).toBe("E_DRAFT_LOCKED");

    const teacherEdit = await withToken(
      request(app)
        .patch(`/api/code-activity/${SESSION}/draft`)
        .send(editBody("A2", 1, "teacher", { studentId: "jti-student-a" })),
      "teacher-s1",
    );
    expect(teacherEdit.status).toBe(200);
    expect(teacherEdit.body.data.documento).toMatchObject({
      codigo: "teacher",
      editor: "teacher",
      revisao: 2,
    });

    const returned = await withToken(
      request(app)
        .patch(`/api/code-activity/${SESSION}/draft`)
        .send({
          activityId: "A2",
          studentId: "jti-student-a",
          comando: { tipo: "devolver", revisao: 2 },
        }),
      "teacher-s1",
    );
    expect(returned.body.data.documento.editor).toBe("student");

    const submitted = await withToken(
      request(app)
        .patch(`/api/code-activity/${SESSION}/draft`)
        .send({
          activityId: "A2",
          comando: { tipo: "entregar", revisao: 3 },
        }),
      "student-a",
    );
    expect(submitted.status).toBe(200);
    expect(submitted.body.data.documento).toMatchObject({
      editor: "student",
      entregue: true,
      revisao: 4,
    });

    const afterSubmit = await withToken(
      request(app)
        .patch(`/api/code-activity/${SESSION}/draft`)
        .send(editBody("A2", 4, "late")),
      "student-a",
    );
    expect(afterSubmit.status).toBe(409);
    expect(afterSubmit.body.error.code).toBe("E_DRAFT_SUBMITTED");
  });

  it("pausa bloqueia aluno, mas professor continua podendo alterar", async () => {
    const { app, redis } = createApp();
    seedActivity(redis, { activityId: "A3" });
    await redis.setEx(`session:${SESSION}:paused`, 100, "1");

    const blocked = await withToken(
      request(app)
        .patch(`/api/code-activity/${SESSION}/draft`)
        .send(editBody("A3", 0, "x")),
      "student-a",
    );
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe("E_SESSION_PAUSED");

    const teacher = await withToken(
      request(app)
        .patch(`/api/code-activity/${SESSION}/draft`)
        .send({
          activityId: "A3",
          studentId: "jti-student-a",
          comando: { tipo: "assumir", revisao: 0 },
        }),
      "teacher-s1",
    );
    expect(teacher.status).toBe(200);
    expect(teacher.body.data.documento.editor).toBe("teacher");
  });

  it("emite code:draft:changed para a sala privada só após CAS confirmado", async () => {
    const { app, redis, to, emit } = createApp();
    seedActivity(redis, { activityId: "A4" });

    const edited = await withToken(
      request(app)
        .patch(`/api/code-activity/${SESSION}/draft`)
        .send(editBody("A4", 0, "ok")),
      "student-a",
    );
    expect(edited.status).toBe(200);
    expect(to).toHaveBeenCalledWith("code-draft:S1:A4:jti-student-a");
    expect(emit).toHaveBeenCalledWith("code:draft:changed", {
      activityId: "A4",
      studentId: "jti-student-a",
      documento: edited.body.data.documento,
    });

    to.mockClear();
    emit.mockClear();
    const stale = await withToken(
      request(app)
        .patch(`/api/code-activity/${SESSION}/draft`)
        .send(editBody("A4", 0, "stale")),
      "student-a",
    );
    expect(stale.status).toBe(409);
    expect(to).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("não aceita PATCH em atividade encerrada", async () => {
    const { app, redis } = createApp();
    seedActivity(redis, { activityId: "A5", status: "ended" });

    const response = await withToken(
      request(app)
        .patch(`/api/code-activity/${SESSION}/draft`)
        .send(editBody("A5", 0, "x")),
      "student-a",
    );
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("E_ACTIVITY_ENDED");
  });
});

function createSocket(token, user) {
  const handlers = new Map();
  return {
    id: `socket-${token}`,
    data: { user },
    handshake: { auth: { token } },
    handlers,
    join: vi.fn(),
    leave: vi.fn(),
    on: vi.fn((event, handler) => handlers.set(event, handler)),
  };
}

describe("code:draft:subscribe", () => {
  function subscribe(socket, payload, { tokenService, redis }) {
    const logger = {
      warn: vi.fn(),
      error: vi.fn(),
      info: vi.fn(),
      debug: vi.fn(),
    };
    registerCodeDraftEvents({
      socket,
      redisClient: redis,
      tokenService: tokenService || createTokenService(),
      logger,
    });
    return socket.handlers.get("code:draft:subscribe")(payload);
  }

  it("aluno assina a própria sala; studentId de outro aluno é ignorado como autorização", async () => {
    const redis = createRedisMock();
    seedActivity(redis, { activityId: "A6" });

    const socket = createSocket("student-a", TOKENS["student-a"]);
    await subscribe(socket, { activityId: "A6" }, { redis });
    expect(socket.join).toHaveBeenCalledWith("code-draft:S1:A6:jti-student-a");

    const cross = createSocket("student-a", TOKENS["student-a"]);
    await subscribe(
      cross,
      { activityId: "A6", studentId: "jti-student-b" },
      { redis },
    );
    expect(cross.join).not.toHaveBeenCalled();
  });

  it("professor precisa selecionar aluno; a sessão vem do token", async () => {
    const redis = createRedisMock();
    seedActivity(redis, { activityId: "A7" });

    const noStudent = createSocket("teacher-s1", TOKENS["teacher-s1"]);
    await subscribe(noStudent, { activityId: "A7" }, { redis });
    expect(noStudent.join).not.toHaveBeenCalled();

    const teacher = createSocket("teacher-s1", TOKENS["teacher-s1"]);
    await subscribe(
      teacher,
      { activityId: "A7", studentId: "jti-student-a" },
      { redis },
    );
    expect(teacher.join).toHaveBeenCalledWith("code-draft:S1:A7:jti-student-a");
  });

  it("revalida o token no subscribe e recusa revogado", async () => {
    const redis = createRedisMock();
    seedActivity(redis, { activityId: "A8" });

    const socket = createSocket("student-a", TOKENS["student-a"]);
    await subscribe(
      socket,
      { activityId: "A8" },
      {
        redis,
        tokenService: createTokenService({
          revoked: new Set(["jti-student-a"]),
        }),
      },
    );
    expect(socket.join).not.toHaveBeenCalled();
  });
});
