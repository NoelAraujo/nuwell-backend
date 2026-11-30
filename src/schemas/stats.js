import { z } from "zod";
import {
  LISTA_EVENTOS,
  LISTA_FORMATOS,
  JANELA_DIAS,
} from "../services/statsService.js";

/**
 * Contrato dos eventos de métrica.
 *
 * A lista de eventos e de formatos vem do próprio serviço de domínio, então
 * não existe uma segunda lista para sair de sincronia com a primeira.
 */
export const trackEventSchema = z.object({
  event: z.enum(LISTA_EVENTOS),
  format: z.enum(LISTA_FORMATOS).optional(),
  /**
   * Chave de idempotência (ex.: id da sessão). Quando enviada, o evento conta
   * uma única vez para aquela chave — evita somar de novo em retry.
   */
  dedupeKey: z.string().trim().min(1).max(128).optional(),
});

export const statsQuerySchema = z.object({
  days: z.coerce.number().int().min(7).max(JANELA_DIAS).default(JANELA_DIAS),
});
