import { describe, it, expect, beforeEach } from "vitest";
import { createHash } from "crypto";
import { AuthController } from "../controllers/AuthController.js";
import { StatsService, EVENTOS } from "../services/statsService.js";
import { FakeRedis } from "./fixtures/fakeRedis.js";

/**
 * A "aula entregue" é contada no AuthController, no instante em que um aluno
 * recebe o token de entrada. O que estes testes travam:
 *
 * - conta uma vez por sessão, não uma vez por aluno;
 * - conta pelo papel RESOLVIDO, e não pelo papel pedido;
 * - nunca deixa a métrica derrubar a emissão do token.
 */

const DIA = "2026-09-12";
const HASH = (valor) => createHash("sha256").update(valor).digest("hex");

const tokenServiceFalso = {
  createCapabilityToken: () => "token.falso",
  verifyTokenSignature: () => ({ jti: "jti-falso" }),
};

const criarAmbiente = () => {
  const redis = new FakeRedis();
  const statsService = new StatsService({
    redis,
    agora: () => new Date(`${DIA}T10:00:00.000Z`),
  });
  const container = {
    getRedis: () => redis,
    getStatsService: () => statsService,
    getTokenService: () => tokenServiceFalso,
  };
  return { redis, container };
};

const entrar = async (container, body) => {
  const req = { body, container, id: "req-teste" };
  const res = {
    statusCode: null,
    status(codigo) {
      this.statusCode = codigo;
      return this;
    },
    json() {
      return this;
    },
  };
  let erro = null;
  await AuthController.issueCapabilityToken(req, res, (e) => {
    erro = e;
  });
  // O registro da métrica é fire-and-forget: dá um tempo para ele terminar.
  await new Promise((resolve) => setTimeout(resolve, 20));
  return { statusCode: res.statusCode, erro };
};

const contarAulasEntregues = (redis) =>
  redis.get(`stats:c:${EVENTOS.CLASS_DELIVERED}:${DIA}`);

describe("aula entregue contada na entrada do aluno", () => {
  let redis;
  let container;

  beforeEach(() => {
    ({ redis, container } = criarAmbiente());
  });

  it("conta uma vez quando o primeiro aluno entra", async () => {
    await redis.set("session:AULA-1:owner", HASH("dono-1"));
    const { statusCode, erro } = await entrar(container, {
      role: "student",
      sessionId: "AULA-1",
      scope: "session",
    });

    expect(erro).toBeNull();
    expect(statusCode).toBe(200);
    expect(await contarAulasEntregues(redis)).toBe("1");
  });

  it("não conta de novo quando o segundo aluno entra na mesma aula", async () => {
    await redis.set("session:AULA-1:owner", HASH("dono-1"));
    await entrar(container, {
      role: "student",
      sessionId: "AULA-1",
      scope: "session",
    });
    await entrar(container, {
      role: "student",
      sessionId: "AULA-1",
      scope: "session",
    });
    await entrar(container, {
      role: "student",
      sessionId: "AULA-1",
      scope: "session",
    });

    expect(await contarAulasEntregues(redis)).toBe("1");
  });

  it("conta aulas diferentes separadamente", async () => {
    await redis.set("session:AULA-1:owner", HASH("dono-1"));
    await redis.set("session:AULA-2:owner", HASH("dono-2"));
    await entrar(container, {
      role: "student",
      sessionId: "AULA-1",
      scope: "session",
    });
    await entrar(container, {
      role: "student",
      sessionId: "AULA-2",
      scope: "session",
    });

    expect(await contarAulasEntregues(redis)).toBe("2");
  });

  it("não conta quando quem entra é o professor", async () => {
    const { statusCode } = await entrar(container, {
      role: "teacher",
      sessionId: "AULA-1",
      scope: "session",
      professorName: "Noel",
    });

    expect(statusCode).toBe(200);
    expect(await contarAulasEntregues(redis)).toBeNull();
  });

  it("conta pelo papel resolvido: professor sem o segredo de posse vira aluno", async () => {
    // Sessão que já tem dono: um pedido de professor sem o segredo é rebaixado.
    await redis.set(`session:AULA-1:owner`, HASH("segredo-do-dono"));

    const { statusCode } = await entrar(container, {
      role: "teacher",
      sessionId: "AULA-1",
      scope: "session",
      professorName: "Impostor",
    });

    expect(statusCode).toBe(200);
    expect(await contarAulasEntregues(redis)).toBe("1");
  });

  it("não conta nada quando o token falha ao ser emitido", async () => {
    const containerQuebrado = {
      ...container,
      getTokenService: () => ({
        createCapabilityToken: () => {
          throw new Error("token service fora do ar");
        },
        verifyTokenSignature: () => ({ jti: "x" }),
      }),
    };

    const { erro } = await entrar(containerQuebrado, {
      role: "student",
      sessionId: "AULA-9",
      scope: "session",
    });

    expect(erro).toBeInstanceOf(Error);
    expect(await contarAulasEntregues(redis)).toBeNull();
  });

  it("não quebra a entrada do aluno quando a métrica falha", async () => {
    await redis.set("session:AULA-3:owner", HASH("dono-3"));
    const containerSemMetrica = {
      ...container,
      getStatsService: () => ({
        registrar: () => Promise.reject(new Error("redis de métrica fora")),
      }),
    };

    const { statusCode, erro } = await entrar(containerSemMetrica, {
      role: "student",
      sessionId: "AULA-3",
      scope: "session",
    });

    expect(erro).toBeNull();
    expect(statusCode).toBe(200);
  });

  it("rejeita aluno em código inventado sem criar sessão nem contar aula entregue", async () => {
    const { statusCode, erro } = await entrar(container, {
      role: "student",
      sessionId: "INVENTADO99",
      scope: "session",
    });

    expect(statusCode).toBeNull();
    expect(erro?.status).toBe(404);
    expect(erro?.code).toBe("E_SESSION_NOT_FOUND");
    expect(await redis.get("session:INVENTADO99")).toBeNull();
    expect(await contarAulasEntregues(redis)).toBeNull();
  });
});
