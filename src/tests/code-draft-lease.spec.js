import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  CODE_DRAFT_LEASE_CLAIM_MS,
  CODE_DRAFT_LEASE_MS,
  CodeDraftService,
} from "../services/codeDraftService.js";
import { RedisCodeDraftRepository } from "../services/activity/redisCodeDraftRepository.js";
import { registerCodeDraftEvents } from "../services/websocket/codeDraftEvents.js";

const SESSION = "S1";
const ACTIVITY = "A1";
const STUDENT = "jti-student-a";
const LEASE_INDEX = "code-activity:draft:leases";

const TEACHER_A = {
  role: "teacher",
  sessionId: SESSION,
  jti: "jti-prof-a",
};
const TEACHER_B = {
  role: "teacher",
  sessionId: SESSION,
  jti: "jti-prof-b",
};
const STUDENT_A = {
  role: "student",
  sessionId: SESSION,
  jti: STUDENT,
};
const TOKENS = {
  "teacher-a": TEACHER_A,
  "teacher-b": TEACHER_B,
  "student-a": STUDENT_A,
};

function createTokenService() {
  return {
    verifyTokenSignature: vi.fn((token) => {
      const user = TOKENS[token];
      if (!user) throw new Error("invalid token");
      return { ...user };
    }),
    isTokenRevoked: vi.fn(async () => false),
  };
}

function createRedisMock() {
  const strings = new Map();
  // sorted set: chave -> Map(membro -> score em ms)
  const zsets = new Map();

  function scoreOf(key, member) {
    const set = zsets.get(key);
    return set && set.has(member) ? set.get(member) : null;
  }

  function setScore(key, member, score) {
    if (!zsets.has(key)) zsets.set(key, new Map());
    zsets.get(key).set(member, Number(score));
  }

  function removeMember(key, member) {
    const set = zsets.get(key);
    if (!set) return 0;
    return set.delete(member) ? 1 : 0;
  }

  return {
    strings,
    zsets,
    get: vi.fn(async (key) => strings.get(key) ?? null),
    zRem: vi.fn(async (key, member) => removeMember(key, member)),
    zRangeByScore: vi.fn(async (key, _min, max, options = {}) => {
      const limite = Number(max);
      const entries = [...(zsets.get(key) ?? new Map()).entries()]
        .filter(([, score]) => score <= limite)
        .sort(
          (a, b) => a[1] - b[1] || String(a[0]).localeCompare(String(b[0])),
        );
      const offset = options?.LIMIT?.offset ?? 0;
      const count = options?.LIMIT?.count ?? entries.length;
      return entries.slice(offset, offset + count).map(([member]) => member);
    }),
    eval: vi.fn(async (script, { keys, arguments: args }) => {
      const key = keys[0];
      const current = strings.get(key) ?? null;

      if (script.includes("if current then return current end")) {
        if (current !== null) return current;
        strings.set(key, args[0]);
        return args[0];
      }

      // CAS do documento + índice de leases no mesmo script.
      if (script.includes("if current ~= ARGV[1] then return 0 end")) {
        if (current === null) return -1;
        if (current !== args[0]) return 0;

        strings.set(key, args[1]);

        const indexKey = keys[1];
        const anterior = args[3];
        const seguinte = args[4];
        if (anterior && anterior !== seguinte) removeMember(indexKey, anterior);
        if (seguinte) setScore(indexKey, seguinte, Number(args[5]));
        return 1;
      }

      // Reivindicação: só anda o score se o lease ainda estiver vencido.
      if (
        script.includes(
          "if tonumber(score) > tonumber(ARGV[2]) then return 0 end",
        )
      ) {
        const atual = scoreOf(key, args[0]);
        if (atual === null || atual > Number(args[1])) return 0;
        setScore(key, args[0], Number(args[2]));
        return 1;
      }

      // Limpeza condicional: não apaga uma reserva renovada.
      if (
        script.includes(
          "if tonumber(score) ~= tonumber(ARGV[2]) then return 0 end",
        )
      ) {
        const atual = scoreOf(key, args[0]);
        if (atual === null || atual !== Number(args[1])) return 0;
        removeMember(key, args[0]);
        return 1;
      }

      throw new Error("script Lua inesperado no teste");
    }),
  };
}

function seedActivity(redis, { status = "active" } = {}) {
  redis.strings.set(
    `code-activity:session:${SESSION}:activity:${ACTIVITY}`,
    JSON.stringify({
      id: ACTIVITY,
      sessionId: SESSION,
      status,
      kind: "code.free",
      mode: "free",
      sourceCode: "print('oi')",
      payload: { sourceCode: "print('oi')" },
    }),
  );
}

function draftKey(studentId = STUDENT, activityId = ACTIVITY) {
  const parts = [SESSION, activityId, studentId].map(encodeURIComponent);
  return `code-activity:draft:${parts.join(":")}`;
}

async function readDraft(redis, studentId = STUDENT, activityId = ACTIVITY) {
  const raw = await redis.get(draftKey(studentId, activityId));
  return raw === null ? null : JSON.parse(raw);
}

function leaseMembers(redis) {
  return [...(redis.zsets.get(LEASE_INDEX)?.keys() ?? [])];
}

function createService({ redis, broadcaster = null, ...options } = {}) {
  return new CodeDraftService({
    redis,
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
    broadcaster,
    ...options,
  });
}

function lostTimer() {
  return vi.fn(() => ({ unref: vi.fn() }));
}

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

function registerSocket(socket, redis, io = null) {
  registerCodeDraftEvents({
    socket,
    redisClient: redis,
    tokenService: createTokenService(),
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
    io,
  });
  return socket.handlers.get("code:draft:subscribe");
}

function subscribeHandler(socket) {
  return socket.handlers.get("code:draft:subscribe");
}

async function assume(service, user = TEACHER_A, overrides = {}) {
  return service.applyCommand({
    sessionId: SESSION,
    activityId: ACTIVITY,
    user,
    requestedStudentId: STUDENT,
    comando: { tipo: "assumir", revisao: 0, ...overrides },
  });
}

async function disconnectTeacher(service, user = TEACHER_A) {
  return service.reserveOnDisconnect({
    sessionId: SESSION,
    activityId: ACTIVITY,
    user,
    requestedStudentId: STUDENT,
  });
}

describe("rascunho de código: controle do professor", () => {
  let redis;

  beforeEach(() => {
    redis = createRedisMock();
    seedActivity(redis);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("assume com o jti do token e só esse professor edita ou devolve", async () => {
    const service = createService({ redis });

    const assumed = await assume(service, TEACHER_A, {
      // Campos do corpo nunca são identidade.
      atorId: TEACHER_B.jti,
      papel: "student",
    });

    expect(assumed.documento).toMatchObject({
      editor: "teacher",
      assumidoPor: TEACHER_A.jti,
      revisao: 1,
      leaseExpiraEm: null,
    });

    await expect(
      service.applyCommand({
        sessionId: SESSION,
        activityId: ACTIVITY,
        user: TEACHER_B,
        requestedStudentId: STUDENT,
        comando: { tipo: "editar", revisao: 1, codigo: "outro" },
      }),
    ).rejects.toMatchObject({ code: "E_DRAFT_LOCKED" });

    await expect(
      service.applyCommand({
        sessionId: SESSION,
        activityId: ACTIVITY,
        user: TEACHER_B,
        requestedStudentId: STUDENT,
        comando: { tipo: "devolver", revisao: 1 },
      }),
    ).rejects.toMatchObject({ code: "E_DRAFT_LOCKED" });

    const edited = await service.applyCommand({
      sessionId: SESSION,
      activityId: ACTIVITY,
      user: TEACHER_A,
      requestedStudentId: STUDENT,
      comando: { tipo: "editar", revisao: 1, codigo: "corrigido" },
    });
    expect(edited.documento).toMatchObject({
      codigo: "corrigido",
      editor: "teacher",
      assumidoPor: TEACHER_A.jti,
      revisao: 2,
    });

    const returned = await service.applyCommand({
      sessionId: SESSION,
      activityId: ACTIVITY,
      user: TEACHER_A,
      requestedStudentId: STUDENT,
      comando: { tipo: "devolver", revisao: 2 },
    });
    expect(returned.documento).toMatchObject({
      editor: "student",
      assumidoPor: null,
      revisao: 3,
    });
  });

  it("reconexão do mesmo professor dentro da tolerância preserva o controle", async () => {
    vi.useFakeTimers({ now: new Date("2026-01-01T12:00:00Z") });
    const service = createService({ redis });
    await assume(service);

    const io = { to: vi.fn(() => ({ emit: vi.fn() })) };
    const socket = createSocket("teacher-a", TEACHER_A);
    registerSocket(socket, redis, io);
    await subscribeHandler(socket)({
      activityId: ACTIVITY,
      studentId: STUDENT,
    });

    const quedaEm = Date.now();
    await socket.handlers.get("disconnect")();

    const reservado = await readDraft(redis);
    expect(reservado).toMatchObject({
      editor: "teacher",
      assumidoPor: TEACHER_A.jti,
      revisao: 1,
    });
    expect(reservado.leaseExpiraEm).toBeGreaterThan(quedaEm);
    expect(reservado.leaseExpiraEm).toBeLessThanOrEqual(
      quedaEm + CODE_DRAFT_LEASE_MS,
    );
    expect(leaseMembers(redis)).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(5_000);

    const reconnect = createSocket("teacher-a", TEACHER_A);
    registerSocket(reconnect, redis, io);
    await subscribeHandler(reconnect)({
      activityId: ACTIVITY,
      studentId: STUDENT,
    });

    const retomado = await readDraft(redis);
    expect(retomado).toMatchObject({
      editor: "teacher",
      assumidoPor: TEACHER_A.jti,
      revisao: 1,
      leaseExpiraEm: null,
    });
    // Retomar remove a entrada antiga do índice no mesmo CAS.
    expect(leaseMembers(redis)).toHaveLength(0);

    // O timer da queda antiga não pode derrubar o controle retomado.
    await vi.advanceTimersByTimeAsync(CODE_DRAFT_LEASE_MS);
    expect(await readDraft(redis)).toMatchObject({
      editor: "teacher",
      assumidoPor: TEACHER_A.jti,
      revisao: 1,
    });
  });

  it("sem reconexão, expira e devolve ao aluno com code:draft:changed", async () => {
    vi.useFakeTimers({ now: new Date("2026-01-01T12:00:00Z") });
    const service = createService({ redis });
    await assume(service);

    const emit = vi.fn();
    const to = vi.fn(() => ({ emit }));
    const socket = createSocket("teacher-a", TEACHER_A);
    registerSocket(socket, redis, { to });
    await subscribeHandler(socket)({
      activityId: ACTIVITY,
      studentId: STUDENT,
    });

    await socket.handlers.get("disconnect")();
    await vi.advanceTimersByTimeAsync(CODE_DRAFT_LEASE_MS);

    expect(await readDraft(redis)).toMatchObject({
      editor: "student",
      assumidoPor: null,
      leaseExpiraEm: null,
      revisao: 2,
    });
    expect(leaseMembers(redis)).toHaveLength(0);
    expect(to).toHaveBeenCalledWith(
      `code-draft:${SESSION}:${ACTIVITY}:${STUDENT}`,
    );
    expect(emit).toHaveBeenCalledWith(
      "code:draft:changed",
      expect.objectContaining({
        activityId: ACTIVITY,
        studentId: STUDENT,
        documento: expect.objectContaining({
          editor: "student",
          assumidoPor: null,
          revisao: 2,
        }),
      }),
    );
  });

  it("trocar a assinatura devolve o documento anterior antes de sair", async () => {
    const service = createService({ redis });
    await assume(service);

    const emit = vi.fn();
    const to = vi.fn(() => ({ emit }));
    const socket = createSocket("teacher-a", TEACHER_A);
    registerSocket(socket, redis, { to });
    const subscribe = subscribeHandler(socket);

    await subscribe({ activityId: ACTIVITY, studentId: STUDENT });
    const previousRoom = `code-draft:${SESSION}:${ACTIVITY}:${STUDENT}`;
    expect(socket.join).toHaveBeenCalledWith(previousRoom);

    await subscribe({ activityId: ACTIVITY, studentId: "jti-student-b" });

    const anterior = await readDraft(redis);
    expect(anterior).toMatchObject({
      editor: "student",
      assumidoPor: null,
      revisao: 2,
    });
    expect(socket.leave).toHaveBeenCalledWith(previousRoom);
    expect(socket.join).toHaveBeenCalledWith(
      `code-draft:${SESSION}:${ACTIVITY}:jti-student-b`,
    );
    expect(to).toHaveBeenCalledWith(previousRoom);
    expect(emit).toHaveBeenCalledWith(
      "code:draft:changed",
      expect.objectContaining({
        studentId: STUDENT,
        documento: expect.objectContaining({ editor: "student" }),
      }),
    );
  });
});

describe("rascunho de código: expiração distribuída", () => {
  let redis;
  let agora;

  beforeEach(() => {
    redis = createRedisMock();
    seedActivity(redis);
    agora = Date.parse("2026-01-01T12:00:00Z");
  });

  const now = () => agora;

  it("outra instância libera o lease com o timer local perdido", async () => {
    const emitA = vi.fn();
    const emitB = vi.fn();
    const instanciaA = createService({
      redis,
      now,
      agendar: lostTimer(),
      broadcaster: { emitChanged: emitA },
    });
    const instanciaB = createService({
      redis,
      now,
      broadcaster: { emitChanged: emitB },
    });

    await assume(instanciaA);
    const quedaEm = agora;
    const reservado = await disconnectTeacher(instanciaA);
    expect(reservado.leaseExpiraEm).toBe(quedaEm + CODE_DRAFT_LEASE_MS);
    expect(leaseMembers(redis)).toHaveLength(1);

    // O processo A morreu; o timer local nunca rodou.
    agora = quedaEm + CODE_DRAFT_LEASE_MS;

    await expect(instanciaB.sweepExpiredLeases()).resolves.toBe(1);
    expect(await readDraft(redis)).toMatchObject({
      editor: "student",
      assumidoPor: null,
      leaseExpiraEm: null,
      revisao: 2,
    });
    expect(leaseMembers(redis)).toHaveLength(0);
    expect(emitA).not.toHaveBeenCalled();
    expect(emitB).toHaveBeenCalledTimes(1);
    expect(emitB).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: SESSION,
        activityId: ACTIVITY,
        studentId: STUDENT,
        documento: expect.objectContaining({
          editor: "student",
          revisao: 2,
          codigo: "print('oi')",
        }),
      }),
    );
  });

  it("duas instâncias disputam o mesmo lease e emitem uma única vez", async () => {
    const emitA = vi.fn();
    const emitB = vi.fn();
    const instanciaA = createService({
      redis,
      now,
      agendar: lostTimer(),
      broadcaster: { emitChanged: emitA },
    });
    const instanciaB = createService({
      redis,
      now,
      broadcaster: { emitChanged: emitB },
    });

    await assume(instanciaA);
    const quedaEm = agora;
    await disconnectTeacher(instanciaA);
    agora = quedaEm + CODE_DRAFT_LEASE_MS;

    const [liberadosA, liberadosB] = await Promise.all([
      instanciaA.sweepExpiredLeases(),
      instanciaB.sweepExpiredLeases(),
    ]);

    expect(liberadosA + liberadosB).toBe(1);
    expect(emitA.mock.calls.length + emitB.mock.calls.length).toBe(1);
    expect(await readDraft(redis)).toMatchObject({
      editor: "student",
      revisao: 2,
    });
    expect(leaseMembers(redis)).toHaveLength(0);
  });

  it("reivindicação abandonada por crash volta a vencer e é recuperada", async () => {
    const emit = vi.fn();
    const instanciaA = createService({
      redis,
      now,
      agendar: lostTimer(),
      broadcaster: { emitChanged: emit },
    });

    await assume(instanciaA);
    const quedaEm = agora;
    await disconnectTeacher(instanciaA);
    const membro = leaseMembers(redis)[0];

    agora = quedaEm + CODE_DRAFT_LEASE_MS;
    // Instância B reivindica e "morre" antes de liberar.
    await expect(
      instanciaA.drafts.reivindicarLease(
        membro,
        agora,
        CODE_DRAFT_LEASE_CLAIM_MS,
      ),
    ).resolves.toBe(true);
    expect(await readDraft(redis)).toMatchObject({ editor: "teacher" });

    // Depois do claimTtl, outra instância (ou a mesma após restart) recupera.
    agora += CODE_DRAFT_LEASE_CLAIM_MS + 1;
    const instanciaC = createService({
      redis,
      now,
      broadcaster: { emitChanged: emit },
    });

    await expect(instanciaC.sweepExpiredLeases()).resolves.toBe(1);
    expect(await readDraft(redis)).toMatchObject({
      editor: "student",
      revisao: 2,
    });
    expect(leaseMembers(redis)).toHaveLength(0);
    expect(emit).toHaveBeenCalledTimes(1);
  });

  it("retomada antes do prazo remove a reserva e um worker atrasado não a solta", async () => {
    const emit = vi.fn();
    const instanciaA = createService({
      redis,
      now,
      agendar: lostTimer(),
      broadcaster: { emitChanged: emit },
    });
    const instanciaB = createService({
      redis,
      now,
      broadcaster: { emitChanged: emit },
    });

    await assume(instanciaA);
    const quedaEm = agora;
    await disconnectTeacher(instanciaA);
    const leaseAntigo = quedaEm + CODE_DRAFT_LEASE_MS;

    agora = quedaEm + 5_000;
    const retomado = await instanciaA.resumeControl({
      sessionId: SESSION,
      activityId: ACTIVITY,
      user: TEACHER_A,
      requestedStudentId: STUDENT,
    });

    expect(retomado).toMatchObject({
      editor: "teacher",
      assumidoPor: TEACHER_A.jti,
      revisao: 1,
      leaseExpiraEm: null,
    });
    expect(leaseMembers(redis)).toHaveLength(0);

    // Um job atrasado com o lease antigo não pode liberar o controle renovado.
    await expect(
      instanciaA.releaseExpiredLease(
        { sessionId: SESSION, activityId: ACTIVITY, studentId: STUDENT },
        { ownerId: TEACHER_A.jti, leaseExpiraEm: leaseAntigo },
      ),
    ).resolves.toBeNull();

    agora = leaseAntigo + CODE_DRAFT_LEASE_MS;
    await expect(instanciaB.sweepExpiredLeases()).resolves.toBe(0);
    expect(await readDraft(redis)).toMatchObject({
      editor: "teacher",
      assumidoPor: TEACHER_A.jti,
      leaseExpiraEm: null,
      revisao: 1,
    });
    expect(emit).not.toHaveBeenCalled();
  });

  it("chave do rascunho expirada limpa o índice sem emitir evento", async () => {
    const emit = vi.fn();
    const instanciaA = createService({
      redis,
      now,
      agendar: lostTimer(),
      broadcaster: { emitChanged: emit },
    });
    const instanciaB = createService({
      redis,
      now,
      broadcaster: { emitChanged: emit },
    });

    await assume(instanciaA);
    const quedaEm = agora;
    await disconnectTeacher(instanciaA);
    expect(leaseMembers(redis)).toHaveLength(1);

    redis.strings.delete(draftKey());
    agora = quedaEm + CODE_DRAFT_LEASE_MS;

    await expect(instanciaB.sweepExpiredLeases()).resolves.toBe(0);
    expect(leaseMembers(redis)).toHaveLength(0);
    expect(emit).not.toHaveBeenCalled();
  });

  it("aluno edita depois do prazo e recebe code:draft:changed da liberação", async () => {
    const emit = vi.fn();
    const instancia = createService({
      redis,
      now,
      agendar: lostTimer(),
      broadcaster: { emitChanged: emit },
    });

    await assume(instancia);
    const quedaEm = agora;
    await disconnectTeacher(instancia);
    agora = quedaEm + CODE_DRAFT_LEASE_MS + 1;

    const editado = await instancia.applyCommand({
      sessionId: SESSION,
      activityId: ACTIVITY,
      user: STUDENT_A,
      requestedStudentId: STUDENT,
      comando: { tipo: "editar", revisao: 1, codigo: "aluno editou" },
    });

    expect(editado.documento).toMatchObject({
      editor: "student",
      assumidoPor: null,
      codigo: "aluno editou",
      revisao: 3,
    });
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({
        documento: expect.objectContaining({
          editor: "student",
          revisao: 2,
          codigo: "print('oi')",
        }),
      }),
    );
  });

  it("devolução manual remove a reserva do índice antes do vencimento", async () => {
    const emit = vi.fn();
    const instancia = createService({
      redis,
      now,
      agendar: lostTimer(),
      broadcaster: { emitChanged: emit },
    });

    await assume(instancia);
    const quedaEm = agora;
    await disconnectTeacher(instancia);
    expect(leaseMembers(redis)).toHaveLength(1);

    agora = quedaEm + 1_000;
    const devolvido = await instancia.releaseSelection({
      sessionId: SESSION,
      activityId: ACTIVITY,
      user: TEACHER_A,
      requestedStudentId: STUDENT,
    });

    expect(devolvido).toMatchObject({
      editor: "student",
      assumidoPor: null,
      leaseExpiraEm: null,
      revisao: 2,
    });
    expect(leaseMembers(redis)).toHaveLength(0);

    agora = quedaEm + CODE_DRAFT_LEASE_MS + 1;
    await expect(instancia.sweepExpiredLeases()).resolves.toBe(0);
    expect(emit).toHaveBeenCalledTimes(1);
  });

  it("atividade encerrada não impede a limpeza do índice", async () => {
    const instancia = createService({
      redis,
      now,
      agendar: lostTimer(),
      broadcaster: { emitChanged: vi.fn() },
    });

    await assume(instancia);
    const quedaEm = agora;
    await disconnectTeacher(instancia);

    // A atividade acabou de ser encerrada enquanto o lease estava pendente.
    seedActivity(redis, { status: "ended" });
    agora = quedaEm + CODE_DRAFT_LEASE_MS;

    await expect(instancia.sweepExpiredLeases()).resolves.toBe(1);
    expect(leaseMembers(redis)).toHaveLength(0);
    expect(await readDraft(redis)).toMatchObject({
      editor: "student",
      revisao: 2,
    });
  });

  it("worker inicia uma única vez, varre no boot e para no shutdown", async () => {
    const intervalar = vi.fn(() => ({ unref: vi.fn() }));
    const cancelarIntervalo = vi.fn();
    const service = new CodeDraftService({
      redis,
      now,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
      intervalar,
      cancelarIntervalo,
    });
    const sweep = vi.spyOn(service, "sweepExpiredLeases").mockResolvedValue(0);

    service.startLeaseWorker({ intervalMs: 250 });
    expect(intervalar).toHaveBeenCalledWith(expect.any(Function), 250);
    expect(sweep).toHaveBeenCalledTimes(1);

    service.startLeaseWorker();
    expect(intervalar).toHaveBeenCalledTimes(1);

    service.stopLeaseWorker();
    expect(cancelarIntervalo).toHaveBeenCalledTimes(1);

    service.startLeaseWorker();
    expect(intervalar).toHaveBeenCalledTimes(2);
    service.stopLeaseWorker();
  });

  it("codifica identificadores no membro do índice", () => {
    const repo = new RedisCodeDraftRepository({ redis });
    const identity = {
      sessionId: "S:1",
      activityId: "A:1",
      studentId: "aluno:%:1",
    };

    const membro = repo.membroLease(identity, 123);
    expect(membro).not.toContain("S:1");
    expect(repo.lerMembroLease(membro)).toEqual({
      member: membro,
      identity,
      leaseExpiraEm: 123,
    });
    expect(repo.lerMembroLease("lixo")).toBeNull();
  });
});
