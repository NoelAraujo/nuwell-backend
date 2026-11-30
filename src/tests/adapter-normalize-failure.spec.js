import { describe, expect, it, vi } from "vitest";

import { markdownAdapter } from "../parsers/formats/markdown/markdown-adapter.js";
import { beamerAdapter } from "../parsers/formats/beamer/beamer-adapter.js";
import { orgAdapter } from "../parsers/formats/org/org-adapter.js";
import { revealHtmlAdapter } from "../parsers/formats/reveal-html/reveal-html-adapter.js";
import { pptxAdapter } from "../parsers/formats/pptx/pptx-adapter.js";
import { odpAdapter } from "../parsers/formats/odp/odp-adapter.js";

describe("W5.3q — Adapter normalize failure tests", () => {
  describe("markdownAdapter", () => {
    const file = {
      originalName: "aula.md",
      extension: "md",
      mimeType: "text/markdown",
    };

    it("falha na validação interna quando slide contém clock com modo inválido", async () => {
      const parsed = {
        parts: [
          {
            content: "clock",
            blocks: [{ type: "clock", duration: 5, mode: "INVALID_MODE" }],
          },
        ],
      };

      await expect(markdownAdapter.normalize({ parsed, file })).rejects.toThrow(
        /^Markdown adapter output validation failed:/,
      );
    });

    it("controle: payload válido não lança e devolve os slides", async () => {
      const parsed = {
        parts: [{ content: "# Slide 1\nConteudo do slide" }],
      };

      const normalized = await markdownAdapter.normalize({ parsed, file });
      expect(normalized.slides).toHaveLength(1);
      expect(normalized.slides[0].type).toBe("markdown");
      expect(normalized.slides[0].content).toContain("Conteudo do slide");
    });

    // NAO VALIDA AQUI: omitir content em um bloco markdown puro não dispara a validação
    // interna porque blocos sem texto são ignorados ou curados com content: ""
    it("comportamento com content ausente no bloco: não lança e produz slides válidos", async () => {
      const parsed = {
        parts: [{ content: "slide", blocks: [{ type: "markdown" }] }],
      };

      const normalized = await markdownAdapter.normalize({ parsed, file });
      expect(normalized.slides).toBeDefined();
    });
  });

  describe("beamerAdapter", () => {
    const file = {
      originalName: "aula.tex",
      extension: "tex",
      mimeType: "application/x-latex",
    };

    it("falha na validação interna quando beamerMeta contém tipo inválido", async () => {
      const parsed = {
        slides: [
          {
            title: "Slide 1",
            content: "Conteudo",
            beamerMeta: {
              title: 12345, // violacao de contrato: presentationTitle deve ser string
            },
          },
        ],
      };

      await expect(beamerAdapter.normalize({ parsed, file })).rejects.toThrow(
        /^Beamer adapter output validation failed:/,
      );
    });

    it("controle: payload válido não lança e devolve os slides", async () => {
      const parsed = {
        slides: [{ title: "Slide 1", content: "Conteudo Beamer" }],
      };

      const normalized = await beamerAdapter.normalize({ parsed, file });
      expect(normalized.slides).toHaveLength(1);
      expect(normalized.slides[0].type).toBe("markdown");
      expect(normalized.slides[0].content).toBe("Conteudo Beamer");
    });

    // NAO VALIDA AQUI: passar { slides: [{ type: 'markdown' }] } sem content
    // não lança porque beamerAdapter chama ParserValidationService.normalizeSlide,
    // que preenche content: "" e title: "Slide 1" por padrão.
    it("comportamento com content omitido: normaliza com default e não lança", async () => {
      const parsed = {
        slides: [{ type: "markdown" }],
      };

      const normalized = await beamerAdapter.normalize({ parsed, file });
      expect(normalized.slides).toHaveLength(1);
      expect(normalized.slides[0].content).toBe("");
      expect(normalized.slides[0].title).toBe("Slide 1");
    });
  });

  describe("orgAdapter", () => {
    const file = {
      originalName: "aula.org",
      extension: "org",
      mimeType: "text/plain",
    };

    it("falha na validação interna quando orgMeta.level é negativo", async () => {
      const parsed = {
        slides: [
          {
            title: "Slide 1",
            content: "Conteudo Org",
            level: -1, // violacao de contrato: level deve ser nonnegative
          },
        ],
      };

      await expect(orgAdapter.normalize({ parsed, file })).rejects.toThrow(
        /^Org adapter output validation failed:/,
      );
    });

    it("controle: payload válido não lança e devolve os slides", async () => {
      const parsed = {
        slides: [{ title: "Slide 1", content: "Conteudo Org", level: 1 }],
      };

      const normalized = await orgAdapter.normalize({ parsed, file });
      expect(normalized.slides).toHaveLength(1);
      expect(normalized.slides[0].type).toBe("markdown");
      expect(normalized.slides[0].orgMeta.level).toBe(1);
    });

    // NAO VALIDA AQUI: passar { slides: [{ type: 'markdown' }] } sem content
    // não lança porque normalizeMarkdownIntermediateSlides usa ParserValidationService.normalizeSlide,
    // curando content para "" e title para "Slide 1".
    it("comportamento com content omitido: normaliza com default e não lança", async () => {
      const parsed = {
        slides: [{ type: "markdown" }],
      };

      const normalized = await orgAdapter.normalize({ parsed, file });
      expect(normalized.slides).toHaveLength(1);
      expect(normalized.slides[0].content).toBe("");
      expect(normalized.slides[0].title).toBe("Slide 1");
    });
  });

  describe("revealHtmlAdapter", () => {
    const file = {
      originalName: "aula.html",
      extension: "html",
      mimeType: "text/html",
    };

    it("falha na validação interna quando revealMeta.slideClass não é string", async () => {
      const parsed = {
        slides: [
          {
            title: "Slide 1",
            content: "Conteudo Reveal",
            slideClass: 12345, // violacao de contrato: slideClass deve ser string
          },
        ],
      };

      await expect(
        revealHtmlAdapter.normalize({ parsed, file }),
      ).rejects.toThrow(/^Reveal HTML adapter output validation failed:/);
    });

    it("controle: payload válido não lança e devolve os slides", async () => {
      const parsed = {
        slides: [
          {
            title: "Slide 1",
            content: "Conteudo Reveal",
            slideClass: "slide-destaque",
          },
        ],
      };

      const normalized = await revealHtmlAdapter.normalize({ parsed, file });
      expect(normalized.slides).toHaveLength(1);
      expect(normalized.slides[0].revealMeta.slideClass).toBe("slide-destaque");
    });

    // NAO VALIDA AQUI: passar { slides: [{ type: 'markdown' }] } sem content
    // não lança porque normalizeMarkdownIntermediateSlides usa ParserValidationService.normalizeSlide,
    // curando content para "" e title para "Slide 1".
    it("comportamento com content omitido: normaliza com default e não lança", async () => {
      const parsed = {
        slides: [{ type: "markdown" }],
      };

      const normalized = await revealHtmlAdapter.normalize({ parsed, file });
      expect(normalized.slides).toHaveLength(1);
      expect(normalized.slides[0].content).toBe("");
      expect(normalized.slides[0].title).toBe("Slide 1");
    });
  });

  describe("pptxAdapter", () => {
    const file = {
      originalName: "aula.pptx",
      extension: "pptx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      fileId: "77777777-7777-4777-8777-777777777777",
    };

    it("falha na validação interna quando layout element tem tipo inválido e não registra asset", async () => {
      const assetRegistry = {
        register: vi.fn(),
        getAssetMetadata: vi.fn(),
      };

      const context = {
        file,
        assetRegistry,
        parsed: {
          slides: [
            {
              title: "Slide 1",
              content: "Conteudo PPTX",
              pptxLayout: {
                elements: [
                  {
                    id: "elem-1",
                    type: "INVALID_ELEMENT_TYPE", // violacao de contrato: deve ser text|image|table|shape
                    role: "body",
                    bounds: { x: 0, y: 0, w: 1, h: 1 },
                  },
                ],
              },
            },
          ],
          assets: [
            {
              path: "ppt/media/image1.png",
              contentType: "image/png",
              base64: Buffer.from("imagem-pptx").toString("base64"),
            },
          ],
        },
      };

      await expect(pptxAdapter.normalize(context)).rejects.toThrow(
        /^PPTX adapter output validation failed:/,
      );

      // Validação interna barrou antes de collectAssets: nenhum asset registrado
      let normalizedResult = null;
      try {
        normalizedResult = await pptxAdapter.normalize(context);
        await pptxAdapter.collectAssets({
          ...context,
          normalized: normalizedResult,
        });
      } catch {
        // Barreira interna capturada
      }

      expect(normalizedResult).toBeNull();
      expect(assetRegistry.register).not.toHaveBeenCalled();
    });

    it("controle: payload válido não lança e collectAssets registra asset", async () => {
      const assetRegistry = {
        register: vi.fn().mockReturnValue("asset-uuid-pptx"),
        getAssetMetadata: vi.fn().mockReturnValue({ width: 100, height: 100 }),
      };

      const context = {
        file,
        assetRegistry,
        parsed: {
          slides: [
            {
              title: "Slide 1",
              content: "Conteudo PPTX",
              pptxLayout: {
                elements: [
                  {
                    id: "elem-1",
                    type: "text",
                    role: "body",
                    bounds: { x: 0, y: 0, w: 1, h: 1 },
                  },
                ],
              },
            },
          ],
          assets: [
            {
              path: "ppt/media/image1.png",
              contentType: "image/png",
              base64: Buffer.from("imagem-pptx").toString("base64"),
            },
          ],
        },
      };

      const normalized = await pptxAdapter.normalize(context);
      expect(normalized.slides).toHaveLength(1);

      const assets = await pptxAdapter.collectAssets({
        ...context,
        normalized,
      });
      expect(assets.length).toBeGreaterThan(0);
      expect(assetRegistry.register).toHaveBeenCalledTimes(1);
    });

    // NAO VALIDA AQUI: passar { slides: [{ type: 'markdown' }] } sem content
    // não lança porque toIntermediatePptxSlide + normalizeMarkdownIntermediateSlides
    // preenchem title: "Slide 1" e content: "".
    it("comportamento com content omitido: normaliza com default e não lança", async () => {
      const parsed = {
        slides: [{ type: "markdown" }],
      };

      const normalized = await pptxAdapter.normalize({ parsed, file });
      expect(normalized.slides).toHaveLength(1);
      expect(normalized.slides[0].content).toBe("");
      expect(normalized.slides[0].title).toBe("Slide 1");
    });
  });

  describe("odpAdapter", () => {
    const file = {
      originalName: "aula.odp",
      extension: "odp",
      mimeType: "application/vnd.oasis.opendocument.presentation",
      fileId: "88888888-8888-4888-8888-888888888888",
    };

    it("falha na validação interna quando layout element tem tipo inválido e não registra asset", async () => {
      const assetRegistry = {
        register: vi.fn(),
        getAssetMetadata: vi.fn(),
      };

      const context = {
        file,
        assetRegistry,
        parsed: {
          slides: [
            {
              title: "Slide 1",
              content: "Conteudo ODP",
              pptxLayout: {
                elements: [
                  {
                    id: "elem-1",
                    type: "INVALID_ELEMENT_TYPE", // violacao de contrato: deve ser text|image|table|shape
                    role: "body",
                    bounds: { x: 0, y: 0, w: 1, h: 1 },
                  },
                ],
              },
            },
          ],
          assets: [
            {
              path: "Pictures/image1.png",
              contentType: "image/png",
              base64: Buffer.from("imagem-odp").toString("base64"),
            },
          ],
        },
      };

      await expect(odpAdapter.normalize(context)).rejects.toThrow(
        /^ODP adapter output validation failed:/,
      );

      // Validação interna barrou antes de collectAssets: nenhum asset registrado
      let normalizedResult = null;
      try {
        normalizedResult = await odpAdapter.normalize(context);
        await odpAdapter.collectAssets({
          ...context,
          normalized: normalizedResult,
        });
      } catch {
        // Barreira interna capturada
      }

      expect(normalizedResult).toBeNull();
      expect(assetRegistry.register).not.toHaveBeenCalled();
    });

    it("controle: payload válido não lança e collectAssets registra asset", async () => {
      const assetRegistry = {
        register: vi.fn().mockReturnValue("asset-uuid-odp"),
        getAssetMetadata: vi.fn().mockReturnValue({ width: 100, height: 100 }),
      };

      const context = {
        file,
        assetRegistry,
        parsed: {
          slides: [
            {
              title: "Slide 1",
              content: "Conteudo ODP",
              pptxLayout: {
                elements: [
                  {
                    id: "elem-1",
                    type: "text",
                    role: "body",
                    bounds: { x: 0, y: 0, w: 1, h: 1 },
                  },
                ],
              },
            },
          ],
          assets: [
            {
              path: "Pictures/image1.png",
              contentType: "image/png",
              base64: Buffer.from("imagem-odp").toString("base64"),
            },
          ],
        },
      };

      const normalized = await odpAdapter.normalize(context);
      expect(normalized.slides).toHaveLength(1);

      const assets = await odpAdapter.collectAssets({ ...context, normalized });
      expect(assets.length).toBeGreaterThan(0);
      expect(assetRegistry.register).toHaveBeenCalledTimes(1);
    });

    // NAO VALIDA AQUI: passar { slides: [{ type: 'markdown' }] } sem content
    // não lança porque toIntermediateOdpSlide + normalizeMarkdownIntermediateSlides
    // preenchem title: "Slide 1" e content: "".
    it("comportamento com content omitido: normaliza com default e não lança", async () => {
      const parsed = {
        slides: [{ type: "markdown" }],
      };

      const normalized = await odpAdapter.normalize({ parsed, file });
      expect(normalized.slides).toHaveLength(1);
      expect(normalized.slides[0].content).toBe("");
      expect(normalized.slides[0].title).toBe("Slide 1");
    });
  });
});
