import { describe, it, expect, afterAll } from "vitest";
import { createClient } from "redis";
import { StatsService, EVENTOS } from "../services/statsService.js";

/**
 * Verificação contra um Redis de verdade.
 *
 * O teste do serviço usa um dublê com conjunto exato, então ele prova a lógica
 * mas não prova o comportamento real de PFADD/PFCOUNT/EXPIREAT — nem o erro de
 * ~0,8% que a página pública promete. Este arquivo fecha essa lacuna.
 *
 * Usa o banco 15 e limpa tudo antes e depois, para nunca encostar em dado de
 * aplicação. Sem Redis alcançável o arquivo aparece como PULADO, e não como
 * aprovado — um teste que não rodou não pode contar como prova.
 */

const URL_REDIS = process.env.REDIS_URL || "redis://127.0.0.1:6379";
const BANCO_DE_TESTE = 15;

const redis = createClient({
  url: URL_REDIS,
  database: BANCO_DE_TESTE,
  socket: { connectTimeout: 1500, reconnectStrategy: false },
});
redis.on("error", () => {});

let disponivel = false;
try {
  await redis.connect();
  await redis.flushDb();
  disponivel = true;
} catch {
  console.warn(
    `[stats] Redis indisponível em ${URL_REDIS} — o arquivo inteiro será pulado.`,
  );
}

const criarServicoEm = (dataISO) =>
  new StatsService({ redis, agora: () => new Date(dataISO) });

afterAll(async () => {
  if (!disponivel) return;
  await redis.flushDb();
  await redis.disconnect();
});

describe.skipIf(!disponivel)("StatsService em Redis real", () => {
  it("conta o mesmo professor uma única vez na janela, mesmo em dias diferentes", async () => {
    for (const dia of ["2026-08-01", "2026-08-20", "2026-09-10"]) {
      await criarServicoEm(`${dia}T10:00:00.000Z`).registrar({
        evento: EVENTOS.SESSION_OPEN,
        ip: "200.10.10.10",
        userAgent: "Mozilla/5.0 Firefox/130",
      });
    }

    const resumo = await criarServicoEm("2026-09-12T10:00:00.000Z").resumo();
    expect(resumo.periodo.professoresAtivos).toBe(1);
  });

  it("conta professores diferentes como pessoas diferentes", async () => {
    await redis.flushDb();
    const servico = criarServicoEm("2026-09-12T10:00:00.000Z");

    for (let i = 0; i < 25; i += 1) {
      await servico.registrar({
        evento: EVENTOS.SESSION_OPEN,
        ip: `200.10.10.${i}`,
        userAgent: "Firefox",
      });
    }

    const resumo = await servico.resumo();
    expect(resumo.periodo.professoresAtivos).toBe(25);
  });

  it("entrega o erro prometido pelo HyperLogLog do Redis", async () => {
    const TOTAL = 10_000;
    await redis.flushDb();

    const lote = redis.multi();
    for (let i = 0; i < TOTAL; i += 1) {
      lote.pfAdd("verificacao:hll", `visitante-${i}-${i * 7919}`);
    }
    await lote.exec();

    const estimado = Number(await redis.pfCount(["verificacao:hll"]));
    const erro = Math.abs(estimado - TOTAL) / TOTAL;

    console.log(
      `[stats] HyperLogLog real: ${TOTAL} distintos → ${estimado} estimados (erro ${(erro * 100).toFixed(2)}%)`,
    );
    expect(erro).toBeLessThan(0.02);
  });

  it("mantém o erro dentro do aceitável passando pelo serviço", async () => {
    const TOTAL = 500;
    await redis.flushDb();
    const servico = criarServicoEm("2026-09-12T10:00:00.000Z");

    for (let i = 0; i < TOTAL; i += 1) {
      await servico.registrar({
        evento: EVENTOS.SESSION_OPEN,
        ip: `198.51.100.${i % 250}.${i}`,
        userAgent: `Navegador/${i}`,
      });
    }

    const resumo = await servico.resumo();
    const erro = Math.abs(resumo.periodo.professoresAtivos - TOTAL) / TOTAL;
    expect(erro).toBeLessThan(0.05);
  });

  it("destrói o sal exatamente no fim da janela", async () => {
    await redis.flushDb();
    await criarServicoEm("2026-09-12T10:00:00.000Z").registrar({
      evento: EVENTOS.SESSION_OPEN,
      ip: "200.10.10.10",
      userAgent: "Firefox",
    });

    // A asserção é sobre o instante absoluto de expiração, não sobre o TTL.
    // TTL é relativo ao relógio do servidor Redis, e o "agora" do serviço aqui
    // é injetado (10:00) enquanto o do Redis é o relógio real — comparar os
    // dois mede a diferença entre os relógios, não o comportamento do serviço.
    const expiraEm = Number(await redis.pExpireTime("stats:salt:2026-06-30"));
    expect(expiraEm).toBe(Date.UTC(2026, 8, 28));

    const ttl = await redis.ttl("stats:salt:2026-06-30");
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(90 * 24 * 60 * 60);
  });

  it("dá prazo aos contadores diários e mantém o acumulado sem prazo", async () => {
    await redis.flushDb();
    await criarServicoEm("2026-09-12T10:00:00.000Z").registrar({
      evento: EVENTOS.HOME_VIEW,
    });

    expect(await redis.ttl("stats:c:home_view:2026-09-12")).toBeGreaterThan(0);
    expect(await redis.ttl("stats:t:home_view")).toBe(-1); // -1 = sem expiração
  });

  it("não deixa IP nem user-agent em nenhum byte do Redis", async () => {
    await redis.flushDb();
    const ip = "203.0.113.77";
    const userAgent = "Mozilla/5.0 (X11; Linux x86_64) Firefox/999.0";

    await criarServicoEm("2026-09-12T10:00:00.000Z").registrar({
      evento: EVENTOS.SESSION_OPEN,
      ip,
      userAgent,
    });

    const chaves = await redis.keys("*");
    expect(chaves.length).toBeGreaterThan(0);

    for (const chave of chaves) {
      // dump devolve a estrutura serializada: procura o texto em qualquer byte.
      const bytes = await redis.dump(chave);
      const texto = Buffer.from(bytes).toString("latin1");
      expect(texto).not.toContain(ip);
      expect(texto).not.toContain("Mozilla");
      expect(texto).not.toContain("Firefox");
      expect(chave).not.toContain(ip);
    }
  });

  it("trata esboço ausente como zero, sem erro", async () => {
    await redis.flushDb();
    const resumo = await criarServicoEm("2026-09-12T10:00:00.000Z").resumo();

    expect(resumo.periodo.professoresAtivos).toBe(0);
    expect(resumo.periodo.aulasEntregues).toBe(0);
  });

  it("separa esboços e sais entre janelas", async () => {
    await redis.flushDb();
    const perfil = { ip: "200.10.10.10", userAgent: "Firefox" };
    const evento = { evento: EVENTOS.SESSION_OPEN, ...perfil };

    await criarServicoEm("2026-09-12T10:00:00.000Z").registrar(evento);
    await criarServicoEm("2026-12-21T10:00:00.000Z").registrar(evento);

    const chaves = await redis.keys("stats:*");
    const sais = chaves.filter((c) => c.startsWith("stats:salt:")).sort();
    const esbocos = chaves.filter((c) => c.startsWith("stats:u:")).sort();

    expect(sais).toHaveLength(2);
    expect(esbocos).toHaveLength(2);
    expect(await redis.pfCount([esbocos[0]])).toBe(1);
    expect(await redis.pfCount([esbocos[1]])).toBe(1);
  });

  it("conta a aula entregue uma vez só pela chave única", async () => {
    await redis.flushDb();
    const servico = criarServicoEm("2026-09-12T10:00:00.000Z");
    const corpo = {
      evento: EVENTOS.CLASS_DELIVERED,
      chaveUnica: "sessao-real",
    };

    expect((await servico.registrar(corpo)).contabilizado).toBe(true);
    expect((await servico.registrar(corpo)).contabilizado).toBe(false);
    expect(await redis.get("stats:c:class_delivered:2026-09-12")).toBe("1");
  });
});
