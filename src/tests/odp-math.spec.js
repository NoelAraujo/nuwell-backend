import { describe, expect, it } from "vitest";

import { latexFromMathMlXml } from "../parsers/formats/odp/odp-math.js";

// ── latexFromMathMlXml (high-level public API) ────────────────────────────

describe("latexFromMathMlXml", () => {
  it("returns empty string for null / empty / whitespace input", () => {
    expect(latexFromMathMlXml(null)).toBe("");
    expect(latexFromMathMlXml(undefined)).toBe("");
    expect(latexFromMathMlXml("")).toBe("");
    expect(latexFromMathMlXml("   \n  ")).toBe("");
  });

  it("returns empty string for XML with no <math> root", () => {
    const xml = `<?xml version="1.0"?><root><not-math/></root>`;
    expect(latexFromMathMlXml(xml)).toBe("");
  });

  it("returns empty string when parser produces no entries", () => {
    // bare text, no element entries
    expect(latexFromMathMlXml("just some text")).toBe("");
  });

  it("converts a basic <math><mi>x</mi></math> to LaTeX", () => {
    const xml = `<math xmlns="http://www.w3.org/1998/Math/MathML"><mi>x</mi></math>`;
    expect(latexFromMathMlXml(xml)).toBe("x");
  });

  it("converts numbers via <mn>", () => {
    const xml = `<math xmlns="http://www.w3.org/1998/Math/MathML"><mn>42</mn></math>`;
    const out = latexFromMathMlXml(xml);
    // NFKC normalization may add spaces around operators
    expect(out).toContain("42");
  });

  it("converts <mtext> with escapeLatexText reserved characters", () => {
    const xml = `<math xmlns="http://www.w3.org/1998/Math/MathML"><mtext>a$b</mtext></math>`;
    const out = latexFromMathMlXml(xml);
    expect(out).toContain("\\text{");
    expect(out).toContain("\\$");
  });

  it("converts <mi> with greek letters to LaTeX commands", () => {
    const xml = `<math xmlns="http://www.w3.org/1998/Math/MathML"><mi>α</mi></math>`;
    expect(latexFromMathMlXml(xml)).toBe("\\alpha");
  });

  it("converts <mi> multi-letter identifiers via \\mathrm{}", () => {
    const xml = `<math xmlns="http://www.w3.org/1998/Math/MathML"><mi>xyz</mi></math>`;
    expect(latexFromMathMlXml(xml)).toBe("\\mathrm{xyz}");
  });

  it("treats <mi> with empty text as empty", () => {
    const xml = `<math xmlns="http://www.w3.org/1998/Math/MathML"><mi></mi></math>`;
    expect(latexFromMathMlXml(xml)).toBe("");
  });

  it("lowercases known function names in <mi> to \\sin / \\log", () => {
    expect(
      latexFromMathMlXml(
        `<math xmlns="http://www.w3.org/1998/Math/MathML"><mi>sin</mi></math>`,
      ),
    ).toBe("\\sin");
    expect(
      latexFromMathMlXml(
        `<math xmlns="http://www.w3.org/1998/Math/MathML"><mi>Log</mi></math>`,
      ),
    ).toBe("\\log");
    // Unknown function name → falls into \\mathrm{} path
    expect(
      latexFromMathMlXml(
        `<math xmlns="http://www.w3.org/1998/Math/MathML"><mi>foobar</mi></math>`,
      ),
    ).toBe("\\mathrm{foobar}");
  });

  it("uses <mi> starting with \\ verbatim", () => {
    const xml = `<math xmlns="http://www.w3.org/1998/Math/MathML"><mi>\\alpha</mi></math>`;
    expect(latexFromMathMlXml(xml)).toBe("\\alpha");
  });

  it("converts operators <mo> through the OPERATOR_LATEX map", () => {
    expect(
      latexFromMathMlXml(
        `<math xmlns="http://www.w3.org/1998/Math/MathML"><mo>+</mo></math>`,
      ),
    ).toContain("+");
    expect(
      latexFromMathMlXml(
        `<math xmlns="http://www.w3.org/1998/Math/MathML"><mo>×</mo></math>`,
      ),
    ).toContain("\\times");
    expect(
      latexFromMathMlXml(
        `<math xmlns="http://www.w3.org/1998/Math/MathML"><mo>≤</mo></math>`,
      ),
    ).toContain("\\leq");
    expect(
      latexFromMathMlXml(
        `<math xmlns="http://www.w3.org/1998/Math/MathML"><mo>≠</mo></math>`,
      ),
    ).toContain("\\neq");
  });

  it("returns empty string for invisible operator entities (InvisibleTimes)", () => {
    const xml = `<math xmlns="http://www.w3.org/1998/Math/MathML"><mo>&InvisibleTimes;</mo><mi>x</mi></math>`;
    // InvisibleTimes strips → only <mi>x</mi> remains
    expect(latexFromMathMlXml(xml)).toBe("x");
  });

  it("returns empty string for invisible unicode characters in <mo>", () => {
    const xml = `<math xmlns="http://www.w3.org/1998/Math/MathML"><mo>⁡</mo></math>`;
    // U+2061 function application → invisible → empty
    expect(latexFromMathMlXml(xml)).toBe("");
  });

  it("returns empty string for empty <mo> text", () => {
    const xml = `<math xmlns="http://www.w3.org/1998/Math/MathML"><mo></mo></math>`;
    expect(latexFromMathMlXml(xml)).toBe("");
  });

  it("handles named entities that the parser decodes (e.g. &plus;)", () => {
    const xml = `<math xmlns="http://www.w3.org/1998/Math/MathML"><mo>&plus;</mo></math>`;
    expect(latexFromMathMlXml(xml)).toContain("+");
  });

  it("falls back to escapeLatexText for unknown operators", () => {
    // "&" is a reserved LaTeX character → should be escaped to \&
    const xml = `<math xmlns="http://www.w3.org/1998/Math/MathML"><mo>&amp;</mo></math>`;
    expect(latexFromMathMlXml(xml)).toContain("\\&");
  });

  it("ignores <annotation> / <xml> children inside <semantics>", () => {
    const xml = `<math xmlns="http://www.w3.org/1998/Math/MathML">
      <semantics>
        <mi>x</mi>
        <annotation>x</annotation>
      </semantics>
    </math>`;
    expect(latexFromMathMlXml(xml)).toBe("x");
  });

  it("ignores unknown element types (falls back to recursing into children)", () => {
    const xml = `<math xmlns="http://www.w3.org/1998/Math/MathML">
      <madeup-tag><mi>x</mi></madeup-tag>
    </math>`;
    // default branch concatenates children → "x"
    expect(latexFromMathMlXml(xml)).toBe("x");
  });

  it("converts fractions via <mfrac>", () => {
    const xml = `<math xmlns="http://www.w3.org/1998/Math/MathML">
      <mfrac><mn>1</mn><mn>2</mn></mfrac>
    </math>`;
    expect(latexFromMathMlXml(xml)).toContain("\\frac");
    expect(latexFromMathMlXml(xml)).toContain("1");
    expect(latexFromMathMlXml(xml)).toContain("2");
  });

  it("converts square roots via <msqrt>", () => {
    const xml = `<math xmlns="http://www.w3.org/1998/Math/MathML">
      <msqrt><mi>x</mi></msqrt>
    </math>`;
    expect(latexFromMathMlXml(xml)).toContain("\\sqrt{");
  });

  it("converts <mroot> with index", () => {
    const xml = `<math xmlns="http://www.w3.org/1998/Math/MathML">
      <mroot><mi>x</mi><mn>3</mn></mroot>
    </math>`;
    expect(latexFromMathMlXml(xml)).toContain("\\sqrt[");
  });

  it("converts <msub> subscript", () => {
    const xml = `<math xmlns="http://www.w3.org/1998/Math/MathML">
      <msub><mi>x</mi><mn>1</mn></msub>
    </math>`;
    expect(latexFromMathMlXml(xml)).toContain("_{");
  });

  it("converts <msup> superscript", () => {
    const xml = `<math xmlns="http://www.w3.org/1998/Math/MathML">
      <msup><mi>x</mi><mn>2</mn></msup>
    </math>`;
    expect(latexFromMathMlXml(xml)).toContain("^{");
  });

  it("converts <msubsup> with both sub and sup", () => {
    const xml = `<math xmlns="http://www.w3.org/1998/Math/MathML">
      <msubsup><mi>x</mi><mn>1</mn><mn>2</mn></msubsup>
    </math>`;
    expect(latexFromMathMlXml(xml)).toContain("_{");
    expect(latexFromMathMlXml(xml)).toContain("^{");
  });

  it("converts <munder> and <mover>", () => {
    const underXml = `<math xmlns="http://www.w3.org/1998/Math/MathML">
      <munder><mi>x</mi><mo>+</mo></munder>
    </math>`;
    expect(latexFromMathMlXml(underXml)).toContain("\\underset");
    const overXml = `<math xmlns="http://www.w3.org/1998/Math/MathML">
      <mover><mi>x</mi><mo>→</mo></mover>
    </math>`;
    expect(latexFromMathMlXml(overXml)).toContain("\\overset");
  });

  it("converts <munderover> (lim-like constructs)", () => {
    const xml = `<math xmlns="http://www.w3.org/1998/Math/MathML">
      <munderover><mi>x</mi><mn>0</mn><mo>→</mo></munderover>
    </math>`;
    expect(latexFromMathMlXml(xml)).toContain("\\overset");
    expect(latexFromMathMlXml(xml)).toContain("\\underset");
  });

  it("converts <mfenced> with default parens", () => {
    // Default brackets are (). Custom open/close attributes cannot be read
    // because attrOf only reads attributes under the math: namespace
    // (see design finding in the final report).
    expect(
      latexFromMathMlXml(
        `<math xmlns="http://www.w3.org/1998/Math/MathML">
          <mfenced><mn>1</mn><mn>2</mn></mfenced>
        </math>`,
      ),
    ).toContain("\\left(");
    expect(
      latexFromMathMlXml(
        `<math xmlns="http://www.w3.org/1998/Math/MathML">
          <mfenced><mn>1</mn><mn>2</mn></mfenced>
        </math>`,
      ),
    ).toContain("\\right)");
  });

  it("converts <mtable> with <tr> rows into a matrix environment", () => {
    // Note: the production filter checks for elementTag === "tr" (HTML-style).
    // Standard MathML uses <mtr>; this branch is only reachable with <tr>.
    // This is documented as a design finding (see final report).
    const xml = `<math xmlns="http://www.w3.org/1998/Math/MathML">
      <mtable>
        <tr><mtd><mn>1</mn></mtd><mtd><mn>2</mn></mtd></tr>
        <tr><mtd><mn>3</mn></mtd><mtd><mn>4</mn></mtd></tr>
      </mtable>
    </math>`;
    expect(latexFromMathMlXml(xml)).toContain("\\begin{matrix}");
    expect(latexFromMathMlXml(xml)).toContain("\\end{matrix}");
    expect(latexFromMathMlXml(xml)).toContain(" & ");
  });

  it("handles <mphantom> as a phantom group", () => {
    const xml = `<math xmlns="http://www.w3.org/1998/Math/MathML">
      <mphantom><mi>x</mi></mphantom>
    </math>`;
    expect(latexFromMathMlXml(xml)).toContain("\\phantom{");
  });

  it("converts <mspace> with em units (small/medium/large)", () => {
    // Note: attrOf only reads attributes with the prefix it expects, so we
    // must use the math: namespace-prefixed form. Without it the lookup
    // returns empty and convertMspace returns "".
    expect(
      latexFromMathMlXml(
        `<math xmlns="http://www.w3.org/1998/Math/MathML" xmlns:math="http://www.w3.org/1998/Math/MathML">
          <mspace math:width="0.1em"/>
        </math>`,
      ),
    ).toContain("\\,");
    expect(
      latexFromMathMlXml(
        `<math xmlns="http://www.w3.org/1998/Math/MathML" xmlns:math="http://www.w3.org/1998/Math/MathML">
          <mspace math:width="0.4em"/>
        </math>`,
      ),
    ).toContain("\\;");
    expect(
      latexFromMathMlXml(
        `<math xmlns="http://www.w3.org/1998/Math/MathML" xmlns:math="http://www.w3.org/1998/Math/MathML">
          <mspace math:width="1em"/>
        </math>`,
      ),
    ).toContain("\\quad");
  });

  it("converts <mspace> with non-em units to \\,", () => {
    expect(
      latexFromMathMlXml(
        `<math xmlns="http://www.w3.org/1998/Math/MathML" xmlns:math="http://www.w3.org/1998/Math/MathML">
          <mspace math:width="5px"/>
        </math>`,
      ),
    ).toContain("\\,");
    expect(
      latexFromMathMlXml(
        `<math xmlns="http://www.w3.org/1998/Math/MathML" xmlns:math="http://www.w3.org/1998/Math/MathML">
          <mspace math:width="3pt"/>
        </math>`,
      ),
    ).toContain("\\,");
  });

  it("returns empty for invalid <mspace> width", () => {
    expect(
      latexFromMathMlXml(
        `<math xmlns="http://www.w3.org/1998/Math/MathML" xmlns:math="http://www.w3.org/1998/Math/MathML">
          <mspace math:width="garbage"/>
        </math>`,
      ),
    ).toBe("");
  });

  it("returns empty for non-positive <mspace> width", () => {
    expect(
      latexFromMathMlXml(
        `<math xmlns="http://www.w3.org/1998/Math/MathML" xmlns:math="http://www.w3.org/1998/Math/MathML">
          <mspace math:width="0em"/>
        </math>`,
      ),
    ).toBe("");
  });

  it("collapses multiple whitespace runs in the final LaTeX output", () => {
    const xml = `<math xmlns="http://www.w3.org/1998/Math/MathML">
      <mn>1</mn>   <mo>+</mo>   <mn>2</mn>
    </math>`;
    expect(latexFromMathMlXml(xml)).not.toMatch(/ {2,}/);
  });

  it("walks into <mrow> by recursing into children", () => {
    const xml = `<math xmlns="http://www.w3.org/1998/Math/MathML">
      <mrow><mi>x</mi><mo>+</mo><mn>1</mn></mrow>
    </math>`;
    expect(latexFromMathMlXml(xml)).toContain("x");
    expect(latexFromMathMlXml(xml)).toContain("+");
    expect(latexFromMathMlXml(xml)).toContain("1");
  });

  it("uses maction to pick a child by selection attribute (1-indexed)", () => {
    // No selection attribute → defaults to selection = 1 → first child
    // Single-letter <mi> renders as plain "x", not \mathrm{x}.
    const xml = `<math xmlns="http://www.w3.org/1998/Math/MathML">
      <maction><mi>x</mi><mtext>tooltip text</mtext></maction>
    </math>`;
    expect(latexFromMathMlXml(xml)).toBe("x");
  });

  it("renders <mtr> rows joined by ' & ' when used outside of <mtable>", () => {
    // The case 'mtr' branch is reachable when <mtr> appears directly inside
    // a parent that walks into children (e.g. <mrow>).
    const xml = `<math xmlns="http://www.w3.org/1998/Math/MathML">
      <mrow><mtr><mtd><mn>1</mn></mtd><mtd><mn>2</mn></mtd></mtr></mrow>
    </math>`;
    expect(latexFromMathMlXml(xml)).toContain("1 & 2");
  });

  it("returns empty for <mglyph>, <annotation>, and <xml>", () => {
    expect(
      latexFromMathMlXml(
        `<math xmlns="http://www.w3.org/1998/Math/MathML"><mglyph/></math>`,
      ),
    ).toBe("");
    expect(
      latexFromMathMlXml(
        `<math xmlns="http://www.w3.org/1998/Math/MathML">
          <annotation encoding="text/plain">alt</annotation>
        </math>`,
      ),
    ).toBe("");
    expect(
      latexFromMathMlXml(
        `<math xmlns="http://www.w3.org/1998/Math/MathML"><xml>raw</xml></math>`,
      ),
    ).toBe("");
  });
});
