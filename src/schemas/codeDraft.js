import { z } from "zod";

/**
 * O limite é o mesmo de `codeDraftDocument.js`: 16.384 unidades UTF-16.
 * A validação fica também na borda HTTP para devolver `E_VALIDATION` sem
 * gravar nada; o serviço de domínio continua sendo a autoridade final.
 */
export const CODE_DRAFT_MAX_LENGTH = 16_384;

const DraftIdSchema = z.string().trim().min(1).max(120);

const OptionalStudentIdSchema = z.preprocess(
  (value) =>
    typeof value === "string" && value.trim() === "" ? undefined : value,
  DraftIdSchema.optional(),
);

export const CodeDraftQuerySchema = z
  .object({
    activityId: DraftIdSchema,
    studentId: OptionalStudentIdSchema,
  })
  .describe("Query de GET /api/code-activity/:sessionId/draft.");

export const CodeDraftCommandSchema = z
  .object({
    tipo: z.enum(["editar", "assumir", "devolver", "entregar"]),
    revisao: z.number().int().min(0),
    codigo: z.string().max(CODE_DRAFT_MAX_LENGTH).optional(),
  })
  .superRefine((comando, ctx) => {
    if (comando.tipo === "editar" && typeof comando.codigo !== "string") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "codigo e obrigatorio para o comando editar",
        path: ["codigo"],
      });
    }
  })
  .describe("Comando aplicado ao documento de rascunho.");

export const CodeDraftPatchSchema = z
  .object({
    activityId: DraftIdSchema,
    studentId: OptionalStudentIdSchema,
    comando: CodeDraftCommandSchema,
  })
  .describe("Corpo de PATCH /api/code-activity/:sessionId/draft.");
