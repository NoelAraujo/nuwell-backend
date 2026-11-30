import { z } from "zod";

/**
 * Tipos e utilitários base (Gate D) de validação e modelagem Zod.
 * Reutilizados através do sistema.
 */

export const tokenId = z
  .string()
  .uuid()
  .describe("A UUID string unique token identifier");
export const userId = z
  .string()
  .uuid()
  .describe("A UUID string representing a teacher or student");
export const sessionId = z
  .string()
  .uuid()
  .describe("A UUID string unique session room identifier");
export const timestamp = z
  .date()
  .or(z.string().datetime())
  .describe("ISO-8601 Timestamp");

/**
 * Objeto genérico para respostas vazias (success)
 */
export const successResponse = z.object({
  success: z.boolean(),
  requestId: z.string().uuid(),
  data: z.any().optional(),
});
