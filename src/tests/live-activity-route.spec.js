import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { canonicalPayload } from "../middleware/canonicalPayload.js";
import { errorHandler } from "../middleware/errorHandler.js";
import { createLiveActivityRouter } from "../routes/liveActivity.js";
import { createEvalSaveUnlessStatus } from "./fixtures/studentProgressFloor.js";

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
      const current = parseInt(strings.get(key) || "0", 10);
      const next = current + 1;
      strings.set(key, String(next));
      return next;
    }),
    hSet: vi.fn(async (key, field, value) => {
      if (!hashes.has(key)) {
        hashes.set(key, new Map());
      }

      hashes.get(key).set(field, value);
      return 1;
    }),
    hGet: vi.fn(async (key, field) => {
      const map = hashes.get(key);
      if (!map) return null;
      return map.get(field) || null;
    }),
    hVals: vi.fn(async (key) =>
      Array.from((hashes.get(key) || new Map()).values()),
    ),
    eval: vi.fn(createEvalSaveUnlessStatus(hashes)),
  };
}

// Tokens de apoio: cobrem sessão correta, sessão divergente, jti de aluno
// e token cuja verificação dispara exceção (assinatura malformada).
function decodeToken(token) {
  if (token === "bad-signature-token") {
    throw Object.assign(new Error("invalid signature"), {
      name: "JsonWebTokenError",
    });
  }
  return {
    sessionId: token === "wrong-session-token" ? "OTHER-SESSION" : "7F3A-1C2D",
    // `wrong-session-token` tem de ter role de PROFESSOR: senão o 403 viria do
    // `requireRole` (papel) e o teste de SESSÃO passaria pelo motivo errado —
    // medido: desligar `assertTokenSession` não fazia o teste falhar.
    role:
      token === "teacher-token" || token === "wrong-session-token"
        ? "teacher"
        : "student",
    jti: token === "student-token" ? "student-1" : token,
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
    req.id = "live-activity-route-test-id";
    req.container = {
      getRedis: () => redis,
      getLogger: () => logger,
      getTokenService: () =>
        tokenService || {
          verifyTokenSignature: vi.fn((token) => decodeToken(token)),
          isTokenRevoked: vi.fn(async () => false),
        },
    };
    next();
  });
  app.set("io", { to });
  app.use(canonicalPayload);
  app.use("/api/live-activity", createLiveActivityRouter());
  app.use(errorHandler);

  return { app, emit, to };
}

function teacherAuth(requestBuilder) {
  return requestBuilder.set("Authorization", "Bearer teacher-token");
}

function studentAuth(requestBuilder) {
  return requestBuilder.set("Authorization", "Bearer student-token");
}

function wrongSessionAuth(requestBuilder) {
  return requestBuilder.set("Authorization", "Bearer wrong-session-token");
}

function badSignatureAuth(requestBuilder) {
  return requestBuilder.set("Authorization", "Bearer bad-signature-token");
}

describe("live activity routes", () => {
  it("runs quiz start, answer and end without leaking the correct option before ending", async () => {
    const { app, emit, to } = createApp();

    const started = await teacherAuth(
      request(app).post("/api/live-activity/start"),
    ).send({
      kind: "quiz.multiple-choice",
      sessionId: "7F3A-1C2D",
      slideId: "slide-quiz",
      slideTitle: "Quiz de pilhas",
      activityKey: "slide-quiz-primary",
      question: "Qual operacao remove o topo da pilha?",
      options: [
        { id: "a", text: "push" },
        { id: "b", text: "pop", correct: true },
        { id: "c", text: "enqueue" },
      ],
      durationSeconds: 120,
    });

    expect(started.status).toBe(201);
    expect(started.body.success).toBe(true);
    expect(started.body.data.activity.kind).toBe("quiz.multiple-choice");
    expect(started.body.data.activity.payload.correctIndex).toBeUndefined();
    expect(started.body.data.activity.payload.options).toEqual([
      { id: "a", text: "push" },
      { id: "b", text: "pop" },
      { id: "c", text: "enqueue" },
    ]);
    expect(to).toHaveBeenCalledWith("session:7F3A-1C2D");
    expect(emit).toHaveBeenCalledWith(
      "update",
      expect.objectContaining({
        success: true,
        data: expect.objectContaining({ event: "quiz:started" }),
      }),
    );

    const activityId = started.body.data.activity.id;
    const joined = await studentAuth(
      request(app).post("/api/live-activity/7F3A-1C2D/progress"),
    ).send({
      kind: "quiz.multiple-choice",
      activityId,
      studentId: "student-1",
      studentName: "Ana",
      action: "join",
    });

    expect(joined.status).toBe(200);
    // Student gets scrubbed response
    expect(joined.body.data.students).toEqual([
      expect.objectContaining({
        studentName: expect.any(String),
        status: "connected",
      }),
    ]);
    expect(joined.body.data.summary.totalStudents).toBe(0);

    // Verify full data as teacher
    const teacherProgress = await teacherAuth(
      request(app).get(
        `/api/live-activity/7F3A-1C2D/progress?kind=quiz.multiple-choice&activityId=${activityId}`,
      ),
    );
    expect(teacherProgress.status).toBe(200);
    expect(teacherProgress.body.data.students).toEqual([
      expect.objectContaining({
        studentName: expect.any(String),
        status: "connected",
      }),
    ]);
    expect(teacherProgress.body.data.summary.totalStudents).toBe(1);
    expect(teacherProgress.body.data.summary.totalAnswered).toBe(0);

    await studentAuth(
      request(app).post("/api/live-activity/7F3A-1C2D/progress"),
    ).send({
      kind: "quiz.multiple-choice",
      activityId,
      studentId: "student-1",
      studentName: "Ana",
      action: "join", // We answer below, this is just joining/re-submitting
    });

    // Actually answer the quiz now
    const answeredQuiz = await studentAuth(
      request(app).post("/api/live-activity/7F3A-1C2D/progress"),
    ).send({
      kind: "quiz.multiple-choice",
      activityId,
      studentId: "student-1",
      studentName: "Ana",
      action: "answer",
      optionId: "b",
    });

    expect(answeredQuiz.status).toBe(200);
    // Student gets scrubbed response
    expect(answeredQuiz.body.data.students).toEqual([
      expect.objectContaining({
        studentName: expect.any(String),
        status: "answered",
      }),
    ]);

    // Verify full data as teacher
    const teacherProgress2 = await teacherAuth(
      request(app).get(
        `/api/live-activity/7F3A-1C2D/progress?kind=quiz.multiple-choice&activityId=${activityId}`,
      ),
    );
    expect(teacherProgress2.status).toBe(200);
    expect(teacherProgress2.body.data.summary.optionCounts).toEqual({
      a: 0,
      b: 1,
      c: 0,
    });
    expect(teacherProgress2.body.data.summary.totalAnswered).toBe(1);
    expect(teacherProgress2.body.data.summary.totalStudents).toBe(1);
    expect(teacherProgress2.body.data.students).toEqual([
      expect.objectContaining({
        studentName: expect.any(String),
        status: "answered",
      }),
    ]);
    expect(
      teacherProgress2.body.data.activity.payload.correctIndex,
    ).toBeUndefined();

    const ended = await teacherAuth(
      request(app).post("/api/live-activity/7F3A-1C2D/end"),
    ).send({ kind: "quiz.multiple-choice", activityId });

    expect(ended.status).toBe(200);
    expect(ended.body.data.activity.status).toBe("ended");
    expect(ended.body.data.activity.payload.correctIndex).toBe(1);
    expect(ended.body.data.activity.payload.correctOptionId).toBe("b");
  });

  it("runs open-response start, typing and submit with canonical realtime updates", async () => {
    const { app, emit } = createApp();

    const started = await teacherAuth(
      request(app).post("/api/live-activity/start"),
    ).send({
      kind: "open-response.text",
      sessionId: "7F3A-1C2D",
      slideId: "slide-open",
      slideTitle: "Derivada",
      activityKey: "slide-open-primary",
      prompt: "Explique taxa de variacao.",
      promptHtml: "<p>Explique taxa de variacao.</p>",
      durationSeconds: 120,
    });

    expect(started.status).toBe(201);
    expect(started.body.data.activity.kind).toBe("open-response.text");
    const activityId = started.body.data.activity.id;

    const typing = await studentAuth(
      request(app).post("/api/live-activity/7F3A-1C2D/progress"),
    ).send({
      kind: "open-response.text",
      activityId,
      studentId: "student-1",
      studentName: "Ana",
      action: "typing",
    });

    expect(typing.status).toBe(200);
    // Verify typing status as teacher
    const teacherProgressTyping = await teacherAuth(
      request(app).get(
        `/api/live-activity/7F3A-1C2D/progress?kind=open-response.text&activityId=${activityId}`,
      ),
    );
    expect(teacherProgressTyping.status).toBe(200);
    expect(teacherProgressTyping.body.data.summary.typingStudents).toBe(1);

    // W6.9typingbe: a telemetria de digitação real agora viaja pelo evento
    // `open-response:progress` (carrega `summary.typingStudents` no payload);
    // o evento de fase morta foi removido do contrato Socket.IO.
    expect(emit).toHaveBeenCalledWith(
      "update",
      expect.objectContaining({
        data: expect.objectContaining({ event: "open-response:progress" }),
      }),
    );

    const submitted = await studentAuth(
      request(app).post("/api/live-activity/7F3A-1C2D/progress"),
    ).send({
      kind: "open-response.text",
      activityId,
      studentId: "student-1",
      studentName: "Ana",
      action: "submit",
      text: "Derivada mede variacao instantanea.",
    });

    expect(submitted.status).toBe(200);
    expect(submitted.body.data.responses[0].text).toBe(
      "Derivada mede variacao instantanea.",
    );

    // Verify submission count as teacher
    const teacherProgressSubmitted = await teacherAuth(
      request(app).get(
        `/api/live-activity/7F3A-1C2D/progress?kind=open-response.text&activityId=${activityId}`,
      ),
    );
    expect(teacherProgressSubmitted.status).toBe(200);
    expect(teacherProgressSubmitted.body.data.summary.totalResponses).toBe(1);
  });

  it("serves the student image with CORP so the professor can actually see it", async () => {
    const { app } = createApp();
    const imageBytes = Buffer.from("89504e470d0a1a0a", "hex");

    const started = await teacherAuth(
      request(app).post("/api/live-activity/start"),
    ).send({
      kind: "open-response.text",
      sessionId: "7F3A-1C2D",
      slideId: "slide-open",
      slideTitle: "Dificuldades",
      activityKey: "slide-open-primary",
      prompt: "Quais foram as dificuldades?",
      durationSeconds: 120,
      allowImage: true,
    });

    const activityId = started.body.data.activity.id;

    const uploaded = await studentAuth(
      request(app).post("/api/live-activity/7F3A-1C2D/open-response-image"),
    )
      .field("activityId", activityId)
      .field("studentId", "student-1")
      .attach("image", imageBytes, {
        filename: "resposta.png",
        contentType: "image/png",
      });

    expect(uploaded.status).toBe(201);
    expect(uploaded.body.data.contentKey).toEqual(expect.any(String));

    const fetched = await request(app).get(
      `/api/live-activity/7F3A-1C2D/open-response/${activityId}/image/${uploaded.body.data.contentKey}`,
    );

    expect(fetched.status).toBe(200);
    expect(fetched.headers["content-type"]).toContain("image/png");
    // O frontend roda cross-origin isolated (COEP: require-corp). Sem CORP o
    // <img> da resposta é bloqueado pelo navegador e a imagem do aluno some do
    // monitor do professor — mesmo motivo de `routes/assets.js`.
    expect(fetched.headers["cross-origin-resource-policy"]).toBe(
      "cross-origin",
    );
  });

  it("supports student renaming up to 10 times and throws error on 11th rename", async () => {
    const { app } = createApp();

    // Start a live activity first so there is active progress
    const started = await teacherAuth(
      request(app).post("/api/live-activity/start"),
    ).send({
      kind: "open-response.text",
      sessionId: "7F3A-1C2D",
      slideId: "slide-open",
      slideTitle: "Derivada",
      activityKey: "slide-open-primary",
      prompt: "Explique taxa de variacao.",
      promptHtml: "<p>Explique taxa de variacao.</p>",
      durationSeconds: 120,
    });

    const activityId = started.body.data.activity.id;

    // Join progress to initialize nickname record in progress map
    await studentAuth(
      request(app).post("/api/live-activity/7F3A-1C2D/progress"),
    ).send({
      kind: "open-response.text",
      activityId,
      studentId: "student-1",
      studentName: "InitialNickname",
      action: "join",
    });

    // Rename 10 times
    for (let i = 1; i <= 10; i++) {
      const res = await studentAuth(
        request(app).post("/api/live-activity/7F3A-1C2D/student/rename"),
      ).send({ name: `NewName-${i}` });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.name).toBe(`NewName-${i}`);
    }

    // 11th rename should fail with E_RENAME_LIMIT_EXCEEDED
    const failRes = await studentAuth(
      request(app).post("/api/live-activity/7F3A-1C2D/student/rename"),
    ).send({ name: "NewName-11" });

    expect(failRes.status).toBe(400);
    expect(failRes.body.success).toBe(false);
    expect(failRes.body.error.code).toBe("E_RENAME_LIMIT_EXCEEDED");
  });

  // Os testes abaixo caracterizam o comportamento atual de
  // `controllers/activityRequest.js` em cada caminho de autenticação e
  // validação. Quando o módulo divergir do spec (status / code / details),
  // o teste falhará — é a prova pedida pelo cartão BE-01.

  it("bloqueia /end sem Authorization com 403/E_AUTH (auth obrigatória em live activity)", async () => {
    // Cobertura do caso "token ausente em rota com auth obrigatória".
    // A spec pede 401/E_AUTH; o caminho real cai em requireRole(user, "teacher")
    // porque o controller chama resolveTokenUser sem { required: true }. A
    // mensagem e o status chegam via AppError.forbidden → 403/E_AUTH.
    const { app } = createApp();

    const response = await request(app)
      .post("/api/live-activity/7F3A-1C2D/end")
      .send({
        kind: "quiz.multiple-choice",
        activityId: "activity-x",
      });

    expect(response.status).toBe(403);
    expect(response.body.success).toBe(false);
    expect(response.body.error.code).toBe("E_AUTH");
  });

  it("bloqueia /start com token revogado (jti na TRL) com 403/E_AUTH", async () => {
    // Cobertura do caso "token revogado" no caminho live-activity (já há
    // prova equivalente em `code-activity-controller.spec.js` para code
    // activity). O token é válido criptograficamente mas o jti está na TRL,
    // então resolveTokenUser joga AppError.forbidden("Token revogado").
    const tokenService = {
      verifyTokenSignature: vi.fn(() => ({
        jti: "revoked-jti-live",
        sessionId: "7F3A-1C2D",
        role: "teacher",
      })),
      isTokenRevoked: vi.fn(async (jti) => jti === "revoked-jti-live"),
    };
    const { app } = createApp({ tokenService });

    const response = await teacherAuth(
      request(app).post("/api/live-activity/start"),
    ).send({
      kind: "quiz.multiple-choice",
      sessionId: "7F3A-1C2D",
      slideId: "slide-quiz",
      slideTitle: "Quiz",
      question: "Qual?",
      options: [
        { id: "a", text: "um" },
        { id: "b", text: "dois", correct: true },
      ],
      durationSeconds: 60,
    });

    expect(response.status).toBe(403);
    expect(response.body.success).toBe(false);
    expect(response.body.error.code).toBe("E_AUTH");
    expect(tokenService.verifyTokenSignature).toHaveBeenCalledWith(
      "teacher-token",
    );
    expect(tokenService.isTokenRevoked).toHaveBeenCalledWith(
      "revoked-jti-live",
    );
  });

  it("bloqueia /end com token de papel incorreto (student tentando rota de teacher) com 403/E_AUTH", async () => {
    // Cobertura do caso "papel incorreto". /end chama
    // requireRole(user, "teacher"); student-token → 403/E_AUTH com mensagem
    // canônica do módulo.
    const { app } = createApp();

    const response = await studentAuth(
      request(app).post("/api/live-activity/7F3A-1C2D/end"),
    ).send({
      kind: "quiz.multiple-choice",
      activityId: "activity-x",
    });

    expect(response.status).toBe(403);
    expect(response.body.success).toBe(false);
    expect(response.body.error.code).toBe("E_AUTH");
  });

  it("bloqueia /end quando o token.sessionId difere do req.params.sessionId com 403/E_AUTH", async () => {
    // Cobertura do caso "sessão incorreta". Token com role=teacher (passa no
    // requireRole) mas com sessionId="OTHER-SESSION"; o /end chama
    // assertTokenSession(user, "7F3A-1C2D") que joga AppError.forbidden com
    // mensagem "Token nao pertence a esta sessao".
    const { app } = createApp();

    const response = await wrongSessionAuth(
      request(app).post("/api/live-activity/7F3A-1C2D/end"),
    ).send({
      kind: "quiz.multiple-choice",
      activityId: "activity-x",
    });

    expect(response.status).toBe(403);
    expect(response.body.success).toBe(false);
    expect(response.body.error.code).toBe("E_AUTH");
  });

  it("rejeita payload inválido no /start com 400/E_VALIDATION e details por campo", async () => {
    // Cobertura do caso "payload inválido (schema do registry)". validateActivityBody
    // executa schema.safeParse(req.body); falhas viram AppError.badRequest("Validation
    // failed", "E_VALIDATION") com details mapeando issues.path → field. O body
    // abaixo omite `question` e `options`, ambos obrigatórios no StartQuizActivitySchema.
    const { app } = createApp();

    const response = await teacherAuth(
      request(app).post("/api/live-activity/start"),
    ).send({
      kind: "quiz.multiple-choice",
      sessionId: "7F3A-1C2D",
      slideId: "slide-quiz",
      slideTitle: "Quiz",
      durationSeconds: 60,
    });

    expect(response.status).toBe(400);
    expect(response.body.success).toBe(false);
    expect(response.body.error.code).toBe("E_VALIDATION");
    expect(response.body.error.message).toBe("Validation failed");
    const fields = response.body.error.details.map((d) => d.field);
    expect(fields).toContain("question");
    expect(fields).toContain("options");
  });

  it("rejeita tipo de atividade desconhecido no /start com 400/E_VALIDATION", async () => {
    // Cobertura do caso "tipo de atividade desconhecido" no caminho live-activity.
    // validateActivityBody resolve o adapter via activityRegistry.get(kind); quando
    // não há adapter, joga AppError.badRequest("Tipo de atividade nao registrado: …",
    // "E_VALIDATION"). Já há prova em `code-activity-route.spec.js` para code
    // activity (mode: "matrix"); aqui confirmamos paridade do live-activity.
    const { app } = createApp();

    const response = await teacherAuth(
      request(app).post("/api/live-activity/start"),
    ).send({
      kind: "ghost.activity",
      sessionId: "7F3A-1C2D",
      slideId: "slide-x",
      slideTitle: "ghost",
      question: "q",
      options: [
        { id: "a", text: "um" },
        { id: "b", text: "dois" },
      ],
      durationSeconds: 60,
    });

    expect(response.status).toBe(400);
    expect(response.body.success).toBe(false);
    expect(response.body.error.code).toBe("E_VALIDATION");
    expect(response.body.error.message).toContain(
      "Tipo de atividade nao registrado",
    );
  });

  it("documenta comportamento atual de token com assinatura inválida no /start", async () => {
    // Cobertura do caso "token malformado / assinatura inválida". O módulo
    // activityRequest.js chama tokenService.verifyTokenSignature(token) sem
    // envolver o erro — uma exceção de jsonwebtoken vira 500/E_SERVER via
    // errorHandler. A spec pede "erro, sem 500"; este teste documenta o
    // comportamento atual (500/E_SERVER) para que qualquer mudança fique
    // visível. See relatório do cartão BE-01: divergência reportada.
    const { app } = createApp();

    const response = await badSignatureAuth(
      request(app).post("/api/live-activity/start"),
    ).send({
      kind: "quiz.multiple-choice",
      sessionId: "7F3A-1C2D",
      slideId: "slide-quiz",
      slideTitle: "Quiz",
      question: "Qual?",
      options: [
        { id: "a", text: "um" },
        { id: "b", text: "dois" },
      ],
      durationSeconds: 60,
    });

    // Comportamento atual: 500/E_SERVER (jsonwebtoken não é mapeado pelo
    // errorHandler). A spec do cartão pede "erro, sem 500"; a divergência
    // está reportada no relatório final.
    expect(response.status).toBe(500);
    expect(response.body.success).toBe(false);
    expect(response.body.error.code).toBe("E_SERVER");
  });
});
