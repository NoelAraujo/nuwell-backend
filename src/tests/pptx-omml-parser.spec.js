import { XMLParser } from "fast-xml-parser";
import { describe, expect, it } from "vitest";

import {
  findOmathEntries,
  normalizeMathText,
  parseOmmlOrdered,
  postProcessLatex,
} from "../parsers/formats/pptx/omml-parser.js";

/**
 * Estes testes exercitam o MESMO caminho usado em produção
 * (`parseOmmlOrdered`, via `extractOmmlParagraphInfo`/`extractOmmlFromSlideXml`).
 *
 * O antigo spec testava `parseOmmlNode` — o fallback não-ordenado que NÃO rodava
 * em produção — e por isso congelava um comportamento diferente do real
 * (`y_{1}` → `y_(1)` do toMathJsExpr é outra camada; aqui, `skw` virava `a/b` e
 * `degHide="on"` era ignorado). Ver REFACTORING.md (Fase 7, parser-refactor — fechado).
 */
const orderedParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  trimValues: false,
  parseTagValue: false,
  parseAttributeValue: false,
  preserveOrder: true,
});

const MATH_NS = "http://schemas.openxmlformats.org/officeDocument/2006/math";

/** Monta o XML mínimo, extrai o primeiro `m:oMath` e devolve o LaTeX final. */
function orderedLatex(mathInnerXml) {
  const xml = `<root xmlns:m="${MATH_NS}"><m:oMath>${mathInnerXml}</m:oMath></root>`;
  const doc = orderedParser.parse(xml);
  const entries = [];
  findOmathEntries(doc, entries);
  if (entries.length === 0) {
    throw new Error("nenhum m:oMath encontrado no XML de teste");
  }
  return postProcessLatex(parseOmmlOrdered(entries[0]));
}

/** Run de texto OMML. */
function run(text) {
  return `<m:r><m:t>${text}</m:t></m:r>`;
}

describe("PPTX OMML parser helpers", () => {
  it("normalizes mathematical unicode characters into latex-friendly text", () => {
    const italicLowerA = String.fromCodePoint(0x1d44e);
    const italicUpperA = String.fromCodePoint(0x1d434);
    const sigma = String.fromCodePoint(0x2211);
    const infinity = String.fromCodePoint(0x221e);
    const greekAlpha = String.fromCodePoint(0x1d6fc);

    expect(
      normalizeMathText(
        [italicLowerA, italicUpperA, sigma, infinity, greekAlpha].join(" "),
      ),
    ).toBe("a A \\sum \\infty \\alpha");
  });

  it("post-processes latex function names, greek identifiers, and repeated operators", () => {
    expect(postProcessLatex("sin() + alpha ++ beta -- Gamma =+ 2")).toBe(
      "\\sin + \\alpha + \\beta - \\Gamma = 2",
    );
  });
});

describe("parseOmmlOrdered (caminho de produção)", () => {
  it("parses fraction nodes, including noBar fractions as binomials", () => {
    expect(
      orderedLatex(
        `<m:f><m:num>${run("a")}</m:num><m:den>${run("b")}</m:den></m:f>`,
      ),
    ).toBe("\\frac{a}{b}");

    expect(
      orderedLatex(
        `<m:f><m:fPr><m:type m:val="noBar"/></m:fPr>` +
          `<m:num>${run("n")}</m:num><m:den>${run("k")}</m:den></m:f>`,
      ),
    ).toBe("\\binom{n}{k}");
  });

  it("parses radicals with explicit degree markers", () => {
    expect(
      orderedLatex(
        `<m:rad><m:deg>${run("3")}</m:deg><m:e>${run("x")}</m:e></m:rad>`,
      ),
    ).toBe("\\sqrt[3]{x}");
  });

  it("parses n-ary operators with lower and upper limits", () => {
    expect(
      orderedLatex(
        `<m:nary><m:naryPr><m:chr m:val="∑"/></m:naryPr>` +
          `<m:sub>${run("i=1")}</m:sub><m:sup>${run("n")}</m:sup>` +
          `<m:e>${run("x")}</m:e></m:nary>`,
      ),
    ).toBe("\\sum_{i=1}^{n}x");
  });

  it("converte expoente e índice em sub/superscript", () => {
    expect(
      orderedLatex(
        `<m:sSup><m:e>${run("x")}</m:e><m:sup>${run("2")}</m:sup></m:sSup>`,
      ),
    ).toBe("{x}^{2}");

    expect(
      orderedLatex(
        `<m:sSub><m:e>${run("x")}</m:e><m:sub>${run("i")}</m:sub></m:sSub>`,
      ),
    ).toBe("{x}_{i}");
  });

  it("converte delimitadores preservando o mapeamento de colchetes", () => {
    expect(
      orderedLatex(
        `<m:d><m:dPr><m:begChr m:val="["/><m:endChr m:val="]"/></m:dPr>` +
          `<m:e><m:f><m:num>${run("a")}</m:num><m:den>${run("b")}</m:den></m:f></m:e></m:d>`,
      ),
    ).toBe("\\left[\\frac{a}{b}\\right]");
  });

  it("converte matriz em ambiente matrix", () => {
    expect(
      orderedLatex(
        `<m:m><m:mr><m:e>${run("1")}</m:e><m:e>${run("2")}</m:e></m:mr>` +
          `<m:mr><m:e>${run("3")}</m:e><m:e>${run("4")}</m:e></m:mr></m:m>`,
      ),
    ).toBe("\\begin{matrix}1 & 2 \\\\ 3 & 4\\end{matrix}");
  });
});

// ── Comportamentos que divergiam do fallback removido (decisão documentada) ──
describe("decisões de comportamento do parser de produção", () => {
  it("fração assimétrica (skw) permanece fração empilhada", () => {
    // O fallback antigo emitia `a/b` (com risco de precedência em `a+b/c`).
    // Mantemos `\frac` — sempre semanticamente correto. Ver §3 do plano.
    expect(
      orderedLatex(
        `<m:f><m:fPr><m:type m:val="skw"/></m:fPr>` +
          `<m:num>${run("a")}</m:num><m:den>${run("b")}</m:den></m:f>`,
      ),
    ).toBe("\\frac{a}{b}");
  });

  it('radical com degHide="on" esconde o grau (o fallback ignorava "on")', () => {
    expect(
      orderedLatex(
        `<m:rad><m:radPr><m:degHide m:val="on"/></m:radPr>` +
          `<m:deg>${run("3")}</m:deg><m:e>${run("x")}</m:e></m:rad>`,
      ),
    ).toBe("\\sqrt{x}");
  });

  it('radical com degHide="1" esconde o grau', () => {
    expect(
      orderedLatex(
        `<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr>` +
          `<m:deg>${run("3")}</m:deg><m:e>${run("x")}</m:e></m:rad>`,
      ),
    ).toBe("\\sqrt{x}");
  });
});

// ── Contrato backend → frontend (B1.1) ──────────────────────────────────────
// O frontend consome o LaTeX JÁ LIMPO pelo backend e depende silenciosamente
// dessa limpeza: `x ++ 2` ou `sin()` cru reprovariam no mathjs. Estes testes
// fixam o contrato na fronteira OMML → LaTeX (não apenas na função isolada),
// porque é essa a interface que o frontend realmente recebe.
describe("contrato de limpeza do LaTeX emitido (B1.1)", () => {
  it("colapsa operadores repetidos vindos de runs OMML adjacentes", () => {
    expect(orderedLatex(`${run("+")}${run("+")}`)).toBe("+");
    expect(orderedLatex(`${run("-")}${run("-")}`)).toBe("-");
    expect(orderedLatex(`${run("=")}${run("+")}`)).toBe("=");
  });

  it("remove parênteses vazios de função sem argumento", () => {
    expect(orderedLatex(run("sin()"))).toBe("\\sin");
  });

  it("promove função e grega com separador entre runs", () => {
    // OMML mantém o espaço dentro do próprio run (`m:t`), então o `\b` da
    // promoção enxerga o limite e promove os dois comandos.
    expect(orderedLatex(`${run("sin ")}${run("alpha")}`)).toBe("\\sin \\alpha");
  });

  it("não deixa comando com parênteses vazios nem operador duplicado", () => {
    const latex = orderedLatex(
      `${run("cos()")}${run("  x")}${run("++")}${run("1")}`,
    );
    expect(latex).not.toMatch(/\(\)/);
    expect(latex).not.toMatch(/\+\+|--|=\+/);
  });
});
