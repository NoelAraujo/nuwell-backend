import { beforeEach, describe, expect, it } from "vitest";

import { odpAdapter } from "../parsers/formats/odp/odp-adapter.js";
import AssetRegistryService from "../services/AssetRegistryService.js";
import { buildOdp, defaultStylesXml, textFrameXml } from "./fixtures/odp.js";

const FILE = {
  originalName: "aula.odp",
  extension: "odp",
  mimeType: "application/vnd.oasis.opendocument.presentation",
  fileId: "77777777-7777-4777-8777-777777777777",
};

describe("odpAdapter", () => {
  beforeEach(() => {
    AssetRegistryService.clear();
  });

  it("registra assets embutidos e deduplica por conteúdo", async () => {
    const sharedBuffer = Buffer.from("odp-embedded-image");
    const base64 = sharedBuffer.toString("base64");

    const assets = await odpAdapter.collectAssets({
      file: FILE,
      assetRegistry: AssetRegistryService,
      parsed: {
        assets: [
          { path: "Pictures/image1.png", contentType: "image/png", base64 },
          { path: "Pictures/image2.png", contentType: "image/png", base64 },
        ],
      },
    });

    expect(assets).toHaveLength(2);
    // Mesmo conteúdo → mesmo assetId (dedupe por hash de conteúdo).
    expect(assets[0].assetId).toBe(assets[1].assetId);
    expect(assets[0]).toEqual(
      expect.objectContaining({
        name: "Pictures/image1.png",
        origin: "embedded",
        status: "generated",
        resolvedUrl: `localasset://${assets[0].assetId}`,
        mimeType: "image/png",
        sizeBytes: sharedBuffer.length,
      }),
    );

    const metadata = AssetRegistryService.getAssetMetadata(assets[0].assetId);
    expect(metadata).toBeTruthy();
    expect(metadata.usage.parsers).toContain("odp");
    expect(metadata.usage.sourceFileIds).toContain(FILE.fileId);
    expect(AssetRegistryService.listAssets()).toHaveLength(1);
  });

  it("normaliza via markdown intermediário preservando pptxMeta", async () => {
    const buffer = await buildOdp({
      pages: [
        `<draw:page draw:name="page1" draw:master-page-name="BLANK">`,
        textFrameXml({
          class: "title",
          body: `<text:p><text:span>Aula de física</text:span></text:p>`,
        }),
        textFrameXml({
          class: "outline",
          body: `<text:p><text:span>Conteúdo do slide</text:span></text:p>`,
        }),
        `</draw:page>`,
      ],
    });

    const ingestion = await odpAdapter.ingest({ buffer });
    const parsed = await odpAdapter.parse({ ingestion });
    const normalized = await odpAdapter.normalize({ parsed, file: FILE });

    expect(normalized.slides).toHaveLength(1);
    const slide = normalized.slides[0];
    expect(slide.type).toBe("markdown");
    expect(slide.title).toBe("Aula de física");
    expect(slide.content).toContain("Conteúdo do slide");
    expect(slide.pptxMeta).toMatchObject({
      layoutName: "BLANK",
      backgroundColor: "#ffffff",
      layout: {
        slideSize: { cx: 960, cy: 540 },
      },
    });
    expect(slide.pptxMeta.layout.elements.length).toBeGreaterThan(0);
    const titleElement = slide.pptxMeta.layout.elements.find(
      (el) => el.role === "title",
    );
    expect(titleElement.text).toBe("Aula de física");
  });

  it("sintetiza body markdown para textbox standalone-url-image", async () => {
    const buffer = await buildOdp({
      pages: [
        `<draw:page draw:name="page1" draw:master-page-name="BLANK">`,
        textFrameXml({
          class: "outline",
          body: `<text:p><text:span>https://c.tenor.com/Um9OilVICcYAAAAd/tenor.gif</text:span></text:p>`,
        }),
        `</draw:page>`,
      ],
    });

    const ingestion = await odpAdapter.ingest({ buffer });
    const parsed = await odpAdapter.parse({ ingestion });
    const normalized = await odpAdapter.normalize({ parsed, file: FILE });

    const slide = normalized.slides[0];
    expect(slide.content).toContain(
      "![https://c.tenor.com/Um9OilVICcYAAAAd/tenor.gif](https://c.tenor.com/Um9OilVICcYAAAAd/tenor.gif)",
    );
    // Elemento promovido é removido do layout para não duplicar a imagem.
    const urlElements = slide.pptxMeta.layout.elements.filter(
      (el) => el.role === "standalone-url-image",
    );
    expect(urlElements).toHaveLength(0);
  });

  it("coleta refs de URLs standalone para download remoto", async () => {
    const assets = await odpAdapter.collectAssets({
      file: FILE,
      parsed: {
        slides: [
          {
            title: "Slide 1",
            markdown: "",
            pptxLayout: {
              elements: [
                {
                  type: "image",
                  role: "standalone-url-image",
                  src: "https://exemplo.com/img.gif",
                },
              ],
            },
          },
        ],
      },
    });

    expect(assets).toHaveLength(1);
    expect(assets[0].name).toBe("https://exemplo.com/img.gif");
  });

  it("emitDiagnostics aponta imagens de layout não registradas", async () => {
    const diagnostics = await odpAdapter.emitDiagnostics({
      parsed: {
        assets: [{ path: "Pictures/existe.png" }],
        slides: [
          {
            pptxLayout: {
              elements: [
                { type: "image", src: "Pictures/existe.png" },
                { type: "image", src: "Pictures/desaparecida.png" },
              ],
            },
          },
        ],
      },
    });

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      level: "warning",
      code: "ODP_UNREGISTERED_LAYOUT_IMAGES",
    });
    expect(diagnostics[0].data.paths).toContain("Pictures/desaparecida.png");
  });

  it("gera tabela para colunas lado a lado (motor de layout)", async () => {
    const buffer = await buildOdp({
      pages: [
        `<draw:page draw:name="p1" draw:master-page-name="BLANK">`,
        textFrameXml({
          class: "outline",
          x: "1cm",
          y: "6cm",
          width: "10cm",
          height: "8cm",
          body: `<text:p><text:span>Coluna esquerda</text:span></text:p>`,
        }),
        textFrameXml({
          class: "outline",
          x: "13cm",
          y: "6cm",
          width: "10cm",
          height: "8cm",
          body: `<text:p><text:span>Coluna direita</text:span></text:p>`,
        }),
        `</draw:page>`,
      ],
    });

    const ingestion = await odpAdapter.ingest({ buffer });
    const parsed = await odpAdapter.parse({ ingestion });
    const normalized = await odpAdapter.normalize({ parsed, file: FILE });
    const content = normalized.slides[0].content;

    expect(content).toMatch(/\|\s*---\s*\|\s*---\s*\|/);
    expect(content).toContain("Coluna esquerda");
    expect(content).toContain("Coluna direita");
  });

  it("preserva tabela real (table:table) no markdown do motor", async () => {
    const buffer = await buildOdp({
      pages: [
        `<draw:page draw:name="p1" draw:master-page-name="BLANK">`,
        textFrameXml({
          class: "title",
          x: "1cm",
          y: "1cm",
          width: "20cm",
          height: "2cm",
          body: `<text:p><text:span>DADOS</text:span></text:p>`,
        }),
        `<draw:frame draw:name="Tabela 1" presentation:class="table" svg:x="1cm" svg:y="5cm" svg:width="20cm" svg:height="8cm">`,
        `<table:table>`,
        `<table:table-row><table:table-cell><text:p>Area</text:p></table:table-cell><table:table-cell><text:p>Impacto</text:p></table:table-cell></table:table-row>`,
        `<table:table-row><table:table-cell><text:p>Eye contact</text:p></table:table-cell><table:table-cell><text:p>80%</text:p></table:table-cell></table:table-row>`,
        `</table:table>`,
        `</draw:frame>`,
        `</draw:page>`,
      ],
    });

    const ingestion = await odpAdapter.ingest({ buffer });
    const parsed = await odpAdapter.parse({ ingestion });
    const normalized = await odpAdapter.normalize({ parsed, file: FILE });
    const content = normalized.slides[0].content;

    expect(content).toContain("## DADOS");
    expect(content).toContain("| Area | Impacto |");
    expect(content).toContain("| Eye contact | 80% |");
  });

  it("probe aceita apenas extensão odp", async () => {
    expect(await odpAdapter.probe({ file: { extension: "odp" } })).toBe(true);
    expect(await odpAdapter.probe({ file: { extension: "pptx" } })).toBe(false);
    expect(await odpAdapter.probe({ file: { extension: "" } })).toBe(false);
  });

  it("roda o ciclo completo em um ODP com várias páginas", async () => {
    const buffer = await buildOdp({
      stylesXml: defaultStylesXml({ backgroundColor: "#ffffff" }),
      pages: [
        `<draw:page draw:name="p1" draw:master-page-name="BLANK">${textFrameXml(
          {
            class: "title",
            body: `<text:p>Slide um</text:p>`,
          },
        )}</draw:page>`,
        `<draw:page draw:name="p2" draw:master-page-name="TITLE">${textFrameXml(
          {
            class: "title",
            body: `<text:p>Slide dois</text:p>`,
          },
        )}</draw:page>`,
      ],
    });

    const ingestion = await odpAdapter.ingest({ buffer });
    const parsed = await odpAdapter.parse({ ingestion });
    const normalized = await odpAdapter.normalize({ parsed, file: FILE });

    expect(normalized.slides).toHaveLength(2);
    expect(normalized.slides[0].title).toBe("Slide um");
    expect(normalized.slides[1].title).toBe("Slide dois");
  });
});
