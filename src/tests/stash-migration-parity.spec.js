/**
 * Testes de paridade das migrações para `Stash` (parser-v2, Etapas 2-8).
 *
 * Cada caso aqui reproduz um comportamento que a implementação original tinha
 * e que a primeira versão da migração perdeu. Todos foram verificados contra
 * `main` antes de virar teste — a expectativa é o comportamento de `main`,
 * não uma invenção nova.
 */
import { describe, expect, it } from "vitest";
import { restoreRevealFigureDirectiveTokens } from "../parsers/formats/reveal-html/figure-directive.js";
import { emit, DiagnosticSeverity } from "../parsers/shared/diagnostics.js";
import { NormalizedParserOutputSchema } from "../contracts/parser-output.contract.js";

describe("paridade: restoreRevealFigureDirectiveTokens", () => {
  it("remove marcador órfão em vez de deixá-lo vazar para o slide", () => {
    // main: "a  b" — o índice fora de faixa virava string vazia.
    expect(
      restoreRevealFigureDirectiveTokens("a @@REVEALFIGURE_7@@ b", ["x"]),
    ).toBe("a  b");
  });

  it("cerca a diretiva com linhas em branco quando recebe string[]", () => {
    // Sem o \n\n o markdown trata a diretiva como texto inline, não como bloco.
    expect(
      restoreRevealFigureDirectiveTokens("a @@REVEALFIGURE_0@@ b", [
        ":::figure{q}:::",
      ]),
    ).toBe("a \n\n:::figure{q}:::\n\n b");
  });

  it("aceita também os thunks produzidos por replaceRevealFigureBlocksWithTokens", () => {
    expect(
      restoreRevealFigureDirectiveTokens("a @@REVEALFIGURE_0@@ b", [
        () => "\n\n:::figure{q}:::\n\n",
      ]),
    ).toBe("a \n\n:::figure{q}:::\n\n b");
  });

  it("trata diretiva vazia como remoção do marcador", () => {
    expect(
      restoreRevealFigureDirectiveTokens("a @@REVEALFIGURE_0@@ b", [""]),
    ).toBe("a  b");
  });
});

describe("paridade: severidade de diagnostic", () => {
  it("DiagnosticSeverity espelha exatamente o enum do contrato canônico", () => {
    // Se divergir, emit() aceita um diagnostic que o ParserValidationService
    // rejeita depois — falha longe da origem.
    expect(DiagnosticSeverity).toEqual(["info", "warning", "error"]);
  });

  it.each(DiagnosticSeverity)(
    "severidade '%s' passa em emit() E no contrato",
    (severity) => {
      const ctx = {};
      expect(() =>
        emit(ctx, { code: "E_X", severity, message: "boom" }),
      ).not.toThrow();

      const output = {
        parserType: "beamer",
        slides: [
          { type: "markdown", title: "t", filename: "f.md", content: "c" },
        ],
        assets: [],
        diagnostics: [{ code: "E_X", severity, message: "boom" }],
      };
      const parsed = NormalizedParserOutputSchema.safeParse(output);
      const diagnosticIssue = parsed.success
        ? undefined
        : parsed.error.issues.find((issue) => issue.path[0] === "diagnostics");
      expect(diagnosticIssue).toBeUndefined();
    },
  );

  it("rejeita uma severidade fora do enum em vez de deixar passar", () => {
    expect(() =>
      emit({}, { code: "E_X", severity: "fatal", message: "boom" }),
    ).toThrow();
  });
});
