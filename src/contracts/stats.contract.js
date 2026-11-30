import { z } from "zod";

/**
 * Contrato do resumo público de métricas (`GET /api/stats`).
 *
 * Espelha o retorno real de `StatsService.resumo()` no backend.
 */

export const FormatoStatsSchema = z.object({
  formato: z.string(),
  periodo: z.number(),
  total: z.number(),
  participacao: z.number(),
});

export const FormatosStatsSchema = z.array(FormatoStatsSchema);

export const SemanaStatsSchema = z.array(
  z.object({
    inicio: z.string(),
    aulasEntregues: z.number(),
  }),
);

export const ResumoStatsSchema = z.object({
  atualizadoEm: z.string(),
  janela: z.object({
    dias: z.number(),
    inicio: z.string(),
    fim: z.string(),
  }),
  periodo: z.object({
    aulasEntregues: z.number(),
    alunosEmAula: z.number(),
    professoresAtivos: z.number(),
    slidesCriados: z.number(),
    visitasHome: z.number(),
    visitasDocs: z.number(),
    importacoes: z.number(),
    sessoesAbertas: z.number(),
    doacoesAbertas: z.number(),
    convitesCopiados: z.number(),
    cliquesDoAluno: z.number(),
  }),
  total: z.object({
    aulasEntregues: z.number(),
    alunosEmAula: z.number(),
    slidesCriados: z.number(),
    importacoes: z.number(),
  }),
  janelaAnterior: z.object({
    professoresAtivos: z.number(),
  }),
  semanas: SemanaStatsSchema,
  formatos: FormatosStatsSchema,
  retencao: z.object({
    janelaDias: z.number(),
    contadoresDias: z.number(),
    esbocosDias: z.number(),
  }),
});
