import { describe, it, expect, beforeEach } from "vitest";
import { FakeRedis } from "./fixtures/fakeRedis.js";
import { StatsService, EVENTOS } from "../services/statsService.js";
import {
  ResumoStatsSchema,
  FormatosStatsSchema,
  SemanaStatsSchema,
} from "../contracts/stats.contract.js";

/**
 * Prova do contrato Zod de stats contra o payload real de StatsService.resumo().
 *
 * Utiliza o dublê de Redis (FakeRedis) para exercitar o serviço determiniscamente
 * e garantir que o schema Zod valida rigorosamente o retorno real do backend.
 */
describe("stats.contract", () => {
  let redis;
  let servico;

  beforeEach(() => {
    redis = new FakeRedis();
    servico = new StatsService({
      redis,
      agora: () => new Date("2026-09-12T10:00:00.000Z"),
    });
  });

  it("valida o payload de resumo() com o Redis vazio (zeros e defaults)", async () => {
    const payload = await servico.resumo();

    const parsed = ResumoStatsSchema.parse(payload);
    expect(parsed).toBeDefined();
    expect(parsed.periodo.aulasEntregues).toBe(0);
    expect(parsed.periodo.professoresAtivos).toBe(0);
    expect(parsed.periodo.convitesCopiados).toBe(0);
    expect(parsed.periodo.cliquesDoAluno).toBe(0);
    expect(parsed.total.aulasEntregues).toBe(0);
    expect(parsed.semanas).toHaveLength(13);
    expect(parsed.formatos.length).toBeGreaterThan(0);
    expect(FormatosStatsSchema.parse(payload.formatos)).toEqual(
      payload.formatos,
    );
    expect(SemanaStatsSchema.parse(payload.semanas)).toEqual(payload.semanas);
  });

  it("valida o payload de resumo() com métricas registradas em todos os contadores", async () => {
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
    await servico.registrar({ evento: EVENTOS.HOME_VIEW });
    await servico.registrar({ evento: EVENTOS.DOCS_VIEW });
    await servico.registrar({ evento: EVENTOS.DONATION_OPEN });
    await servico.registrar({ evento: EVENTOS.INVITE_COPIED });
    await servico.registrar({ evento: EVENTOS.STUDENT_CTA_CLICK });

    const payload = await servico.resumo();

    const parsed = ResumoStatsSchema.parse(payload);
    expect(parsed.periodo.aulasEntregues).toBe(1);
    expect(parsed.periodo.alunosEmAula).toBe(1);
    expect(parsed.periodo.slidesCriados).toBe(1);
    expect(parsed.periodo.visitasHome).toBe(1);
    expect(parsed.periodo.visitasDocs).toBe(1);
    expect(parsed.periodo.importacoes).toBe(2);
    expect(parsed.periodo.sessoesAbertas).toBe(1);
    expect(parsed.periodo.doacoesAbertas).toBe(1);
    expect(parsed.periodo.convitesCopiados).toBe(1);
    expect(parsed.periodo.cliquesDoAluno).toBe(1);
    expect(parsed.periodo.professoresAtivos).toBe(1);

    expect(FormatosStatsSchema.parse(payload.formatos)).toHaveLength(
      payload.formatos.length,
    );
    expect(SemanaStatsSchema.parse(payload.semanas)).toHaveLength(13);
  });

  it("valida o payload de resumo() com período customizado de dias", async () => {
    const payload = await servico.resumo({ dias: 30 });

    const parsed = ResumoStatsSchema.parse(payload);
    expect(parsed.janela.dias).toBe(30);
  });

  it("rejeita payloads inválidos que violam o contrato", () => {
    const payloadInvalido = {
      atualizadoEm: "2026-09-12T10:00:00.000Z",
      // janela ausente
      periodo: {
        aulasEntregues: "nao-e-numero",
      },
    };

    const resultado = ResumoStatsSchema.safeParse(payloadInvalido);
    expect(resultado.success).toBe(false);
  });
});
