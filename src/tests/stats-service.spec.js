import { describe, it, expect, beforeEach } from "vitest";
import { FakeRedis } from "./fixtures/fakeRedis.js";
import {
  StatsService,
  EVENTOS,
  JANELA_DIAS,
  RETENCAO_DIAS,
} from "../services/statsService.js";

/**
 * Redis de mentira, em memória, cobrindo só o que o StatsService usa.
 *
 * O esboço é implementado como um Set exato (e não como HyperLogLog de
 * verdade): o serviço não depende do comportamento probabilístico, e o Set
 * deixa o teste determinístico.
 */
const criarServico = (data) => {
  const redis = new FakeRedis();
  return {
    redis,
    servico: new StatsService({ redis, agora: () => new Date(data) }),
  };
};

describe("StatsService", () => {
  let redis;
  let servico;

  beforeEach(() => {
    ({ redis, servico } = criarServico("2026-09-12T10:00:00.000Z"));
  });

  it("conta eventos por dia e mantém o acumulado", async () => {
    await servico.registrar({ evento: EVENTOS.HOME_VIEW });
    await servico.registrar({ evento: EVENTOS.HOME_VIEW });

    expect(await redis.get("stats:c:home_view:2026-09-12")).toBe("2");
    expect(await redis.get("stats:t:home_view")).toBe("2");
  });

  it("conta o formato do arquivo importado separadamente", async () => {
    await servico.registrar({ evento: EVENTOS.IMPORT, formato: "tex" });
    await servico.registrar({ evento: EVENTOS.IMPORT, formato: "pptx" });

    expect(await redis.get("stats:f:tex:2026-09-12")).toBe("1");
    expect(await redis.get("stats:f:pptx:2026-09-12")).toBe("1");
    expect(await redis.get("stats:tf:tex")).toBe("1");
  });

  it("não conta duas vezes a mesma chave única", async () => {
    const primeira = await servico.registrar({
      evento: EVENTOS.CLASS_DELIVERED,
      chaveUnica: "sessao-abc",
    });
    const repetida = await servico.registrar({
      evento: EVENTOS.CLASS_DELIVERED,
      chaveUnica: "sessao-abc",
    });

    expect(primeira.contabilizado).toBe(true);
    expect(repetida.contabilizado).toBe(false);
    expect(await redis.get("stats:c:class_delivered:2026-09-12")).toBe("1");
  });

  it("conta cada professor uma vez na janela, mesmo em dias diferentes", async () => {
    await servico.registrar({
      evento: EVENTOS.SESSION_OPEN,
      ip: "200.10.10.10",
      userAgent: "Firefox",
    });

    // Mesmo professor, três dias depois, ainda na mesma janela.
    const outroDia = criarServico("2026-09-15T10:00:00.000Z");
    outroDia.redis.dados = redis.dados;
    outroDia.redis.esbocos = redis.esbocos;
    await outroDia.servico.registrar({
      evento: EVENTOS.SESSION_OPEN,
      ip: "200.10.10.10",
      userAgent: "Firefox",
    });

    const resumo = await servico.resumo();
    expect(resumo.periodo.professoresAtivos).toBe(1);
  });

  it("conta professores diferentes como pessoas diferentes", async () => {
    await servico.registrar({
      evento: EVENTOS.SESSION_OPEN,
      ip: "200.10.10.10",
      userAgent: "Firefox",
    });
    await servico.registrar({
      evento: EVENTOS.SESSION_OPEN,
      ip: "200.10.10.11",
      userAgent: "Firefox",
    });

    const resumo = await servico.resumo();
    expect(resumo.periodo.professoresAtivos).toBe(2);
  });

  it("usa esboços separados para janelas diferentes", async () => {
    await servico.registrar({
      evento: EVENTOS.SESSION_OPEN,
      ip: "200.10.10.10",
      userAgent: "Firefox",
    });

    // 100 dias depois cai em outra janela de 90 dias.
    const outraJanela = criarServico("2026-12-21T10:00:00.000Z");
    outraJanela.redis.dados = redis.dados;
    outraJanela.redis.esbocos = redis.esbocos;
    await outraJanela.servico.registrar({
      evento: EVENTOS.SESSION_OPEN,
      ip: "200.10.10.10",
      userAgent: "Firefox",
    });

    const chavesEsboco = [...redis.esbocos.keys()];
    expect(chavesEsboco).toHaveLength(2);
    expect(outraJanela.redis.esbocos.get(chavesEsboco[0]).size).toBe(1);
  });

  it("destrói o sal quando a janela termina", async () => {
    await servico.registrar({
      evento: EVENTOS.SESSION_OPEN,
      ip: "200.10.10.10",
      userAgent: "Firefox",
    });

    const chaveSal = redis
      .chaves()
      .find((chave) => chave.startsWith("stats:salt:"));
    // A janela que contém 2026-09-12 vai de 2026-06-30 a 2026-09-28.
    expect(chaveSal).toBe("stats:salt:2026-06-30");

    const { expiraEm } = redis.dados.get(chaveSal);
    expect(expiraEm).toBe(Date.UTC(2026, 8, 28) / 1000);
  });

  it("não grava IP, user-agent nem identificador de navegador", async () => {
    await servico.registrar({
      evento: EVENTOS.SESSION_OPEN,
      ip: "200.10.10.10",
      userAgent: "Mozilla/5.0 (X11; Linux) Firefox/130",
    });
    await servico.registrar({ evento: EVENTOS.IMPORT, formato: "tex" });

    const conteudo = redis.todoOConteudo();
    expect(conteudo).not.toContain("200.10.10.10");
    expect(conteudo).not.toContain("Firefox");
    expect(conteudo).not.toContain("Mozilla");
  });

  it("mantém os contadores diários com prazo de validade", async () => {
    await servico.registrar({ evento: EVENTOS.HOME_VIEW });

    const chave = "stats:c:home_view:2026-09-12";
    const esperado =
      Math.floor(Date.parse("2026-09-12T10:00:00.000Z") / 1000) +
      RETENCAO_DIAS.contadores * 86400;
    expect(redis.dados.get(chave).expiraEm).toBe(esperado);
  });

  it("devolve o resumo no formato que a página pública consome", async () => {
    await servico.registrar({ evento: EVENTOS.BUILD });
    await servico.registrar({ evento: EVENTOS.STUDENT_JOIN });
    await servico.registrar({
      evento: EVENTOS.CLASS_DELIVERED,
      chaveUnica: "sessao-1",
    });
    await servico.registrar({ evento: EVENTOS.IMPORT, formato: "tex" });
    await servico.registrar({ evento: EVENTOS.IMPORT, formato: "pptx" });
    await servico.registrar({
      evento: EVENTOS.SESSION_OPEN,
      ip: "200.10.10.10",
      userAgent: "Firefox",
    });

    const resumo = await servico.resumo();

    expect(resumo.janela.dias).toBe(JANELA_DIAS);
    expect(resumo.periodo.aulasEntregues).toBe(1);
    expect(resumo.periodo.alunosEmAula).toBe(1);
    expect(resumo.periodo.slidesCriados).toBe(1);
    expect(resumo.periodo.professoresAtivos).toBe(1);
    expect(resumo.total.aulasEntregues).toBe(1);
    expect(resumo.semanas).toHaveLength(13);
    expect(resumo.semanas.at(-1).aulasEntregues).toBe(1);

    const tex = resumo.formatos.find((item) => item.formato === "tex");
    const pptx = resumo.formatos.find((item) => item.formato === "pptx");
    expect(tex.participacao).toBeCloseTo(0.5);
    expect(pptx.participacao).toBeCloseTo(0.5);

    const somaParticipacoes = resumo.formatos.reduce(
      (total, item) => total + item.participacao,
      0,
    );
    expect(somaParticipacoes).toBeCloseTo(1);
  });

  it("devolve zeros em vez de quebrar quando não há nada gravado", async () => {
    const resumo = await servico.resumo();

    expect(resumo.periodo.aulasEntregues).toBe(0);
    expect(resumo.periodo.professoresAtivos).toBe(0);
    expect(resumo.total.alunosEmAula).toBe(0);
    expect(resumo.semanas).toHaveLength(13);
  });
});
