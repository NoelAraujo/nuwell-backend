import { describe, it, expect } from "vitest";
import { StudentSessionService } from "../services/StudentSessionService.js";

function redisEmMemoria() {
  const chaves = new Map();
  const conjuntos = new Map();
  const conjunto = (k) =>
    conjuntos.get(k) ?? conjuntos.set(k, new Set()).get(k);
  return {
    get: async (k) => chaves.get(k) ?? null,
    setEx: async (k, _s, v) => void chaves.set(k, String(v)),
    incr: async (k) => {
      const n = Number(chaves.get(k) ?? 0) + 1;
      chaves.set(k, String(n));
      return n;
    },
    expire: async () => 1,
    sMembers: async (k) => [...conjunto(k)],
    sAdd: async (k, v) => (conjunto(k).has(v) ? 0 : (conjunto(k).add(v), 1)),
    sRem: async (k, v) => (conjunto(k).delete(v) ? 1 : 0),
    hGet: async () => null,
    zAdd: async () => 1,
  };
}

function criar() {
  const redis = redisEmMemoria();
  const servico = new StudentSessionService({ redis });
  const atividades = {
    createService: () => ({}),
  };
  return { redis, servico, atividades };
}

describe("nome de animal atribuído na entrada", () => {
  it("atribui um nome sem pedir dado pessoal e é idempotente", async () => {
    const { servico } = criar();
    const primeiro = await servico.assignAnimalName({
      sessionId: "S1",
      studentId: "a",
    });
    const segundo = await servico.assignAnimalName({
      sessionId: "S1",
      studentId: "a",
    });
    expect(primeiro.success).toBe(true);
    expect(primeiro.name).toMatch(/\S/);
    expect(segundo.name).toBe(primeiro.name);
  });

  it("não repete nome entre alunos da mesma sessão", async () => {
    const { servico } = criar();
    const nomes = new Set();
    for (let i = 0; i < 60; i += 1) {
      const { name } = await servico.assignAnimalName({
        sessionId: "S1",
        studentId: `aluno-${i}`,
      });
      nomes.add(name);
    }
    expect(nomes.size).toBe(60);
  });

  it("trocar o nome libera o animal antigo e reserva o novo", async () => {
    const { redis, servico, atividades } = criar();
    const { name } = await servico.assignAnimalName({
      sessionId: "S1",
      studentId: "a",
    });
    await servico.renameStudent({
      sessionId: "S1",
      studentId: "a",
      name: "Apelido",
      activityRegistry: atividades,
    });
    const emUso = await redis.sMembers("session:S1:student-names");
    expect(emUso).toEqual(["Apelido"]);
    expect(emUso).not.toContain(name);
    const depois = await servico.assignAnimalName({
      sessionId: "S1",
      studentId: "a",
    });
    expect(depois.name).toBe("Apelido");
  });
});
