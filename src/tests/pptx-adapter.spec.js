import { beforeEach, describe, expect, it } from "vitest";
import JSZip from "jszip";

import { pptxAdapter } from "../parsers/formats/pptx/pptx-adapter.js";
import AssetRegistryService from "../services/AssetRegistryService.js";

// ── Minimal PPTX builder ────────────────────────────────────────────────────
// Builds a valid PPTX zip buffer with one slide containing a title shape and
// a body shape at known absolute EMU positions.
async function buildMinimalPptx({
  titleText = "Título",
  bodyText = "Conteúdo",
  notesText = "",
  layoutName = "Title Slide",
  layoutMatchingName = "",
} = {}) {
  const zip = new JSZip();

  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>
</Types>`,
  );

  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`,
  );

  zip.file(
    "ppt/presentation.xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:sldSz cx="9144000" cy="6858000"/>
  <p:sldIdLst>
    <p:sldId id="256" r:id="rId1"/>
  </p:sldIdLst>
</p:presentation>`,
  );

  zip.file(
    "ppt/_rels/presentation.xml.rels",
    `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
</Relationships>`,
  );

  zip.file(
    "ppt/slideLayouts/slideLayout1.xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<p:sldLayout xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
  xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
  matchingName="${layoutMatchingName}" type="title">
  <p:cSld name="${layoutName}">
    <p:spTree/>
  </p:cSld>
</p:sldLayout>`,
  );

  const notesPart = notesText
    ? `
  <p:notes xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
    xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
    <p:cSld>
      <p:spTree>
        <p:sp>
          <p:txBody>
            <a:bodyPr/>
            <a:p><a:r><a:t>${notesText}</a:t></a:r></a:p>
          </p:txBody>
        </p:sp>
      </p:spTree>
    </p:cSld>
  </p:notes>`
    : null;

  if (notesPart) {
    zip.file("ppt/slides/slide1.xml", buildSlideXml(titleText, bodyText, true));
    zip.file(
      "ppt/slides/_rels/slide1.xml.rels",
      `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide1.xml"/>
</Relationships>`,
    );
    zip.file("ppt/notesSlides/notesSlide1.xml", notesPart);
  } else {
    zip.file(
      "ppt/slides/slide1.xml",
      buildSlideXml(titleText, bodyText, false),
    );
    zip.file(
      "ppt/slides/_rels/slide1.xml.rels",
      `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
</Relationships>`,
    );
  }

  return zip.generateAsync({ type: "nodebuffer" });
}

function buildSlideXml(titleText, bodyText) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
  xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:cSld>
    <p:spTree>
      <p:sp>
        <p:nvSpPr>
          <p:nvPr><p:ph type="title"/></p:nvPr>
        </p:nvSpPr>
        <p:spPr>
          <a:xfrm><a:off x="457200" y="274638"/><a:ext cx="8229600" cy="1143000"/></a:xfrm>
        </p:spPr>
        <p:txBody>
          <a:bodyPr/>
          <a:p><a:r><a:t>${titleText}</a:t></a:r></a:p>
        </p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr>
          <p:nvPr><p:ph idx="1"/></p:nvPr>
        </p:nvSpPr>
        <p:spPr>
          <a:xfrm><a:off x="457200" y="1600200"/><a:ext cx="8229600" cy="4525963"/></a:xfrm>
        </p:spPr>
        <p:txBody>
          <a:bodyPr/>
          <a:p><a:r><a:t>${bodyText}</a:t></a:r></a:p>
        </p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:sld>`;
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe("pptxAdapter", () => {
  beforeEach(() => {
    AssetRegistryService.clear();
  });

  it("registers embedded PPTX assets and deduplicates them by content", async () => {
    const fileId = "77777777-7777-4777-8777-777777777777";
    const sharedBuffer = Buffer.from("pptx-embedded-image");
    const base64 = sharedBuffer.toString("base64");

    const assets = await pptxAdapter.collectAssets({
      file: { fileId },
      assetRegistry: AssetRegistryService,
      parsed: {
        assets: [
          {
            path: "ppt/media/image1.png",
            contentType: "image/png",
            base64,
          },
          {
            path: "ppt/media/image2.png",
            contentType: "image/png",
            base64,
          },
        ],
      },
    });

    expect(assets).toHaveLength(2);
    expect(assets[0].assetId).toBe(assets[1].assetId);
    expect(assets[0]).toEqual(
      expect.objectContaining({
        name: "ppt/media/image1.png",
        origin: "embedded",
        status: "generated",
        resolvedUrl: `localasset://${assets[0].assetId}`,
        mimeType: "image/png",
        sizeBytes: sharedBuffer.length,
      }),
    );

    const metadata = AssetRegistryService.getAssetMetadata(assets[0].assetId);
    expect(metadata).toBeTruthy();
    expect(metadata.usage.parsers).toContain("pptx");
    expect(metadata.usage.sourceFileIds).toContain(fileId);
    expect(AssetRegistryService.listAssets()).toHaveLength(1);
  });

  it("preserves canonical layout elements with normalized bounds in pptxMeta.layout", async () => {
    const pptxBuffer = await buildMinimalPptx({
      titleText: "Aula 1",
      bodyText: "Introdução à Física",
    });
    const file = {
      originalName: "aula.pptx",
      extension: "pptx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    };

    const ingestion = await pptxAdapter.ingest({ buffer: pptxBuffer });
    const parsed = await pptxAdapter.parse({ ingestion });
    const normalized = await pptxAdapter.normalize({ parsed, file });

    expect(normalized.slides.length).toBeGreaterThan(0);
    const slide = normalized.slides[0];
    expect(slide.type).toBe("markdown");
    expect(slide.pptxMeta).toBeDefined();

    const layout = slide.pptxMeta.layout;
    expect(layout).toBeDefined();
    expect(layout.slideSize).toMatchObject({ cx: 9144000, cy: 6858000 });

    // There must be at least two text elements: the title and the body
    const elements = layout.elements;
    expect(Array.isArray(elements)).toBe(true);
    expect(elements.length).toBeGreaterThanOrEqual(2);

    const titleEl = elements.find((el) => el.role === "title");
    expect(titleEl).toBeDefined();
    expect(titleEl.text).toBe("Aula 1");
    expect(titleEl.bounds).toMatchObject({
      x: expect.any(Number),
      y: expect.any(Number),
      w: expect.any(Number),
      h: expect.any(Number),
    });
    // Bounds must be normalized fractions (0–1)
    expect(titleEl.bounds.x).toBeGreaterThanOrEqual(0);
    expect(titleEl.bounds.x).toBeLessThanOrEqual(1);
    expect(titleEl.bounds.w).toBeGreaterThan(0);
    expect(titleEl.bounds.w).toBeLessThanOrEqual(1);

    const bodyEl = elements.find((el) => el.role === "body");
    expect(bodyEl).toBeDefined();
    expect(bodyEl.text).toBe("Introdução à Física");
  });

  it("surfaces speaker notes in pptxMeta.speakerNotes instead of silently dropping them", async () => {
    const pptxBuffer = await buildMinimalPptx({
      titleText: "Slide com notas",
      bodyText: "Conteúdo",
      notesText: "Lembre de falar sobre o exemplo prático aqui.",
    });
    const file = {
      originalName: "aula.pptx",
      extension: "pptx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    };

    const ingestion = await pptxAdapter.ingest({ buffer: pptxBuffer });
    const parsed = await pptxAdapter.parse({ ingestion });
    const normalized = await pptxAdapter.normalize({ parsed, file });

    expect(normalized.slides.length).toBeGreaterThan(0);
    const slide = normalized.slides[0];
    expect(slide.pptxMeta.speakerNotes).toBe(
      "Lembre de falar sobre o exemplo prático aqui.",
    );
  });

  it("extracts layoutName from slide layout common-slide metadata when matchingName is empty", async () => {
    const pptxBuffer = await buildMinimalPptx({
      titleText: "Aula 1",
      bodyText: "Introdução à Física",
      layoutName: "Title Slide",
      layoutMatchingName: "",
    });
    const file = {
      originalName: "aula.pptx",
      extension: "pptx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    };

    const ingestion = await pptxAdapter.ingest({ buffer: pptxBuffer });
    const parsed = await pptxAdapter.parse({ ingestion });
    const normalized = await pptxAdapter.normalize({ parsed, file });

    expect(normalized.slides[0].pptxMeta.layoutName).toBe("Title Slide");
  });

  it("routes :::clock directives through markdown intermediary for pptx slides", async () => {
    const file = {
      originalName: "clock.pptx",
      extension: "pptx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    };
    const normalized = await pptxAdapter.normalize({
      parsed: {
        slides: [
          {
            title: "Intervalo",
            markdown: [
              ":::clock mode=break",
              "duration: 3",
              "title: Pausa rapida",
              "note: Volte no horario combinado.",
              ":::",
            ].join("\n"),
            backgroundColor: "#ffffff",
            notesText: "Avisar turma sobre retorno.",
            pptxLayout: {
              layoutName: "Title Slide",
              slideSize: { cx: 9144000, cy: 6858000 },
              elements: [],
            },
          },
        ],
        assets: [],
      },
      file,
    });

    expect(normalized.slides).toHaveLength(1);
    expect(normalized.slides[0]).toEqual(
      expect.objectContaining({
        type: "clock",
        title: "Pausa rapida",
        pptxMeta: expect.objectContaining({
          layoutName: "Title Slide",
          backgroundColor: "#ffffff",
          speakerNotes: "Avisar turma sobre retorno.",
        }),
        clock: expect.objectContaining({
          duration: 180,
          title: "Pausa rapida",
          mode: "break",
          note: "Volte no horario combinado.",
        }),
      }),
    );
  });

  it("preserves table column alignments in pptxMeta.layout element columnAlignments", async () => {
    // Build a PPTX with one slide that contains a 2-column table where the
    // second column is center-aligned (algn="ctr").
    const zip = new JSZip();

    zip.file(
      "[Content_Types].xml",
      `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>
</Types>`,
    );

    zip.file(
      "_rels/.rels",
      `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`,
    );

    zip.file(
      "ppt/presentation.xml",
      `<?xml version="1.0" encoding="UTF-8"?>
<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:sldSz cx="9144000" cy="6858000"/>
  <p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst>
</p:presentation>`,
    );

    zip.file(
      "ppt/_rels/presentation.xml.rels",
      `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
</Relationships>`,
    );

    zip.file(
      "ppt/slides/_rels/slide1.xml.rels",
      `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>`,
    );

    // Slide with a graphicFrame containing a table with 2 columns:
    //   col 0: no explicit alignment (defaults to null)
    //   col 1: algn="ctr" (center)
    zip.file(
      "ppt/slides/slide1.xml",
      `<?xml version="1.0" encoding="UTF-8"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
  xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:cSld>
    <p:spTree>
      <p:graphicFrame>
        <p:xfrm><a:off x="457200" y="1143000"/><a:ext cx="3657600" cy="2286000"/></p:xfrm>
        <a:graphic>
          <a:graphicData>
            <a:tbl>
              <a:tr>
                <a:tc><a:txBody><a:bodyPr/><a:p><a:pPr/><a:r><a:t>Coluna A</a:t></a:r></a:p></a:txBody></a:tc>
                <a:tc><a:txBody><a:bodyPr/><a:p><a:pPr algn="ctr"/><a:r><a:t>Coluna B</a:t></a:r></a:p></a:txBody></a:tc>
              </a:tr>
              <a:tr>
                <a:tc><a:txBody><a:bodyPr/><a:p><a:r><a:t>Valor 1</a:t></a:r></a:p></a:txBody></a:tc>
                <a:tc><a:txBody><a:bodyPr/><a:p><a:pPr algn="ctr"/><a:r><a:t>42</a:t></a:r></a:p></a:txBody></a:tc>
              </a:tr>
            </a:tbl>
          </a:graphicData>
        </a:graphic>
      </p:graphicFrame>
    </p:spTree>
  </p:cSld>
</p:sld>`,
    );

    const pptxBuffer = await zip.generateAsync({ type: "nodebuffer" });
    const file = {
      originalName: "tabela.pptx",
      extension: "pptx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    };

    const ingestion = await pptxAdapter.ingest({ buffer: pptxBuffer });
    const parsed = await pptxAdapter.parse({ ingestion });
    const normalized = await pptxAdapter.normalize({ parsed, file });

    const slide = normalized.slides[0];
    const elements = slide.pptxMeta?.layout?.elements ?? [];
    const tableEl = elements.find((el) => el.type === "table");

    expect(tableEl).toBeDefined();
    expect(tableEl.rows).toEqual([
      ["Coluna A", "Coluna B"],
      ["Valor 1", "42"],
    ]);
    // Column 0 has no explicit alignment → null; column 1 is center
    expect(tableEl.columnAlignments).toEqual([null, "center"]);
  });

  it("ignores empty OOXML table rows instead of materializing blank layout rows", async () => {
    const zip = new JSZip();

    zip.file(
      "[Content_Types].xml",
      `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>
</Types>`,
    );

    zip.file(
      "_rels/.rels",
      `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`,
    );

    zip.file(
      "ppt/presentation.xml",
      `<?xml version="1.0" encoding="UTF-8"?>
<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:sldSz cx="9144000" cy="6858000"/>
  <p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst>
</p:presentation>`,
    );

    zip.file(
      "ppt/_rels/presentation.xml.rels",
      `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
</Relationships>`,
    );

    zip.file(
      "ppt/slides/_rels/slide1.xml.rels",
      `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>`,
    );

    zip.file(
      "ppt/slides/slide1.xml",
      `<?xml version="1.0" encoding="UTF-8"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
  xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:cSld>
    <p:spTree>
      <p:graphicFrame>
        <p:xfrm><a:off x="457200" y="1143000"/><a:ext cx="3657600" cy="2286000"/></p:xfrm>
        <a:graphic>
          <a:graphicData>
            <a:tbl>
              <a:tr>
                <a:tc><a:txBody><a:bodyPr/><a:p><a:r><a:t>Coluna A</a:t></a:r></a:p></a:txBody></a:tc>
                <a:tc><a:txBody><a:bodyPr/><a:p><a:pPr algn="ctr"/><a:r><a:t>Coluna B</a:t></a:r></a:p></a:txBody></a:tc>
              </a:tr>
              <a:tr/>
              <a:tr>
                <a:tc><a:txBody><a:bodyPr/><a:p><a:r><a:t>Valor 1</a:t></a:r></a:p></a:txBody></a:tc>
                <a:tc><a:txBody><a:bodyPr/><a:p><a:pPr algn="ctr"/><a:r><a:t>42</a:t></a:r></a:p></a:txBody></a:tc>
              </a:tr>
            </a:tbl>
          </a:graphicData>
        </a:graphic>
      </p:graphicFrame>
    </p:spTree>
  </p:cSld>
</p:sld>`,
    );

    const pptxBuffer = await zip.generateAsync({ type: "nodebuffer" });
    const file = {
      originalName: "tabela-com-linha-vazia.pptx",
      extension: "pptx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    };

    const ingestion = await pptxAdapter.ingest({ buffer: pptxBuffer });
    const parsed = await pptxAdapter.parse({ ingestion });
    const normalized = await pptxAdapter.normalize({ parsed, file });

    const slide = normalized.slides[0];
    const elements = slide.pptxMeta?.layout?.elements ?? [];
    const tableEl = elements.find((el) => el.type === "table");

    expect(tableEl).toBeDefined();
    expect(tableEl.rows).toEqual([
      ["Coluna A", "Coluna B"],
      ["Valor 1", "42"],
    ]);
    expect(tableEl.columnAlignments).toEqual([null, "center"]);
  });

  it("preserves multi-paragraph table cells in layout rows and markdown tables", async () => {
    const zip = new JSZip();

    zip.file(
      "[Content_Types].xml",
      `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>
</Types>`,
    );

    zip.file(
      "_rels/.rels",
      `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`,
    );

    zip.file(
      "ppt/presentation.xml",
      `<?xml version="1.0" encoding="UTF-8"?>
<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:sldSz cx="9144000" cy="6858000"/>
  <p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst>
</p:presentation>`,
    );

    zip.file(
      "ppt/_rels/presentation.xml.rels",
      `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
</Relationships>`,
    );

    zip.file(
      "ppt/slides/_rels/slide1.xml.rels",
      `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>`,
    );

    zip.file(
      "ppt/slides/slide1.xml",
      `<?xml version="1.0" encoding="UTF-8"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
  xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:cSld>
    <p:spTree>
      <p:graphicFrame>
        <p:xfrm><a:off x="457200" y="1143000"/><a:ext cx="3657600" cy="2286000"/></p:xfrm>
        <a:graphic>
          <a:graphicData>
            <a:tbl>
              <a:tr>
                <a:tc>
                  <a:txBody>
                    <a:bodyPr/>
                    <a:p><a:r><a:t>Primeira linha</a:t></a:r></a:p>
                    <a:p><a:r><a:t>Segunda linha</a:t></a:r></a:p>
                  </a:txBody>
                </a:tc>
                <a:tc><a:txBody><a:bodyPr/><a:p><a:r><a:t>Coluna B</a:t></a:r></a:p></a:txBody></a:tc>
              </a:tr>
              <a:tr>
                <a:tc><a:txBody><a:bodyPr/><a:p><a:r><a:t>Valor 1</a:t></a:r></a:p></a:txBody></a:tc>
                <a:tc><a:txBody><a:bodyPr/><a:p><a:r><a:t>42</a:t></a:r></a:p></a:txBody></a:tc>
              </a:tr>
            </a:tbl>
          </a:graphicData>
        </a:graphic>
      </p:graphicFrame>
    </p:spTree>
  </p:cSld>
</p:sld>`,
    );

    const pptxBuffer = await zip.generateAsync({ type: "nodebuffer" });
    const file = {
      originalName: "tabela-multilinha.pptx",
      extension: "pptx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    };

    const ingestion = await pptxAdapter.ingest({ buffer: pptxBuffer });
    const parsed = await pptxAdapter.parse({ ingestion });
    const normalized = await pptxAdapter.normalize({ parsed, file });

    const slide = normalized.slides[0];
    const elements = slide.pptxMeta?.layout?.elements ?? [];
    const tableEl = elements.find((el) => el.type === "table");

    expect(tableEl).toBeDefined();
    expect(tableEl.rows[0][0]).toBe("Primeira linha\nSegunda linha");
    expect(slide.content).toContain("Primeira linha<br>Segunda linha");
  });

  it("every layout image src path is covered by a registered asset in collectAssets", async () => {
    // Build a PPTX with one embedded image referenced in a picture shape.
    const zip = new JSZip();

    const imgBytes = Buffer.from("PNG_FAKE_BYTES");

    zip.file(
      "[Content_Types].xml",
      `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>
</Types>`,
    );

    zip.file(
      "_rels/.rels",
      `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`,
    );

    zip.file(
      "ppt/presentation.xml",
      `<?xml version="1.0" encoding="UTF-8"?>
<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:sldSz cx="9144000" cy="6858000"/>
  <p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst>
</p:presentation>`,
    );

    zip.file(
      "ppt/_rels/presentation.xml.rels",
      `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
</Relationships>`,
    );

    zip.file(
      "ppt/slides/_rels/slide1.xml.rels",
      `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/diagram.png"/>
</Relationships>`,
    );

    zip.file("ppt/media/diagram.png", imgBytes);

    zip.file(
      "ppt/slides/slide1.xml",
      `<?xml version="1.0" encoding="UTF-8"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
  xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:cSld>
    <p:spTree>
      <p:pic>
        <p:nvPicPr><p:nvPr/></p:nvPicPr>
        <p:blipFill><a:blip r:embed="rId2"/></p:blipFill>
        <p:spPr>
          <a:xfrm><a:off x="914400" y="685800"/><a:ext cx="3657600" cy="2743200"/></a:xfrm>
        </p:spPr>
      </p:pic>
    </p:spTree>
  </p:cSld>
</p:sld>`,
    );

    const pptxBuffer = await zip.generateAsync({ type: "nodebuffer" });
    const file = {
      originalName: "imagens.pptx",
      extension: "pptx",
      fileId: "test-file-id",
      mimeType:
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    };

    const ingestion = await pptxAdapter.ingest({ buffer: pptxBuffer });
    const parsed = await pptxAdapter.parse({ ingestion });

    // Every image src in the layout must appear as an asset path in parsed.assets
    const assetPaths = new Set((parsed.assets || []).map((a) => a.path));
    for (const slide of parsed.slides) {
      for (const el of slide.pptxLayout?.elements ?? []) {
        if (el.type === "image" && el.src) {
          expect(assetPaths.has(el.src)).toBe(true);
        }
      }
    }

    // collectAssets must register the image with a stable UUID
    const collectedAssets = await pptxAdapter.collectAssets({
      parsed,
      file,
      assetRegistry: AssetRegistryService,
    });
    expect(collectedAssets.length).toBeGreaterThan(0);
    const assetNames = collectedAssets.map((a) => a.name);
    expect(assetNames).toContain("ppt/media/diagram.png");

    // emitDiagnostics must produce no warnings for this clean PPTX
    const diagnostics = await pptxAdapter.emitDiagnostics({ parsed });
    const warnings = diagnostics.filter(
      (d) => d.code === "PPTX_UNREGISTERED_LAYOUT_IMAGES",
    );
    expect(warnings).toHaveLength(0);
  });

  it("promotes a textbox whose only content is a URL to a standalone-url-image element without duplicating it in the body", async () => {
    // Regression test for gato.pptx: a textbox with ONLY the URL must become
    // a layout image element AND must NOT also appear as body text.
    const url = "https://c.tenor.com/Um9OilVICcYAAAAd/tenor.gif";
    const zip = new JSZip();
    zip.file(
      "[Content_Types].xml",
      `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>
</Types>`,
    );
    zip.file(
      "_rels/.rels",
      `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`,
    );
    zip.file(
      "ppt/presentation.xml",
      `<?xml version="1.0" encoding="UTF-8"?>
<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:sldSz cx="9144000" cy="6858000"/>
  <p:sldIdLst>
    <p:sldId id="256" r:id="rId1"/>
  </p:sldIdLst>
</p:presentation>`,
    );
    zip.file(
      "ppt/_rels/presentation.xml.rels",
      `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
</Relationships>`,
    );
    zip.file(
      "ppt/slides/slide1.xml",
      `<?xml version="1.0" encoding="UTF-8"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
  xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="2" name="TextBox 2"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>
        <p:spPr>
          <a:xfrm><a:off x="350000" y="350000"/><a:ext cx="3000000" cy="500000"/></a:xfrm>
          <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
        </p:spPr>
        <p:txBody>
          <a:bodyPr wrap="square" rtlCol="0"/>
          <a:lstStyle/>
          <a:p><a:r><a:rPr i="0" b="0"/><a:t>${url}</a:t></a:r></a:p>
        </p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:sld>`,
    );

    const buffer = await zip.generateAsync({ type: "nodebuffer" });
    const file = {
      originalName: "gato.pptx",
      extension: "pptx",
      fileId: "gato-test-file",
      mimeType:
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    };

    const ingestion = await pptxAdapter.ingest({ buffer });
    const parsed = await pptxAdapter.parse({ ingestion });
    const normalized = await pptxAdapter.normalize({
      parsed,
      file,
      tikzRenderer: async () => "<span>x</span>",
      parseSettings: {},
    });

    const slide = normalized.slides[0];

    // O frontend atual NAO renderiza pptxMeta.layout.elements (gap
    // arquitetural conhecido). Para evitar slide em branco, o adapter
    // sintetiza o body markdown como `![url](url)` E remove o
    // standalone-url-image element do layout (sem duplicacao visual).
    // Quando o frontend passar a renderizar layout elements, basta
    // remover o bloco "sintetiza body" no pptx-adapter.normalize que
    // o caminho via layout volta a funcionar.
    expect(slide.content).toBe(`![${url}](${url})`);

    // O layout element standalone-url-image foi consumido: removido do
    // layout para evitar render duplicado.
    const imageElement = (slide.pptxMeta.layout?.elements || []).find(
      (el) => el.role === "standalone-url-image",
    );
    expect(imageElement).toBeUndefined();

    // collectAssets registra a ref mesmo com layout element removido.
    const collectedAssets = await pptxAdapter.collectAssets({
      parsed,
      file,
    });
    expect(collectedAssets.map((a) => a.name)).toContain(url);
  });
});

describe("pptx-adapter: video embed em textbox standalone", () => {
  it("textbox com URL de YouTube vira cartao md-video-embed (nao ![gif])", async () => {
    const url = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
    const zip = new JSZip();
    zip.file(
      "[Content_Types].xml",
      `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>
</Types>`,
    );
    zip.file(
      "_rels/.rels",
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/></Relationships>`,
    );
    zip.file(
      "ppt/presentation.xml",
      `<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldSz cx="9144000" cy="6858000"/><p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst></p:presentation>`,
    );
    zip.file(
      "ppt/_rels/presentation.xml.rels",
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/></Relationships>`,
    );
    zip.file(
      "ppt/slides/slide1.xml",
      `<?xml version="1.0" encoding="UTF-8"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <p:cSld><p:spTree>
    <p:sp><p:nvSpPr><p:cNvPr id="2" name="TextBox"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>
    <p:spPr><a:xfrm><a:off x="350000" y="350000"/><a:ext cx="3000000" cy="500000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
    <p:txBody><a:bodyPr wrap="square" rtlCol="0"/><a:lstStyle/>
    <a:p><a:r><a:rPr i="0" b="0"/><a:t>${url}</a:t></a:r></a:p>
    </p:txBody></p:sp></p:spTree></p:cSld></p:sld>`,
    );

    const buffer = await zip.generateAsync({ type: "nodebuffer" });
    const file = {
      originalName: "video-box.pptx",
      extension: "pptx",
      fileId: "vid-test-file",
      mimeType:
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    };

    const ingestion = await pptxAdapter.ingest({ buffer });
    const parsed = await pptxAdapter.parse({ ingestion });
    const normalized = await pptxAdapter.normalize({
      parsed,
      file,
      tikzRenderer: async () => "(tikz)",
      parseSettings: {},
    });

    const slide = normalized.slides[0];
    expect(slide.content).toContain("md-video md-video-embed");
    expect(slide.content).toContain("youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(slide.content).not.toMatch(/^!\[/);

    const collectedAssets = await pptxAdapter.collectAssets({ parsed, file });
    // A URL do video aparece como asset (remoto, embed), mas nada e' baixado.
    expect(collectedAssets.map((a) => a.name)).toContain(url);
  });
});
