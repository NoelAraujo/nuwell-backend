import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  afterEach,
  vi,
} from "vitest";
import { createServer } from "http";
import { io as Client } from "socket.io-client";
import request from "supertest";
import jwt from "jsonwebtoken";
import { setupWebsocket } from "../services/websocket.js";
import { container } from "../config/container.js";
import { app } from "../index.js";
import { QuizActivityService } from "../services/quizActivityService.js";
import { saveUnlessStatusInMap } from "./fixtures/studentProgressFloor.js";

/**
 * Simulações de ataque contra o checklist em
 * REFACTORING.md (Fase 7 — abuse-resilience, fechado). Cada teste representa um cenário de
 * abuso real (aluno/professor mal-intencionado ou invasor não-autorizado) e
 * verifica que a salvaguarda correspondente efetivamente bloqueia o ataque
 * sem afetar o uso legítimo.
 */

function waitForSocketEvent(socket, eventName, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    const onEvent = (...args) => {
      clearTimeout(timeoutId);
      resolve(args);
    };
    const timeoutId = setTimeout(() => {
      socket.off(eventName, onEvent);
      reject(new Error(`Timed out waiting for ${eventName}`));
    }, timeoutMs);
    socket.once(eventName, onEvent);
  });
}

function neverReceivesEvent(socket, eventName, waitMs = 300) {
  return new Promise((resolve, reject) => {
    const onEvent = () => {
      clearTimeout(timeoutId);
      reject(new Error(`Recebeu ${eventName} inesperadamente`));
    };
    const timeoutId = setTimeout(() => {
      socket.off(eventName, onEvent);
      resolve(true);
    }, waitMs);
    socket.once(eventName, onEvent);
  });
}

vi.mock("redis", () => {
  const store = new Map();
  const lists = new Map();
  const hashes = new Map();

  const mockClient = {
    isOpen: true,
    connect: vi.fn(),
    on: vi.fn(),
    quit: vi.fn(),
    duplicate: vi.fn(function () {
      return { ...mockClient };
    }),
    ping: vi.fn().mockResolvedValue("PONG"),
    setEx: vi.fn(async (k, ttl, v) => store.set(k, v)),
    set: vi.fn(async (k, v) => store.set(k, v)),
    get: vi.fn(async (k) => (store.has(k) ? store.get(k) : null)),
    del: vi.fn(async (k) => store.delete(k)),
    incr: vi.fn(async (k) => {
      const next = (parseInt(store.get(k) || "0", 10) || 0) + 1;
      store.set(k, String(next));
      return next;
    }),
    expire: vi.fn(async () => true),
    keys: vi.fn(async (pattern) =>
      Array.from(store.keys()).filter((k) =>
        k.startsWith(pattern.replace("*", "")),
      ),
    ),
    hSet: vi.fn(async (k, f, v) => {
      if (!hashes.has(k)) hashes.set(k, new Map());
      hashes.get(k).set(f, v);
    }),
    hDel: vi.fn(async (k, f) => {
      if (hashes.has(k)) hashes.get(k).delete(f);
    }),
    hGetAll: vi.fn(async (k) => {
      const h = hashes.get(k);
      return h ? Object.fromEntries(h) : {};
    }),
    rPush: vi.fn(async (k, v) => {
      if (!lists.has(k)) lists.set(k, []);
      lists.get(k).push(v);
    }),
    lRange: vi.fn(async (k) => lists.get(k) || []),
    lTrim: vi.fn(async (k, start, end) => {
      const list = lists.get(k) || [];
      const normalizedStart =
        start < 0 ? Math.max(list.length + start, 0) : start;
      const normalizedEnd = end < 0 ? list.length + end : end;
      lists.set(k, list.slice(normalizedStart, normalizedEnd + 1));
    }),
    zAdd: vi.fn(async () => 1),
    sAdd: vi.fn(async () => 1),
    sMembers: vi.fn(async () => []),
    subscribe: vi.fn(),
    unsubscribe: vi.fn(),
    publish: vi.fn(),
    pSubscribe: vi.fn(),
    pUnsubscribe: vi.fn(),
  };

  return { createClient: vi.fn(() => mockClient) };
});

describe("Simulação de ataques — canal de socket (real-time)", () => {
  let io, server, port;
  let tokenService, redisClient;

  beforeAll(async () => {
    redisClient = container.getRedis();
    if (!redisClient.isOpen) await redisClient.connect();
    const pub = container.getRedisPubClient();
    const sub = container.getRedisSubClient();
    if (!pub.isOpen) await pub.connect();
    if (!sub.isOpen) await sub.connect();

    server = createServer();
    io = setupWebsocket(server, container);

    await new Promise((resolve) => {
      server.listen(0, () => {
        port = server.address().port;
        resolve();
      });
    });

    tokenService = container.getTokenService();
  });

  afterAll(async () => {
    io.close();
    server.close();
    // Limpa qualquer marcação da lista de abuso feita nestes testes, para não
    // vazar para os describes de HTTP mais abaixo no mesmo processo.
    const abuseKeys = await redisClient.keys("abuse:*");
    await Promise.all(abuseKeys.map((k) => redisClient.del(k)));
  });

  function connectClient(token) {
    return Client(`http://localhost:${port}`, { auth: { token } });
  }

  it("ATAQUE: aluno spamma student:answer sem nenhuma atividade ativa na sessão — servidor descarta em silêncio", async () => {
    const sessionId = "attack-no-activity";
    const studentToken = tokenService.createCapabilityToken({
      sessionId,
      role: "student",
    });
    const teacherToken = tokenService.createCapabilityToken({
      sessionId,
      role: "teacher",
    });

    const student = connectClient(studentToken);
    const teacher = connectClient(teacherToken);
    await Promise.all([
      waitForSocketEvent(student, "connect"),
      waitForSocketEvent(teacher, "connect"),
    ]);

    try {
      const neverGetsUpdate = neverReceivesEvent(teacher, "update", 300);

      // Não existe nenhuma atividade de resposta aberta ativa nesta sessão.
      for (let i = 0; i < 5; i++) {
        student.emit("student:answer", {
          questionId: "123e4567-e89b-12d3-a456-426614174000",
          answer: "tentativa de abuso sem interatividade",
          timestamp: Date.now(),
        });
      }

      await expect(neverGetsUpdate).resolves.toBe(true);

      const answers = await redisClient.lRange(
        `session:${sessionId}:answers`,
        0,
        -1,
      );
      expect(answers.length).toBe(0);
      // Descarte silencioso: o aluno não é punido com desconexão.
      expect(student.connected).toBe(true);
    } finally {
      student.disconnect();
      teacher.disconnect();
    }
  });

  it("ATAQUE: aluno envia resposta gigante (>16KB) para inundar o Redis — payload é rejeitado e descartado", async () => {
    const sessionId = "attack-oversized-answer";
    await redisClient.setEx(
      `live-activity:session:${sessionId}:active`,
      14400,
      JSON.stringify({
        id: "activity-1",
        sessionId,
        status: "active",
        kind: "open-response.text",
      }),
    );

    const studentToken = tokenService.createCapabilityToken({
      sessionId,
      role: "student",
    });
    const student = connectClient(studentToken);
    await waitForSocketEvent(student, "connect");

    try {
      student.emit("student:answer", {
        questionId: "123e4567-e89b-12d3-a456-426614174000",
        answer: { text: "A".repeat(50_000) }, // > 16KB depois de serializado
        timestamp: Date.now(),
      });

      await new Promise((resolve) => setTimeout(resolve, 250));

      const answers = await redisClient.lRange(
        `session:${sessionId}:answers`,
        0,
        -1,
      );
      expect(answers.length).toBe(0);
      expect(student.connected).toBe(true);
    } finally {
      student.disconnect();
    }
  });

  it("ATAQUE: professor flooda teacher:next-slide — é banido, o token é revogado, e um token NOVO do mesmo IP também é bloqueado", async () => {
    const sessionId = "attack-flood-teacher";
    const teacherToken = tokenService.createCapabilityToken({
      sessionId,
      role: "teacher",
    });
    const jti = jwt.decode(teacherToken).jti;

    const teacher = connectClient(teacherToken);
    await waitForSocketEvent(teacher, "connect");

    const disconnectPromise = waitForSocketEvent(teacher, "disconnect", 3000);

    // Limite é 5/s; disparamos bem acima disso para acumular 3+ violações
    // (limiar de flag) dentro da mesma janela de 1s.
    for (let i = 0; i < 20; i++) {
      teacher.emit("teacher:next-slide", { slideIndex: i });
    }

    await disconnectPromise;

    expect(await tokenService.isTokenRevoked(jti)).toBe(true);

    // Reconectar com o MESMO token: como o IP também foi marcado (não só o
    // jti), o gate de IP intercepta antes mesmo de chegar na checagem da TRL
    // — então nem essa reconexão vê o "Token revoked" distintivo, e sim a
    // mesma mensagem genérica de qualquer outra falha de autenticação.
    const reconnectSameToken = connectClient(teacherToken);
    const [errSame] = await waitForSocketEvent(
      reconnectSameToken,
      "connect_error",
    );
    expect(errSame.message).toBe("Authentication error");
    reconnectSameToken.disconnect();

    // Token NOVO (jti diferente, nunca revogado na TRL) partindo do MESMO IP:
    // a contenção de 12h por IP precisa bloquear mesmo assim — senão o
    // atacante contornaria o banimento só pedindo um token novo.
    const freshToken = tokenService.createCapabilityToken({
      sessionId: "attack-flood-teacher-fresh-session",
      role: "teacher",
    });
    const reconnectFreshToken = connectClient(freshToken);
    const [errFresh] = await waitForSocketEvent(
      reconnectFreshToken,
      "connect_error",
    );
    // Mensagem totalmente genérica: indistinguível de qualquer outra falha de auth.
    expect(errFresh.message).toBe("Authentication error");
    reconnectFreshToken.disconnect();
  });
});

describe("Simulação de ataques — HTTP", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("ATAQUE: aluno tenta virar professor de uma sessão que já tem dono, sem o ownerSecret — rebaixado em silêncio (TOFU)", async () => {
    const sessionId = "attack-fake-teacher-session";

    const legitimate = await request(app).post("/api/auth").send({
      role: "teacher",
      sessionId,
      professorName: "Prof. Real",
    });
    expect(legitimate.status).toBe(200);
    const realOwnerSecret = legitimate.body.data.ownerSecret;
    expect(typeof realOwnerSecret).toBe("string");
    expect(realOwnerSecret.length).toBeGreaterThan(16);

    // Atacante: mesma sessão, pede role teacher, mas não tem o segredo.
    const attack = await request(app).post("/api/auth").send({
      role: "teacher",
      sessionId,
    });

    // Nunca revela que a tentativa falhou: 200, token válido, só que rebaixado.
    expect(attack.status).toBe(200);
    expect(attack.body.success).toBe(true);
    const attackDecoded = jwt.decode(attack.body.data.token);
    expect(attackDecoded.role).toBe("student");
    expect(attack.body.data.ownerSecret).toBeUndefined();

    // O dono legítimo, com o segredo correto, continua conseguindo reentrar como professor.
    const legitimateReconnect = await request(app).post("/api/auth").send({
      role: "teacher",
      sessionId,
      ownerSecret: realOwnerSecret,
    });
    expect(legitimateReconnect.status).toBe(200);
    const reconnectDecoded = jwt.decode(legitimateReconnect.body.data.token);
    expect(reconnectDecoded.role).toBe("teacher");
  });

  it("ATAQUE: IP marcado na lista de abuso recebe erro genérico indistinguível de falha real de servidor", async () => {
    vi.spyOn(container, "getAbuseListService").mockReturnValue({
      isFlagged: vi.fn().mockResolvedValue(true),
      flag: vi.fn(),
      recordViolation: vi.fn(),
    });

    const res = await request(app).get("/health");

    expect(res.status).toBe(500);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe("E_SERVER");
    expect(res.body.error.message).toBe(
      "Ocorreu um erro ao processar a requisição",
    );
    expect(typeof res.body.requestId).toBe("string");
  });

  it("RESILIÊNCIA: se a consulta à lista de abuso falhar (ex. Redis fora do ar), o tráfego legítimo não é bloqueado (fail-open)", async () => {
    vi.spyOn(container, "getAbuseListService").mockReturnValue({
      isFlagged: vi.fn().mockRejectedValue(new Error("Redis indisponível")),
      flag: vi.fn(),
      recordViolation: vi.fn(),
    });

    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
  });

  it("ATAQUE: geração em massa de tokens (POST /api/auth) é freada pelo rate-limit de 20/min por IP", async () => {
    const attempts = Array.from({ length: 25 }, (_, i) =>
      request(app)
        .post("/api/auth")
        .send({ role: "student", sessionId: `flood-session-${i}` }),
    );
    const results = await Promise.all(attempts);
    const blocked = results.filter((r) => r.status === 429);
    expect(blocked.length).toBeGreaterThan(0);
  });
});

describe("Simulação de ataques — lotação de atividade (maxStudents)", () => {
  it("ATAQUE: 50 'alunos' (bots) tentam entrar em um quiz limitado a 3 vagas — só os 3 primeiros contam", async () => {
    const store = new Map();
    const activeStore = new Map();
    const activityStore = new Map();

    const repository = {
      getActiveActivity: async (sessionId) =>
        activeStore.get(sessionId) || null,
      saveActiveActivity: async (sessionId, activity) => {
        activeStore.set(sessionId, activity);
        activityStore.set(activity.id, activity);
      },
      saveActivity: async (_sessionId, activityId, activity) =>
        activityStore.set(activityId, activity),
      getActivity: async (_sessionId, activityId) =>
        activityStore.get(activityId) || null,
      deleteActiveActivity: async (sessionId) => activeStore.delete(sessionId),
      touchStudentProgress: async () => {},
      listStudentProgress: async (_sessionId, activityId) => {
        const results = [];
        for (const [key, value] of store) {
          if (key.startsWith(`${_sessionId}:${activityId}:`))
            results.push(value);
        }
        return results;
      },
      saveStudentProgress: async (sessionId, activityId, studentId, data) => {
        store.set(`${sessionId}:${activityId}:${studentId}`, data);
        return data;
      },
      saveStudentProgressUnlessStatus: async (
        sessionId,
        activityId,
        studentId,
        data,
        protectedStatuses,
      ) =>
        saveUnlessStatusInMap(
          store,
          `${sessionId}:${activityId}:${studentId}`,
          data,
          protectedStatuses,
        ),
    };

    const mockRedis = {
      setEx: vi.fn(async () => {}),
      get: vi.fn(async () => null),
    };

    const service = new QuizActivityService({
      redis: mockRedis,
      logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
      repository,
    });

    const progress = await service.start({
      sessionId: "attack-max-students",
      slideId: "slide-1",
      slideTitle: "Quiz lotado",
      question: "1 + 1?",
      options: [
        { id: "a", text: "2" },
        { id: "b", text: "3" },
      ],
      correctIndex: 0,
      durationSeconds: 300,
      maxStudents: 3,
    });
    const activityId = progress.activity.id;

    for (let i = 0; i < 50; i++) {
      await service.reportProgress("attack-max-students", {
        activityId,
        studentId: `fake-student-${i}`,
        studentName: `Bot ${i}`,
        action: "join",
      });
    }

    const finalProgress = await service.getProgress(
      "attack-max-students",
      activityId,
    );
    // Sala cheia: os 47 excedentes viram espectadores silenciosos, nunca contados.
    expect(finalProgress.students.length).toBe(3);
  });
});
