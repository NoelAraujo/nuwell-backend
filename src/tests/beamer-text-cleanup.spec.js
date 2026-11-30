import { describe, expect, it } from "vitest";

import { cleanupBeamerText } from "../parsers/formats/beamer/text-cleanup.js";

describe("Beamer text cleanup helpers", () => {
  it("converts common formatting and link commands while dropping pause markers", () => {
    const cleaned = cleanupBeamerText(
      "Texto \\pause \\textbf{forte} \\href{https://exemplo.com}{link}",
    );

    expect(cleaned).toContain("Texto");
    expect(cleaned).toContain("**forte**");
    expect(cleaned).toContain("[link](https://exemplo.com)");
    expect(cleaned).not.toContain("\\pause");
  });

  it("renders overlay-only fragments and strips speaker notes", () => {
    const cleaned = cleanupBeamerText(
      "Antes \\only<2>{Agora} \\note{segredo} Depois",
    );

    expect(cleaned).toContain("Antes");
    expect(cleaned).toContain("Depois");
    expect(cleaned).toContain('data-reveal-mode="only"');
    expect(cleaned).toContain('data-reveal-step="2"');
    expect(cleaned).toContain("Agora");
    expect(cleaned).not.toContain("segredo");
    expect(cleaned).not.toContain("\\note");
  });

  it("preserves latex math blocks and renders includegraphics html without truncating css percentages", () => {
    const cleaned = cleanupBeamerText(
      "$$E=mc^2$$ \\includegraphics[width=\\textwidth]{figura.png}",
    );

    expect(cleaned).toMatch(/\$\$\s*E=mc\^2\s*\$\$/);
    expect(cleaned).toContain("<img");
    expect(cleaned).toContain('src="figura.png"');
    expect(cleaned).toContain("width:100%");
  });

  it("resolves named text colors and applies beamer size commands before cleanup", () => {
    const cleaned = cleanupBeamerText(
      "{\\Large Titulo} \\textcolor{brand}{Oi}",
      {
        namedColors: {
          brand: "#123456",
        },
      },
    );

    expect(cleaned).toContain('<span style="font-size:1.26em">Titulo</span>');
    expect(cleaned).toContain('<span style="color:#123456">Oi</span>');
  });

  // Regression: sources that *document* LaTeX syntax spell commands with
  // \textbackslash and escape their braces. The cleanup chain used to strip the
  // decoded backslash and every brace, so "\textbackslash text\{Max \}" came out
  // as "text\Max \". See exemplo_sintaxes_simplex.tex ("Sintaxe 2", "Sintaxe 6").
  it("keeps literal LaTeX syntax written with \\textbackslash and escaped braces", () => {
    const cleaned = cleanupBeamerText(
      "Sintaxe 2: Com \\textbackslash text\\{Max \\} e \\textbackslash text\\{sujeito a\\}",
    );

    expect(cleaned).toBe("Sintaxe 2: Com \\text{Max } e \\text{sujeito a}");
  });

  it("keeps other escaped LaTeX literals instead of dropping them", () => {
    expect(cleanupBeamerText("100\\% e A \\& B")).toContain("100% e A & B");
    expect(cleanupBeamerText("custo \\$5 e x\\_1")).toContain("custo $5 e x_1");
    // A bare \textbackslash (not followed by a command name) stays a backslash.
    expect(cleanupBeamerText("sem fim \\textbackslash")).toContain(
      "sem fim \\",
    );
  });

  it("does not leave stashed literal markers in the output", () => {
    const cleaned = cleanupBeamerText("\\textbackslash text\\{Max \\} \\& \\%");

    expect(cleaned).not.toMatch(/@@[A-Z]/);
  });

  // Regression: markdown code spans are literal text and must survive cleanup
  // verbatim. The LaTeX strippers used to chew through them — `` `\alpha + \beta` ``
  // came out as `` ` + ` `` and `` `\input` `` collapsed to an empty `` `` ``.
  // That is reachable twice over: \texttt{...} emits a code span, and
  // convertBeamerBodyToMarkdown cleans the already-converted body a second time.
  it("preserves markdown code spans verbatim", () => {
    expect(cleanupBeamerText("`\\input`")).toBe("`\\input`");
    expect(cleanupBeamerText("`\\alpha + \\beta`")).toBe("`\\alpha + \\beta`");
    expect(cleanupBeamerText("use `\\frac{1}{2}` aqui")).toBe(
      "use `\\frac{1}{2}` aqui",
    );
  });

  it("emits a code span for \\texttt{\\textbackslash ...} and keeps the backslash", () => {
    expect(cleanupBeamerText("\\texttt{\\textbackslash input}")).toBe(
      "`\\input`",
    );
  });
});
