import { describe, expect, it } from "vitest";

import {
  prepareSlides,
  renderSlideMarkdown,
  isSlideBackgroundImage,
} from "../parsers/formats/shared/layout-engine.js";
import {
  parsePathToPolygon,
  extractShapeMask,
} from "../parsers/formats/pptx/picture-extractor.js";

const PX_CM = 96 / 2.54;
const cm = (value) => value * PX_CM;

function textBlock(text, { bold = false, sizePx = 24, kind = "para" } = {}) {
  return { kind, text, bold, sizePx, level: 0, numbered: false };
}

function imageBlock(text = "photo.jpg") {
  return { kind: "image", text };
}

function frame({ x = 1, y = 1, w = 10, h = 4, klass = "", blocks = [] } = {}) {
  return {
    x: cm(x),
    y: cm(y),
    w: cm(w),
    h: cm(h),
    klass,
    source: "test",
    blocks,
  };
}

function slide(frames, name = "slide", wCm = 25.4, hCm = 19.05) {
  return { name, frames, widthPx: cm(wCm), heightPx: cm(hCm) };
}

function extractTableRows(md = "") {
  return md
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.startsWith("|"));
}

function extractTableColumnsCount(md = "") {
  const rows = extractTableRows(md);
  if (!rows.length) return 0;
  return rows[0]
    .split("|")
    .filter((c, idx, arr) => idx > 0 && idx < arr.length - 1).length;
}

describe("presentation-layouts (motor geométrico e adaptadores)", () => {
  describe("Estruturas de Colunas Sintéticas", () => {
    it("converte 3 colunas de cartões (título + texto) em tabela de 3 colunas", () => {
      const s = slide([
        frame({
          x: 1,
          y: 1,
          w: 23,
          h: 2,
          klass: "title",
          blocks: [textBlock("MENU")],
        }),
        // Coluna 1
        frame({
          x: 1,
          y: 4,
          w: 7,
          h: 2,
          blocks: [textBlock("SUSHI", { bold: true })],
        }),
        frame({
          x: 1,
          y: 6.5,
          w: 7,
          h: 4,
          blocks: [textBlock("Salmão e atum fresco")],
        }),
        // Coluna 2
        frame({
          x: 9,
          y: 4,
          w: 7,
          h: 2,
          blocks: [textBlock("RAMEN", { bold: true })],
        }),
        frame({
          x: 9,
          y: 6.5,
          w: 7,
          h: 4,
          blocks: [textBlock("Caldo rico e macarrão artesanal")],
        }),
        // Coluna 3
        frame({
          x: 17,
          y: 4,
          w: 7,
          h: 2,
          blocks: [textBlock("UDON", { bold: true })],
        }),
        frame({
          x: 17,
          y: 6.5,
          w: 7,
          h: 4,
          blocks: [textBlock("Massa grossa com tempura")],
        }),
      ]);

      const prepared = prepareSlides([s]);
      const md = renderSlideMarkdown(prepared[0]);

      expect(extractTableColumnsCount(md)).toBe(3);
      expect(md).toContain("SUSHI");
      expect(md).toContain("RAMEN");
      expect(md).toContain("UDON");
    });

    it("converte 4 colunas em tabela de 4 colunas", () => {
      const s = slide([
        frame({
          x: 1,
          y: 1,
          w: 23,
          h: 2,
          klass: "title",
          blocks: [textBlock("PILARES")],
        }),
        frame({
          x: 1,
          y: 4,
          w: 5,
          h: 6,
          blocks: [textBlock("Pilar 1", { bold: true })],
        }),
        frame({
          x: 7,
          y: 4,
          w: 5,
          h: 6,
          blocks: [textBlock("Pilar 2", { bold: true })],
        }),
        frame({
          x: 13,
          y: 4,
          w: 5,
          h: 6,
          blocks: [textBlock("Pilar 3", { bold: true })],
        }),
        frame({
          x: 19,
          y: 4,
          w: 5,
          h: 6,
          blocks: [textBlock("Pilar 4", { bold: true })],
        }),
      ]);

      const prepared = prepareSlides([s]);
      const md = renderSlideMarkdown(prepared[0]);

      expect(extractTableColumnsCount(md)).toBe(4);
      expect(md).toContain("Pilar 1");
      expect(md).toContain("Pilar 4");
    });

    it("preserva 3 colunas quando há um cabeçalho que cobre 2 colunas (spanning header)", () => {
      // Exemplo do Livro de receitas (slide 7): Ingredientes (col 1) e Preparação (cobre col 2 e 3)
      const s = slide([
        frame({
          x: 1,
          y: 1,
          w: 23,
          h: 2,
          klass: "title",
          blocks: [textBlock("RECEITA")],
        }),
        // Linha 1 (cabeçalhos)
        frame({
          x: 1,
          y: 4,
          w: 6.5,
          h: 1.5,
          blocks: [textBlock("Ingredientes", { bold: true })],
        }),
        frame({
          x: 8,
          y: 4,
          w: 15.5,
          h: 1.5,
          blocks: [textBlock("Preparação", { bold: true })],
        }),
        // Linha 2 (conteúdos das 3 colunas)
        frame({
          x: 1,
          y: 6,
          w: 6.5,
          h: 8,
          blocks: [
            {
              kind: "item",
              text: "Farinha e leite",
              bold: false,
              sizePx: 24,
              level: 0,
              numbered: false,
            },
            {
              kind: "item",
              text: "Açúcar e leite",
              bold: false,
              sizePx: 24,
              level: 0,
              numbered: false,
            },
          ],
        }),
        frame({
          x: 8,
          y: 6,
          w: 7.5,
          h: 8,
          blocks: [textBlock("Passo 1: Misturar tudo")],
        }),
        frame({
          x: 16,
          y: 6,
          w: 7.5,
          h: 8,
          blocks: [textBlock("Passo 2: Assar por 30min")],
        }),
      ]);

      const prepared = prepareSlides([s]);
      const md = renderSlideMarkdown(prepared[0]);

      expect(extractTableColumnsCount(md)).toBe(3);
      expect(md).toContain("Ingredientes");
      expect(md).toContain("Preparação");
      expect(md).toContain("Passo 1: Misturar tudo");
      expect(md).toContain("Passo 2: Assar por 30min");
    });

    it("preserva imagem alta lateral e colunas de texto sem engolir a imagem (addSideColumn)", () => {
      // Exemplo do Álbum de receitas (slide 5): texto em 2 colunas + foto alta na direita
      const s = slide([
        frame({
          x: 1,
          y: 1,
          w: 10,
          h: 2,
          klass: "title",
          blocks: [textBlock("Costela de cordeiro")],
        }),
        // Duas colunas na esquerda
        frame({
          x: 1,
          y: 4,
          w: 5,
          h: 10,
          blocks: [textBlock("Ingredientes:\nCarne de cordeiro")],
        }),
        frame({
          x: 7,
          y: 4,
          w: 5,
          h: 10,
          blocks: [textBlock("Modo de fazer:\nAssar na brasa")],
        }),
        // Imagem alta na direita ocupando toda a altura
        frame({
          x: 13,
          y: 1,
          w: 11,
          h: 15,
          blocks: [imageBlock("costela.jpg")],
        }),
      ]);

      const prepared = prepareSlides([s]);
      const md = renderSlideMarkdown(prepared[0]);

      expect(extractTableColumnsCount(md)).toBe(3);
      expect(md).toContain("costela.jpg");
      expect(md).toContain('width="416"');
      expect(md).toContain("Ingredientes");
      expect(md).toContain("Modo de fazer");
    });
  });

  describe("Detecção e Isolamento de Imagens de Background", () => {
    it("detecta imagem cobrindo a tela inteira como background", () => {
      const fullFrame = frame({
        x: 0,
        y: 0,
        w: 25.4,
        h: 19.05,
        blocks: [imageBlock("fundo.jpg")],
      });
      const testSlide = slide([fullFrame]);
      expect(isSlideBackgroundImage(fullFrame, testSlide)).toBe(true);
    });

    it("não confunde imagem menor de conteúdo com background", () => {
      const contentFrame = frame({
        x: 2,
        y: 2,
        w: 10,
        h: 10,
        blocks: [imageBlock("foto.jpg")],
      });
      const testSlide = slide([contentFrame]);
      expect(isSlideBackgroundImage(contentFrame, testSlide)).toBe(false);
    });

    it("remove imagem de background do corpo e isola em backgroundImages", () => {
      const s = slide([
        frame({
          x: 0,
          y: 0,
          w: 25.4,
          h: 19.05,
          blocks: [imageBlock("bg.png")],
        }),
        frame({
          x: 2,
          y: 2,
          w: 20,
          h: 3,
          klass: "title",
          blocks: [textBlock("Capa")],
        }),
      ]);

      const prepared = prepareSlides([s]);
      expect(prepared[0].backgroundImages).toContain("bg.png");
      const md = renderSlideMarkdown(prepared[0]);
      expect(md).not.toContain("![bg.png]");
      expect(md).toContain("## Capa");
    });
  });

  describe("Máscaras de recorte via layout-engine e picture-extractor", () => {
    it("layout-engine: renderiza máscaras circle e rounded em blocos de imagem", () => {
      const circleSlide = {
        frames: [
          frame({
            x: 1,
            y: 1,
            w: 5,
            h: 5,
            blocks: [
              {
                kind: "image",
                text: "avatar.jpg",
                widthPx: 150,
                heightPx: 150,
                mask: "circle",
              },
            ],
          }),
        ],
      };
      const renderedCircle = renderSlideMarkdown(circleSlide);
      expect(renderedCircle).toContain(
        "border-radius:50%; aspect-ratio:1/1; object-fit:cover;",
      );

      const roundedSlide = {
        frames: [
          frame({
            x: 1,
            y: 1,
            w: 5,
            h: 5,
            blocks: [
              {
                kind: "image",
                text: "card.jpg",
                widthPx: 200,
                heightPx: 100,
                mask: "rounded",
              },
            ],
          }),
        ],
      };
      const renderedRounded = renderSlideMarkdown(roundedSlide);
      expect(renderedRounded).toContain(
        "border-radius:12px; object-fit:cover;",
      );
    });

    it("layout-engine: renderiza máscaras polygon(...) genéricas com -webkit-clip-path e clip-path", () => {
      const triangleSlide = {
        frames: [
          frame({
            x: 1,
            y: 1,
            w: 5,
            h: 5,
            blocks: [
              {
                kind: "image",
                text: "shape.jpg",
                widthPx: 300,
                heightPx: 300,
                mask: "polygon(50% 0%, 100% 100%, 0% 100%)",
              },
            ],
          }),
        ],
      };
      const rendered = renderSlideMarkdown(triangleSlide);
      expect(rendered).toContain(
        "clip-path:polygon(50% 0%, 100% 100%, 0% 100%);",
      );
      expect(rendered).toContain(
        "-webkit-clip-path:polygon(50% 0%, 100% 100%, 0% 100%);",
      );
      expect(rendered).toContain("object-fit:cover;");
    });

    it("picture-extractor: converte caminhos vetoriais livres (triângulos e polígonos) em polygon(...)", () => {
      // Triângulo vetorial livre
      const trianglePath = {
        "@_w": "1000",
        "@_h": "1000",
        "a:moveTo": { "a:pt": { "@_x": "500", "@_y": "0" } },
        "a:lnTo": [
          { "a:pt": { "@_x": "1000", "@_y": "1000" } },
          { "a:pt": { "@_x": "0", "@_y": "1000" } },
        ],
      };
      expect(parsePathToPolygon(trianglePath)).toBe(
        "polygon(50% 0%, 100% 100%, 0% 100%)",
      );

      // Retângulo padrão (4 cantos completos) não deve aplicar máscara
      const fullRectPath = {
        "@_w": "1000",
        "@_h": "1000",
        "a:moveTo": { "a:pt": { "@_x": "0", "@_y": "0" } },
        "a:lnTo": [
          { "a:pt": { "@_x": "1000", "@_y": "0" } },
          { "a:pt": { "@_x": "1000", "@_y": "1000" } },
          { "a:pt": { "@_x": "0", "@_y": "1000" } },
        ],
      };
      expect(parsePathToPolygon(fullRectPath)).toBeNull();
    });

    it("picture-extractor: extrai máscaras pré-definidas (prstGeom) para formas comuns", () => {
      expect(extractShapeMask({ prstGeom: { "@_prst": "triangle" } })).toBe(
        "polygon(50% 0%, 0% 100%, 100% 100%)",
      );
      expect(extractShapeMask({ prstGeom: { "@_prst": "diamond" } })).toBe(
        "polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)",
      );
      expect(extractShapeMask({ prstGeom: { "@_prst": "hexagon" } })).toBe(
        "polygon(25% 0%, 75% 0%, 100% 50%, 75% 100%, 25% 100%, 0% 50%)",
      );
      expect(extractShapeMask({ prstGeom: { "@_prst": "ellipse" } })).toBe(
        "circle",
      );
      expect(extractShapeMask({ prstGeom: { "@_prst": "roundRect" } })).toBe(
        "rounded",
      );
    });
  });
});
