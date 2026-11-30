// filepath: src/tests/diagnostics.spec.js
/**
 * Tests for ParseDiagnostic — the structured diagnostic emitted by
 * parsers. The schema is the contract; the `emit()` factory is the
 * only sanctioned way for parser code to add to a diagnostics list.
 */
import { describe, it, expect } from "vitest";
import {
  emit,
  ParseDiagnosticSchema,
  DiagnosticSeverity,
} from "../parsers/shared/diagnostics.js";
import {
  protectLatexMath,
  restoreLatexMath,
} from "../parsers/formats/beamer/latex-math.js";
import { applyBeamerCleanupRules } from "../parsers/formats/beamer/apply-rules.js";
import { cleanupBeamerText } from "../parsers/formats/beamer/text-cleanup.js";
import { parseBeamerToSlides } from "../parsers/formats/beamer/beamer-server-parser.js";
import {
  buildRefEntryHtml,
  buildSlideRefBarHtml,
} from "../parsers/formats/beamer/cite-resolver.js";
import {
  parseOmmlOrdered,
  extractOmmlFromSlideXml,
} from "../parsers/formats/pptx/omml-parser.js";

describe("ParseDiagnostic — schema + emit", () => {
  it("accepts a minimal valid diagnostic", () => {
    const ctx = {};
    const diag = emit(ctx, {
      code: "E_LATEX_BRACE_UNBALANCED",
      severity: "error",
      message: "closing } expected",
    });
    expect(diag.code).toBe("E_LATEX_BRACE_UNBALANCED");
    expect(diag.severity).toBe("error");
    expect(ctx.diagnostics).toHaveLength(1);
    expect(ctx.diagnostics[0]).toBe(diag);
  });

  it("accepts line/col/hint", () => {
    const diag = emit(null, {
      code: "E_LATEX_UNKNOWN_ENV",
      severity: "warning",
      message: "no converter for env 'foo'",
      line: 3,
      col: 7,
      hint: "Add a converter to block-converters.js",
    });
    expect(diag.line).toBe(3);
    expect(diag.col).toBe(7);
    expect(diag.hint).toContain("converter");
  });

  it("rejects invalid code format", () => {
    expect(() =>
      emit(null, { code: "bad-code", severity: "error", message: "x" }),
    ).toThrow();
    expect(() =>
      emit(null, { code: "E_lowercase", severity: "error", message: "x" }),
    ).toThrow();
  });

  it("rejects line=0 and col=0 (1-indexed)", () => {
    expect(() =>
      emit(null, {
        code: "E_LATEX_BRACE_UNBALANCED",
        severity: "error",
        message: "x",
        line: 0,
      }),
    ).toThrow();
    expect(() =>
      emit(null, {
        code: "E_LATEX_BRACE_UNBALANCED",
        severity: "error",
        message: "x",
        col: 0,
      }),
    ).toThrow();
  });

  it("rejects unknown severity", () => {
    expect(() =>
      emit(null, {
        code: "E_LATEX_BRACE_UNBALANCED",
        severity: "panic",
        message: "x",
      }),
    ).toThrow();
  });

  it("rejects empty message", () => {
    expect(() =>
      emit(null, {
        code: "E_LATEX_BRACE_UNBALANCED",
        severity: "error",
        message: "",
      }),
    ).toThrow();
  });

  it("accepts all four severities", () => {
    for (const severity of DiagnosticSeverity) {
      const diag = emit(null, {
        code: "E_TEST_OK",
        severity,
        message: "ok",
      });
      expect(diag.severity).toBe(severity);
    }
  });

  it("accumulates multiple diagnostics on the same context", () => {
    const ctx = {};
    emit(ctx, { code: "E_TEST_A", severity: "info", message: "a" });
    emit(ctx, { code: "E_TEST_B", severity: "warning", message: "b" });
    expect(ctx.diagnostics).toHaveLength(2);
    expect(ctx.diagnostics.map((d) => d.code)).toEqual([
      "E_TEST_A",
      "E_TEST_B",
    ]);
  });

  it("parseSchema is exported and round-trips a valid object", () => {
    const obj = ParseDiagnosticSchema.parse({
      code: "E_LATEX_BRACE_UNBALANCED",
      severity: "error",
      message: "x",
    });
    expect(obj.code).toBe("E_LATEX_BRACE_UNBALANCED");
  });

  it("returns the validated object even when ctx is null (no-collection mode)", () => {
    const diag = emit(null, {
      code: "E_LATEX_BRACE_UNBALANCED",
      severity: "error",
      message: "x",
    });
    expect(diag).toBeDefined();
    expect(diag.message).toBe("x");
  });

  it("initialises ctx.diagnostics lazily (does not throw on missing)", () => {
    const ctx = {}; // no diagnostics field
    emit(ctx, { code: "E_X", severity: "info", message: "y" });
    expect(Array.isArray(ctx.diagnostics)).toBe(true);
    expect(ctx.diagnostics).toHaveLength(1);
  });
});

describe("Parser-emitted diagnostics (Etapa 5)", () => {
  describe("E_LATEX_BRACE_UNBALANCED", () => {
    it("emits when encountering unclosed braces in math regions", () => {
      const ctx = {};
      protectLatexMath("\\(x + {y\\)", ctx);
      expect(ctx.diagnostics).toBeDefined();
      expect(ctx.diagnostics.length).toBeGreaterThan(0);
      const diag = ctx.diagnostics.find(
        (d) => d.code === "E_LATEX_BRACE_UNBALANCED",
      );
      expect(diag).toBeDefined();
      expect(diag.severity).toBe("error");
      expect(diag.message).toContain("closing '}' expected");
    });

    it("propagates via parseBeamerToSlides when returnDiagnostics is true", () => {
      const source = "\\begin{frame}{Math Test}\n\\(a + {b\\)\n\\end{frame}";
      const result = parseBeamerToSlides(source, { returnDiagnostics: true });
      expect(result.slides).toBeDefined();
      expect(Array.isArray(result.diagnostics)).toBe(true);
      const found = result.diagnostics.find(
        (d) => d.code === "E_LATEX_BRACE_UNBALANCED",
      );
      expect(found).toBeDefined();
      expect(found.severity).toBe("error");
    });
  });

  describe("E_LATEX_MATH_TOKEN_LOST", () => {
    it("emits when restoreLatexMath encounters unresolved @@MATH_n@@ tokens", () => {
      const ctx = {};
      const out = restoreLatexMath("Pre @@MATH_99@@ post", [], ctx);
      expect(out).toContain("@@MATH_99@@");
      expect(ctx.diagnostics).toBeDefined();
      const diag = ctx.diagnostics.find(
        (d) => d.code === "E_LATEX_MATH_TOKEN_LOST",
      );
      expect(diag).toBeDefined();
      expect(diag.severity).toBe("error");
      expect(diag.hint).toContain("Unresolved @@MATH_n@@ token");
    });

    it("emits through cleanupBeamerText pipeline when token is lost", () => {
      const ctx = {};
      // Text containing a synthetic @@MATH_999@@ that won't be in the token stash
      const out = cleanupBeamerText("Residual @@MATH_999@@ token", {
        diagnostics: ctx,
      });
      expect(out).toContain("@@MATH_999@@");
      expect(ctx.diagnostics).toBeDefined();
      const diag = ctx.diagnostics.find(
        (d) => d.code === "E_LATEX_MATH_TOKEN_LOST",
      );
      expect(diag).toBeDefined();
      expect(diag.severity).toBe("error");
    });
  });

  describe("E_LATEX_UNKNOWN_ENV", () => {
    it("emits for unrecognized environments", () => {
      const ctx = {};
      const cleaned = applyBeamerCleanupRules(
        "\\begin{exoticEnvironment}content\\end{exoticEnvironment}",
        { diagnostics: ctx },
      );
      expect(cleaned).not.toContain("exoticEnvironment");
      expect(ctx.diagnostics).toBeDefined();
      const diag = ctx.diagnostics.find(
        (d) => d.code === "E_LATEX_UNKNOWN_ENV",
      );
      expect(diag).toBeDefined();
      expect(diag.severity).toBe("warning");
      expect(diag.message).toContain("exoticEnvironment");
    });

    it("does NOT emit for standard structural environments (column, minipage, frame, document)", () => {
      const ctx = {};
      applyBeamerCleanupRules(
        "\\begin{column}{0.5\\textwidth}col\\begin{minipage}{5cm}mini\\end{minipage}",
        { diagnostics: ctx },
      );
      const unknownDiags = (ctx.diagnostics || []).filter(
        (d) => d.code === "E_LATEX_UNKNOWN_ENV",
      );
      expect(unknownDiags).toHaveLength(0);
    });

    it("propagates through parseBeamerToSlides pipeline", () => {
      const source =
        "\\begin{frame}{Frame Title}\n\\begin{customHighlight}important\\end{customHighlight}\n\\end{frame}";
      const result = parseBeamerToSlides(source, { returnDiagnostics: true });
      const diag = result.diagnostics.find(
        (d) => d.code === "E_LATEX_UNKNOWN_ENV",
      );
      expect(diag).toBeDefined();
      expect(diag.severity).toBe("warning");
      expect(diag.message).toContain("customHighlight");
    });
  });

  describe("E_CITE_UNRESOLVED", () => {
    it("emits in buildRefEntryHtml for missing bibliography reference", () => {
      const ctx = {};
      const html = buildRefEntryHtml("nonexistent2026", null, "1", ctx);
      expect(html).toContain("ref-entry--missing");
      expect(ctx.diagnostics).toBeDefined();
      const diag = ctx.diagnostics.find((d) => d.code === "E_CITE_UNRESOLVED");
      expect(diag).toBeDefined();
      expect(diag.severity).toBe("info");
      expect(diag.message).toBe(
        "Cite 'nonexistent2026' has no bibliography entry",
      );
    });

    it("emits in buildSlideRefBarHtml and ignores resolved references", () => {
      const ctx = {};
      const bibMap = {
        known: { author: "Alice", title: "Study", year: "2024" },
      };
      const html = buildSlideRefBarHtml(
        ["known", "unknown"],
        bibMap,
        "numeric",
        { known: 1, unknown: 2 },
        {},
        ctx,
      );
      expect(html).toContain("Alice");
      expect(html).toContain("unknown");
      expect(ctx.diagnostics).toHaveLength(1);
      expect(ctx.diagnostics[0].code).toBe("E_CITE_UNRESOLVED");
      expect(ctx.diagnostics[0].message).toContain("unknown");
    });

    it("propagates through parseBeamerToSlides pipeline", () => {
      const source =
        "\\begin{frame}{References}\nAccording to \\cite{ghostArticle}, math works.\n\\end{frame}";
      const result = parseBeamerToSlides(source, {
        bibContent:
          "@article{realArticle, author={Real}, title={Title}, year={2020}}",
        returnDiagnostics: true,
      });
      const diag = result.diagnostics.find(
        (d) => d.code === "E_CITE_UNRESOLVED",
      );
      expect(diag).toBeDefined();
      expect(diag.severity).toBe("info");
      expect(diag.message).toContain("ghostarticle");
    });
  });

  describe("E_OMML_UNSUPPORTED_TAG", () => {
    it("emits in parseOmmlOrdered for unmapped OMML tags", () => {
      const ctx = {};
      const entry = {
        "m:unsupportedFeature": [
          { "m:r": [{ "m:t": [{ "#text": "inside" }] }] },
        ],
      };
      const latex = parseOmmlOrdered(entry, ctx);
      expect(latex).toBe("inside");
      expect(ctx.diagnostics).toBeDefined();
      const diag = ctx.diagnostics.find(
        (d) => d.code === "E_OMML_UNSUPPORTED_TAG",
      );
      expect(diag).toBeDefined();
      expect(diag.severity).toBe("warning");
      expect(diag.message).toBe(
        "Element 'unsupportedFeature' rendered as plain text",
      );
    });

    it("propagates through extractOmmlFromSlideXml", () => {
      const ctx = {};
      const xml = `
        <p:sp xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
              xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
              xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">
          <p:txBody>
            <a:p>
              <m:oMath>
                <m:customWidget>
                  <m:r><m:t>E = mc^2</m:t></m:r>
                </m:customWidget>
              </m:oMath>
            </a:p>
          </p:txBody>
        </p:sp>
      `;
      const result = extractOmmlFromSlideXml(xml, { diagnostics: ctx });
      expect(result).toBeDefined();
      const diag = ctx.diagnostics.find(
        (d) => d.code === "E_OMML_UNSUPPORTED_TAG",
      );
      expect(diag).toBeDefined();
      expect(diag.severity).toBe("warning");
      expect(diag.message).toContain("customWidget");
    });
  });

  describe("Backward compatibility & no-collection mode", () => {
    it("returns plain array of slides when returnDiagnostics is false or omitted", () => {
      const source = "\\begin{frame}{T}\\(x + {y\\)\\end{frame}";
      const slides = parseBeamerToSlides(source);
      expect(Array.isArray(slides)).toBe(true);
      expect(slides.diagnostics).toBeUndefined();
    });

    it("runs cleanly without diagnostics parameter in all helpers", () => {
      expect(() => protectLatexMath("\\(x + {y\\)")).not.toThrow();
      expect(() => restoreLatexMath("@@MATH_1@@", [])).not.toThrow();
      expect(() =>
        applyBeamerCleanupRules("\\begin{foo}x\\end{foo}"),
      ).not.toThrow();
      expect(() => buildRefEntryHtml("ghost", null, "1")).not.toThrow();
      expect(() => parseOmmlOrdered({ "m:unknown": [] })).not.toThrow();
    });
  });
});
