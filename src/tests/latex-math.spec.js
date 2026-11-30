import { describe, it, expect } from "vitest";

import {
  protectLatexMath,
  restoreLatexMath,
} from "../parsers/formats/beamer/latex-math.js";

describe("protectLatexMath - LaTeX equation parsing", () => {
  describe("equation environments", () => {
    it("protects \\begin{equation}...\\end{equation}", () => {
      const input =
        "Text before \\begin{equation}E = mc^2\\end{equation} text after";
      const result = protectLatexMath(input);

      expect(result.text).not.toContain("\\begin{equation}");
      expect(result.text).toContain("@@MATH_0@@");
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]).toContain("$$");
      expect(result.tokens[0]).toContain("E = mc^2");
    });

    it("protects \\begin{equation*}...\\end{equation*}", () => {
      const input =
        "\\begin{equation*}x = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}\\end{equation*}";
      const result = protectLatexMath(input);

      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]).toContain("$$");
      expect(result.tokens[0]).toContain("x =");
    });

    it("protects \\begin{align}...\\end{align}", () => {
      const input = "\\begin{align}a &= b \\\\ c &= d\\end{align}";
      const result = protectLatexMath(input);

      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]).toContain("\\begin{aligned}");
    });

    it("protects \\begin{gather}...\\end{gather}", () => {
      const input = "\\begin{gather}x = 1 \\\\ y = 2\\end{gather}";
      const result = protectLatexMath(input);

      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]).toContain("\\begin{gathered}");
    });
  });

  describe("display math", () => {
    it("protects \\[...\\] display math", () => {
      const input = "Text \\[\\int_0^\\infty e^{-x^2} dx\\] more text";
      const result = protectLatexMath(input);

      expect(result.text).toContain("@@MATH_0@@");
      expect(result.tokens[0]).toContain("$$");
      expect(result.tokens[0]).toContain("\\int_0^\\infty");
    });

    it("protects $$...$$ display math", () => {
      const input = "$$\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}$$";
      const result = protectLatexMath(input);

      expect(result.tokens[0]).toContain("$$");
      expect(result.tokens[0]).toContain("\\sum");
    });
  });

  describe("inline math", () => {
    it("protects $...$ inline math", () => {
      const input = "The value of $x$ is unknown";
      const result = protectLatexMath(input);

      expect(result.text).toContain("@@MATH_0@@");
      expect(result.tokens[0]).toContain("$x$");
    });

    it("protects inline math with complex expressions", () => {
      const input = "Solve $x^2 + 5x + 6 = 0$ for x";
      const result = protectLatexMath(input);

      expect(result.tokens[0]).toContain("x^2 + 5x + 6 = 0");
    });
  });

  describe("math normalization", () => {
    it("normalizes \\frac{num}{den} to KaTeX format", () => {
      const input = "\\begin{equation}\\frac{1}{2}\\end{equation}";
      const result = protectLatexMath(input);

      expect(result.tokens[0]).toContain("\\frac{1}{2}");
    });

    it("normalizes \\int to \\int", () => {
      const input = "\\begin{equation}\\int_0^1 x dx\\end{equation}";
      const result = protectLatexMath(input);

      expect(result.tokens[0]).toContain("\\int");
    });

    it("normalizes \\sqrt{expr}", () => {
      const input = "\\begin{equation}\\sqrt{16}\\end{equation}";
      const result = protectLatexMath(input);

      expect(result.tokens[0]).toContain("\\sqrt{16}");
    });

    it("normalizes \\sum_{i=1}^n", () => {
      const input = "\\begin{equation}\\sum_{i=1}^n i\\end{equation}";
      const result = protectLatexMath(input);

      expect(result.tokens[0]).toContain("\\sum");
    });

    it("normalizes \\infty", () => {
      const input = "\\begin{equation}\\infty\\end{equation}";
      const result = protectLatexMath(input);

      expect(result.tokens[0]).toContain("\\infty");
    });

    it("normalizes \\partial derivatives", () => {
      const input =
        "\\begin{equation}\\frac{\\partial f}{\\partial x}\\end{equation}";
      const result = protectLatexMath(input);

      expect(result.tokens[0]).toContain("\\frac{\\partial");
    });

    it("normalizes \\label removal", () => {
      const input =
        "\\begin{equation}\\label{eq:pythagoras}x^2 + y^2 = z^2\\end{equation}";
      const result = protectLatexMath(input);

      expect(result.tokens[0]).toContain("x^2 + y^2 = z^2");
      expect(result.tokens[0]).not.toContain("\\label");
    });

    it("replaces bare < with \\lt", () => {
      const input = "\\begin{equation}0 < x < 10\\end{equation}";
      const result = protectLatexMath(input);

      expect(result.tokens[0]).toContain("\\lt");
    });
  });

  describe("edge cases", () => {
    it("handles empty input", () => {
      const result = protectLatexMath("");
      expect(result.text).toBe("");
      expect(result.tokens).toHaveLength(0);
    });

    it("handles null input", () => {
      const result = protectLatexMath(null);
      expect(result.text).toBe("");
    });

    it("handles text without math", () => {
      const input = "Just plain text without any math";
      const result = protectLatexMath(input);

      expect(result.text).toBe(input);
      expect(result.tokens).toHaveLength(0);
    });
  });

  describe("complex compilation test", () => {
    it("handles complex multi-line expression with integrals, sums, products, limits, matrices and determinants", () => {
      const input = `\\begin{equation}
\\int_{0}^{\\infty} \\frac{\\sqrt{x} \\cdot \\sin(x)}{\\ln(x+1) + e^{-x^2}} \\, dx + \\sum_{n=1}^{\\infty} \\frac{(-1)^n}{n^2} \\prod_{k=1}^{n} \\left( \\frac{k!}{\\Gamma(k+\\frac{1}{2})} \\right)
+ \\lim_{h \\to 0} \\frac{\\frac{a+b}{c} - \\cos(\\theta + \\phi)}{\\sqrt[h]{1 + \\frac{\\partial f}{\\partial x}}} 
+ \\begin{vmatrix}
\\alpha & \\beta & \\gamma \\\\
\\delta & \\epsilon & \\zeta \\\\
\\eta & \\theta & \\iota
\\end{vmatrix}
\\cdot \\underbrace{\\left[ \\int_{a}^{b} f(x) \\, dx \\right]}_{\\text{área}}
\\end{equation}`;
      const result = protectLatexMath(input);

      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]).toContain("$$");
      // Check that key elements are preserved
      expect(result.tokens[0]).toContain("\\int");
      expect(result.tokens[0]).toContain("\\sum");
      expect(result.tokens[0]).toContain("\\prod");
      expect(result.tokens[0]).toContain("\\lim");
      expect(result.tokens[0]).toContain("\\frac");
      expect(result.tokens[0]).toContain("\\sqrt");
      expect(result.tokens[0]).toContain("\\partial");
      expect(result.tokens[0]).toContain("vmatrix");
      expect(result.tokens[0]).toContain("\\underbrace");
      expect(result.tokens[0]).toContain("\\underbrace");
      expect(result.tokens[0]).toContain("área");
    });
  });
});

describe("restoreLatexMath", () => {
  it("restores stashed math tokens", () => {
    const input = "Text @@MATH_0@@ more text";
    const tokens = ["$$x = 5$$"];
    const result = restoreLatexMath(input, tokens);

    expect(result).toBe("Text $$x = 5$$ more text");
  });

  it("handles multiple tokens", () => {
    const input = "@@MATH_0@@ and @@MATH_1@@";
    const tokens = ["$a$", "$b$"];
    const result = restoreLatexMath(input, tokens);

    expect(result).toBe("$a$ and $b$");
  });
});

describe("normalizeMathForKaTeX — line-break dimension and boxed ampersand", () => {
  it("normalizes \\\\[4pt] to a bare \\\\ inside aligned", () => {
    // Caso real do slide "Resumo da solução" da aula Partícula em uma Caixa.
    // KaTeX rejeita `\\[4pt]` em aligned com "Expected '}', got '&'".
    const input = "\\begin{align*}a &= b \\\\[4pt] c &= d\\end{align*}";
    const result = protectLatexMath(input);
    expect(result.tokens[0]).toContain("a &= b \\\\");
    expect(result.tokens[0]).not.toContain("\\\\[4pt]");
  });

  it("normalizes \\\\[6pt], \\\\[2mm], \\\\[1em] etc.", () => {
    const input =
      "\\begin{align*}a &= b \\\\[6pt] c &= d \\\\[2mm] e &= f \\\\[1em]\\end{align*}";
    const result = protectLatexMath(input);
    expect(result.tokens[0]).not.toMatch(/\\\\\[[^\]]*\]/);
    expect(result.tokens[0]).toContain("a &= b \\\\");
    expect(result.tokens[0]).toContain("c &= d \\\\");
    expect(result.tokens[0]).toContain("e &= f \\\\");
  });

  it("normalizes \\\\, \\[4pt] (linebreak + thin space + dimension)", () => {
    // Variante vista em slides de física: `\\, [4pt]` — linebreak + thin
    // space (`\,`) + dimensão opcional.
    const input = "\\begin{align*}a &= b \\\\\\, [4pt] c &= d\\end{align*}";
    const result = protectLatexMath(input);
    expect(result.tokens[0]).not.toMatch(/\\\\\s*(?:\\,)?\s*\[/);
    expect(result.tokens[0]).toContain("a &= b \\\\");
  });

  it("rewrites \\\\boxed{X & Y} to \\\\boxed{X} & Y inside aligned", () => {
    // KaTeX não aceita `&` dentro de `\boxed{...}`. Ver slide "Resumo da
    // solução" última linha: `\boxed{E_n &= \frac{...}}`.
    const input =
      "\\begin{align*}\\boxed{E_n &= \\frac{n^2\\pi^2}{2m}}\\end{align*}";
    const result = protectLatexMath(input);
    expect(result.tokens[0]).toContain("\\boxed{E_n}");
    expect(result.tokens[0]).toContain("\\frac{n^2\\pi^2}{2m}");
    expect(result.tokens[0]).not.toContain("\\boxed{E_n &");
  });

  it("preserves \\\\boxed{X = Y} (sem &) sem alteração", () => {
    // Quando o box não contém `&` no nível top-level, não há o que mover.
    const input = "\\begin{align*}\\boxed{E = mc^2} = 1\\end{align*}";
    const result = protectLatexMath(input);
    expect(result.tokens[0]).toContain("\\boxed{E = mc^2} = 1");
  });

  it("combina as duas correções: slide Resumo da solução completo", () => {
    const input =
      "\\begin{align*}" +
      "-\\frac{\\hbar^2}{2m}\\psi''    &=E\\psi\\\\[4pt]\n" +
      "\\psi(x)    &=A\\sin(kx)+B\\cos(kx)\\\\[4pt]\n" +
      "\\psi(0)=0    &\\Longrightarrow B=0\\\\[4pt]\n" +
      "\\psi(L)=0    &\\Longrightarrow kL=n\\pi\\\\[4pt]\n" +
      "k    &=\\frac{n\\pi}{L}\\\\[4pt]\n" +
      "\\boxed{E_n    &=\\frac{n^2\\pi^2\\hbar^2}{2mL^2}}\n" +
      "\\end{align*}";
    const result = protectLatexMath(input);
    const token = result.tokens[0];
    expect(token).not.toMatch(/\\\\\[/);
    expect(token).toContain("\\boxed{E_n}");
    // O `&` foi movido para fora do box.
    expect(token).toContain("\\boxed{E_n} &");
    // A chave de fechamento do `\boxed` original foi consumida.
    expect(token).not.toMatch(/\\boxed\{E_n\s*&[^}]*\}\}/);
  });
});

describe("latex-math - ParseDiagnostic emission", () => {
  it("accepts an optional ctx as second argument without changing behavior", () => {
    // Back-compat: callers that don't pass ctx still work exactly as
    // before — no diagnostic collection, no signature breakage.
    const input = "\\emph{abc}"; // balanceada
    const result = protectLatexMath(input, {});
    expect(result.text).toContain("\\emph{abc}");
    expect(result.tokens).toEqual([]);
  });

  it("returns the same shape when ctx is passed", () => {
    const ctx = {};
    const input = "\\emph{abc}";
    const result = protectLatexMath(input, ctx);
    expect(result).toHaveProperty("text");
    expect(result).toHaveProperty("tokens");
    expect(Array.isArray(result.tokens)).toBe(true);
  });

  it("does not initialize ctx.diagnostics for clean inputs", () => {
    // Inputs sem brace desbalanceada nao geram diagnostics, e como
    // nenhuma chamada interna a emit() foi feita, o campo fica
    // ausente — emit() so inicializa lazy quando ha algo a reportar.
    const ctx = {};
    protectLatexMath("\\emph{abc}", ctx);
    expect(ctx.diagnostics).toBeUndefined();
  });

  it("emits E_LATEX_BRACE_UNBALANCED for unclosed brace inside $...$ math", () => {
    const ctx = {};
    protectLatexMath("$\\emph{abc sem fechar$", ctx);
    expect(ctx.diagnostics).toBeDefined();
    expect(ctx.diagnostics.length).toBeGreaterThan(0);
    const diag = ctx.diagnostics[0];
    expect(diag.code).toBe("E_LATEX_BRACE_UNBALANCED");
    expect(diag.severity).toBe("error");
    expect(diag.message).toMatch(/closing/i);
    // line/col sao preenchidos (1-indexed) via offsetToLineCol.
    expect(diag.line).toBeGreaterThanOrEqual(1);
    expect(diag.col).toBeGreaterThan(0);
    expect(diag.sourceStart).toBeGreaterThanOrEqual(0);
  });

  it("emits E_LATEX_BRACE_UNBALANCED for unclosed brace inside $$...$$", () => {
    const ctx = {};
    protectLatexMath("$$\\boxed{X & Y$$", ctx);
    expect(ctx.diagnostics).toBeDefined();
    expect(ctx.diagnostics.length).toBeGreaterThan(0);
    expect(ctx.diagnostics[0].code).toBe("E_LATEX_BRACE_UNBALANCED");
  });
});

describe("protectLatexMath - programming-style relational operators", () => {
  // Regression: solver/LP sources write `<=` and `>=`. The bare angle-bracket
  // rewrite turned these into `\lt =` / `\gt =`, which KaTeX renders as a
  // literal "< =" (two glyphs) instead of "≤" / "≥".
  // See exemplo_sintaxes_simplex.tex ("Sintaxe 12").
  it("maps <= and >= to \\le and \\ge instead of \\lt = / \\gt =", () => {
    const { tokens } = protectLatexMath(
      "\\[\\begin{aligned} 1*x_1 + 0*x_2 <= 4 \\\\ x_1 >= 0 \\end{aligned}\\]",
    );

    expect(tokens).toHaveLength(1);
    expect(tokens[0]).toContain("\\le 4");
    expect(tokens[0]).toContain("\\ge 0");
    expect(tokens[0]).not.toContain("\\lt =");
    expect(tokens[0]).not.toContain("\\gt =");
  });

  it("maps <> and != to \\ne", () => {
    const { tokens } = protectLatexMath("\\[a <> b \\quad c != d\\]");

    expect(tokens[0]).toContain("\\ne");
    expect(tokens[0]).not.toContain("\\lt \\gt");
  });

  it("still escapes genuinely bare < and > so HTML parsing cannot truncate them", () => {
    const { tokens } = protectLatexMath("$0 < x < L$");

    expect(tokens[0]).toContain("\\lt");
    expect(tokens[0]).not.toContain("<");
  });

  it("strips a space after <= so no double spacing is introduced", () => {
    const { tokens } = protectLatexMath("\\[x <= 4\\]");

    expect(tokens[0]).toContain("\\le 4");
    expect(tokens[0]).not.toContain("\\le  4");
  });
});
