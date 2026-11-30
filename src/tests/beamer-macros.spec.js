import { describe, expect, it } from "vitest";

import {
  expandMacros,
  extractMacros,
  resolveInputs,
} from "../parsers/formats/beamer/macros.js";

describe("Beamer macro helpers", () => {
  it("recursively resolves nested input directives through the resolver callback", () => {
    const source = ["Inicio", "\\input{chapter}", "Fim"].join("\n");
    const resolved = resolveInputs(source, null, (filename) => {
      if (filename === "chapter.tex")
        return ["Capitulo", "\\input{subsection}", ""].join("\n");
      if (filename === "subsection.tex") return "Secao";
      return "";
    });

    expect(resolved).toBe(
      ["Inicio", "Capitulo", "Secao", "", "Fim"].join("\n"),
    );
  });

  it("emits a missing-input placeholder when an input cannot be resolved", () => {
    const resolved = resolveInputs(
      "Antes\n\\input{missing}\nDepois",
      null,
      () => "",
    );

    expect(resolved).toContain("% Missing input: missing.tex");
    expect(resolved).toContain("Antes");
    expect(resolved).toContain("Depois");
  });

  it("extracts colors and macros with optional arguments and expands them", () => {
    const source = [
      "\\definecolor{brand}{RGB}{1,2,3}",
      "\\newcommand{\\callout}[2][Padrao]{#1 -- {#2}}",
      "\\renewcommand{\\hello}{Oi}",
    ].join("\n");

    const { macros, colors } = extractMacros(source);

    expect(colors).toEqual({
      brand: {
        model: "RGB",
        spec: "1,2,3",
      },
    });
    expect(macros.callout).toEqual({
      numArgs: 2,
      defaultArg: "Padrao",
      definition: "#1 -- {#2}",
    });
    expect(macros.hello).toEqual({
      numArgs: 0,
      defaultArg: null,
      definition: "Oi",
    });

    expect(
      expandMacros(
        "\\callout{Equipe} :: \\callout[Aluno]{Projeto} :: \\hello",
        macros,
      ),
    ).toBe("Padrao -- {Equipe}:: Aluno -- {Projeto}:: Oi");
  });
});
