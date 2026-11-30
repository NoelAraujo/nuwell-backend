/**
 * Structured parser diagnostics — replaces string-fragile errors caught
 * downstream. Each diagnostic carries:
 *   - code:    stable identifier (used in tests; never rename silently)
 *   - line, col: 1-indexed location in the source
 *   - severity: drives UI surfacing (info | warning | error)
 *   - hint:    one-line actionable message; rendered in editor tooltips
 *
 * Catalog of codes (extended over time in docs/PARSER_DIAGNOSTICS.md):
 *   E_LATEX_BRACE_UNBALANCED  - findMatchingBrace retornou -1
 *   E_LATEX_UNKNOWN_ENV        - \begin{foo} sem handler
 *   E_LATEX_MATH_TOKEN_LOST    - @@MATH_n@@ ficou no output
 *   E_OMML_UNSUPPORTED_TAG     - OMML element nao mapeado
 *   E_CITE_UNRESOLVED          - \cite{X} sem entrada no .bib
 *
 * The schema is added to the existing NormalizedParserOutputSchema
 * (parser-output.contract.js) but is also exported here for parser
 * modules that want to construct ad-hoc diagnostics.
 */
import { z } from "zod";

// Espelha exatamente o enum de `NormalizedParserOutputSchema.diagnostics[].severity`
// em src/contracts/parser-output.contract.js. Não acrescentar valor aqui sem
// acrescentar lá primeiro: `emit()` aceitaria um diagnostic que o contrato
// canônico rejeita, e a falha só apareceria no ParserValidationService.
export const DiagnosticSeverity = ["info", "warning", "error"];

export const ParseDiagnosticSchema = z.object({
  code: z
    .string()
    .regex(
      /^E_[A-Z0-9_]+$/,
      "code must be stable, e.g. E_LATEX_BRACE_UNBALANCED",
    ),
  severity: z.enum(DiagnosticSeverity),
  message: z.string().min(1),
  hint: z.string().optional(),
  line: z.number().int().positive().optional(),
  col: z.number().int().positive().optional(),
  sourceStart: z.number().int().nonnegative().optional(),
  sourceEnd: z.number().int().nonnegative().optional(),
});

/**
 * Convenience factory used inside parser files.
 *
 * @param {Array<{diagnostics?: Array<unknown>}>} [ctx] mutable context
 *   that receives the new diagnostic. Falls back to a no-op array if
 *   omitted (caller does not collect diagnostics).
 * @param {object} partial fields for the diagnostic; validated against
 *   ParseDiagnosticSchema before insertion.
 * @returns {object} the validated diagnostic (ready to be appended).
 * @throws {import('zod').ZodError} if `partial` does not match the schema.
 */
export function emit(ctx, partial) {
  const diag = ParseDiagnosticSchema.parse(partial);
  if (ctx) {
    ctx.diagnostics ??= [];
    ctx.diagnostics.push(diag);
  }
  return diag;
}
