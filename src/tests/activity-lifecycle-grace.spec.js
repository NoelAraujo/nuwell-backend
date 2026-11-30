import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ActivityLifecycleHandler,
  TEACHER_RECONNECT_GRACE_MS,
} from "../services/websocket/activityLifecycleHandler.js";
import { FakeRedis } from "./fixtures/fakeRedis.js";

/**
 * Queda do socket do professor: a atividade só é encerrada se ele não voltar
 * dentro da janela, e só a queda mais recente decide.
 */

const SESSAO = "AULA-1";
const CHAVE_ATIVA = `live-activity:session:${SESSAO}:active`;

function criarAmbiente() {
  const redis = new FakeRedis();
  let professorPresente = false;
  const handler = new ActivityLifecycleHandler({
    redisClient: redis,
    presenceManager: { hasActiveTeacher: async () => professorPresente },
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    reconnectGraceMs: TEACHER_RECONNECT_GRACE_MS,
  });
  const emit = vi.fn();
  const io = { to: () => ({ emit }) };
  const cair = () =>
    handler.scheduleTeacherDisconnectCleanup({
      sessionId: SESSAO,
      io,
      room: `session:${SESSAO}`,
    });
  return {
    redis,
    cair,
    voltar: () => (professorPresente = true),
    sair: () => (professorPresente = false),
  };
}

async function iniciarQuiz(redis) {
  await redis.setEx(
    CHAVE_ATIVA,
    14400,
    JSON.stringify({ id: "quiz-1", status: "active", activityType: "quiz" }),
  );
}

describe("encerramento automático após queda do professor", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date("2026-09-12T10:00:00Z") });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("uma queda curta (reconexão em 3 s) não encerra a atividade", async () => {
    const { redis, cair, voltar } = criarAmbiente();
    await iniciarQuiz(redis);

    cair();
    await vi.advanceTimersByTimeAsync(3_000);
    voltar();
    await vi.advanceTimersByTimeAsync(TEACHER_RECONNECT_GRACE_MS);

    expect(await redis.get(CHAVE_ATIVA)).not.toBeNull();
  });

  it("encerra quando o professor não volta dentro da janela", async () => {
    const { redis, cair } = criarAmbiente();
    await iniciarQuiz(redis);

    cair();
    await vi.advanceTimersByTimeAsync(TEACHER_RECONNECT_GRACE_MS + 10);

    expect(await redis.get(CHAVE_ATIVA)).toBeNull();
  });

  it("uma queda anterior não encerra quando houve outra queda depois", async () => {
    const { redis, cair, voltar, sair } = criarAmbiente();
    await iniciarQuiz(redis);

    cair();
    await vi.advanceTimersByTimeAsync(5_000);
    voltar();
    await vi.advanceTimersByTimeAsync(TEACHER_RECONNECT_GRACE_MS - 10_000);
    sair();
    cair();
    // O timer da primeira queda dispara aqui, com o professor fora há só 5 s.
    await vi.advanceTimersByTimeAsync(6_000);

    expect(await redis.get(CHAVE_ATIVA)).not.toBeNull();
  });
});
