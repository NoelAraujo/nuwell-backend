import { describe, expect, it } from "vitest";

import {
  extractShapeFontSizePx,
  extractShapeText,
  extractShapeTextWithOmml,
  extractTextFromTxBody,
  isTitleShape,
  paragraphLevel,
  paragraphLooksLikeBullet,
  paragraphToText,
} from "../parsers/formats/pptx/shape-extractor.js";
import { isStandaloneUrlText } from "../parsers/formats/shared/url-standalone.js";

function makeParagraph({
  text = "",
  level,
  bullet = false,
  autoNum = false,
  hasOmml = false,
  fieldText = "",
} = {}) {
  const paragraph = {};

  if (level !== undefined || bullet || autoNum) {
    paragraph["a:pPr"] = {
      ...(level !== undefined ? { "@_lvl": String(level) } : {}),
      ...(bullet ? { "a:buChar": { "@_char": "-" } } : {}),
      ...(autoNum ? { "a:buAutoNum": { "@_type": "arabicPeriod" } } : {}),
    };
  }

  if (text) {
    paragraph["a:r"] = {
      "a:t": text,
    };
  }

  if (fieldText) {
    paragraph["a:fld"] = {
      "a:rPr": {},
      "a:t": fieldText,
    };
  }

  if (hasOmml) {
    paragraph["m:oMath"] = {
      "m:r": {
        "m:t": "x+y",
      },
    };
  }

  return paragraph;
}

function makeTxBody(paragraphs) {
  return {
    "a:p": paragraphs,
  };
}

function makeShape({ paragraphs = [], placeholderType, runSizes = [] } = {}) {
  const shape = {};

  if (placeholderType) {
    shape["p:nvSpPr"] = {
      "p:nvPr": {
        "p:ph": {
          "@_type": placeholderType,
        },
      },
    };
  }

  if (paragraphs.length) {
    shape["p:txBody"] = makeTxBody(paragraphs);
  }

  if (runSizes.length) {
    shape["a:rPr"] = runSizes.map((size) => ({ "@_sz": String(size) }));
  }

  return shape;
}

describe("PPTX shape extractor helpers", () => {
  it("extracts paragraph text from runs and ignores OMML-only paragraphs", () => {
    expect(
      paragraphToText(makeParagraph({ text: "Titulo", fieldText: " 2026 " })),
    ).toBe("Titulo 2026");
    expect(paragraphToText(makeParagraph({ hasOmml: true }))).toBe("");
  });

  it("reads paragraph levels and bullet metadata with safe defaults", () => {
    expect(paragraphLevel(makeParagraph({ level: 2 }))).toBe(2);
    expect(paragraphLevel(makeParagraph())).toBe(0);
    expect(paragraphLooksLikeBullet(makeParagraph({ bullet: true }))).toBe(
      true,
    );
    expect(paragraphLooksLikeBullet(makeParagraph({ autoNum: true }))).toBe(
      true,
    );
    expect(
      paragraphLooksLikeBullet(makeParagraph({ text: "Sem marcador" })),
    ).toBe(false);
  });

  it("renders text-body paragraphs as lines with markdown bullets and OMML blocks", () => {
    const ommlQueue = [{ latex: "\\frac{a}{b}", isBullet: true }];

    expect(
      extractTextFromTxBody(
        makeTxBody([
          makeParagraph({ text: "Introducao" }),
          makeParagraph({ text: "Item principal", level: 1, bullet: true }),
          makeParagraph({ hasOmml: true }),
        ]),
        ommlQueue,
      ),
    ).toEqual(["Introducao", "  - Item principal", "- $$\\frac{a}{b}$$"]);
  });

  it("detects title placeholders and extracts shape text through both wrapper helpers", () => {
    const titleShape = makeShape({
      paragraphs: [makeParagraph({ text: "Capa da aula" })],
      placeholderType: "ctrTitle",
    });
    const mathShape = makeShape({
      paragraphs: [makeParagraph({ hasOmml: true })],
    });

    expect(isTitleShape(titleShape)).toBe(true);
    expect(extractShapeText(titleShape)).toEqual(["Capa da aula"]);
    expect(extractShapeTextWithOmml(mathShape, ["x^2 + y^2"])).toEqual([
      "$$x^2 + y^2$$",
    ]);
    expect(extractShapeText({})).toEqual([]);
  });

  it("converts the largest PPTX run size to css pixels", () => {
    expect(
      extractShapeFontSizePx(makeShape({ runSizes: [1800, 2400, 1200] })),
    ).toBe(32);
    expect(extractShapeFontSizePx(makeShape())).toBeNull();
  });

  describe("isStandaloneUrlText", () => {
    it("aceita URL http sem extensao", () => {
      expect(isStandaloneUrlText("https://imgur.com/foo")).toBe(true);
      expect(isStandaloneUrlText("http://example.com/bar")).toBe(true);
    });

    it("aceita URL https com extensao de imagem", () => {
      expect(isStandaloneUrlText("https://example.com/foo.png")).toBe(true);
      expect(isStandaloneUrlText("https://example.com/foo.JPG")).toBe(true);
    });

    it("tolera espacamento em volta do URL", () => {
      expect(isStandaloneUrlText("  https://example.com/foo  ")).toBe(true);
      expect(isStandaloneUrlText("\nhttps://example.com/foo\n")).toBe(true);
    });

    it("rejeita URL dentro de texto", () => {
      expect(isStandaloneUrlText("Veja https://example.com")).toBe(false);
      expect(isStandaloneUrlText("https://example.com veja")).toBe(false);
    });

    it("rejeita URL com formatacao markdown", () => {
      expect(isStandaloneUrlText("**https://example.com**")).toBe(false);
      expect(
        isStandaloneUrlText("[https://example.com](https://example.com)"),
      ).toBe(false);
    });

    it("rejeita URL com pontuacao trailing", () => {
      expect(isStandaloneUrlText("https://example.com.")).toBe(false);
      expect(isStandaloneUrlText("https://example.com,")).toBe(false);
    });

    it("rejeita string vazia ou texto comum", () => {
      expect(isStandaloneUrlText("")).toBe(false);
      expect(isStandaloneUrlText("   ")).toBe(false);
      expect(isStandaloneUrlText("hello world")).toBe(false);
    });

    it("rejeita caminho local sem extensao", () => {
      expect(isStandaloneUrlText("imagens/foo")).toBe(false);
    });
  });
});
