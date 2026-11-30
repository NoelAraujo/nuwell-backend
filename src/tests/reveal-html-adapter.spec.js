import { describe, expect, it } from "vitest";

import { revealHtmlAdapter } from "../parsers/formats/reveal-html/reveal-html-adapter.js";

const file = {
  originalName: "aula.html",
  extension: "html",
  mimeType: "text/html",
};

// ── Fixtures ────────────────────────────────────────────────────────────────

// A minimal Reveal HTML document with:
//   - a horizontal slide with a CSS class and a data-background-color attribute
//   - a nested vertical slide with a data-transition attribute
const HTML_SECTIONS_WITH_ATTRS = `<!DOCTYPE html>
<html>
<head><title>Aula de Física</title></head>
<body>
<div class="reveal">
  <div class="slides">
    <section class="primary-slide" data-background-color="#123456">
      <h2>Slide Principal</h2>
      <p>Conteúdo do slide horizontal.</p>
      <section data-transition="fade">
        <h3>Sub-slide</h3>
        <p>Conteúdo do sub-slide vertical.</p>
      </section>
    </section>
    <section data-state="special">
      <h2>Outro Slide</h2>
      <p>Sem sub-slides.</p>
    </section>
  </div>
</div>
</body>
</html>`;

// A document with nested sections (horizontal container → vertical children only)
const HTML_VERTICAL_NESTED = `<!DOCTYPE html>
<html>
<head><title>Vertical Test</title></head>
<body>
<div class="reveal">
  <div class="slides">
    <section>
      <section class="vertical-first" data-background-image="bg.png">
        <h2>Slide V1</h2>
        <p>Primeiro slide vertical.</p>
      </section>
      <section class="vertical-second" data-background-image="bg2.png">
        <h2>Slide V2</h2>
        <p>Segundo slide vertical.</p>
      </section>
    </section>
  </div>
</div>
</body>
</html>`;

// ── Tests ────────────────────────────────────────────────────────────────────

describe("revealHtmlAdapter — Phase C: nested section semantics & data-* attributes", () => {
  it("preserves section class in revealMeta.slideClass", async () => {
    const ingestion = await revealHtmlAdapter.ingest({
      buffer: Buffer.from(HTML_SECTIONS_WITH_ATTRS),
    });
    const parsed = await revealHtmlAdapter.parse({ ingestion });
    const normalized = await revealHtmlAdapter.normalize({ parsed, file });

    expect(normalized.slides.length).toBeGreaterThan(0);

    // The first slide has class="primary-slide"
    const firstSlide = normalized.slides[0];
    expect(firstSlide.type).toBe("markdown");
    expect(firstSlide.content).toContain("## Slide Principal");
    expect(firstSlide.revealMeta).toBeDefined();
    expect(firstSlide.revealMeta.slideClass).toBe("primary-slide");
  });

  it("preserves data-* attributes in revealMeta.dataAttributes", async () => {
    const ingestion = await revealHtmlAdapter.ingest({
      buffer: Buffer.from(HTML_SECTIONS_WITH_ATTRS),
    });
    const parsed = await revealHtmlAdapter.parse({ ingestion });
    const normalized = await revealHtmlAdapter.normalize({ parsed, file });

    // The first slide has data-background-color="#123456"
    const firstSlide = normalized.slides[0];
    expect(firstSlide.revealMeta.dataAttributes).toBeDefined();
    expect(firstSlide.revealMeta.dataAttributes["data-background-color"]).toBe(
      "#123456",
    );
  });

  it("preserves data-* attributes on nested vertical sub-slides", async () => {
    const ingestion = await revealHtmlAdapter.ingest({
      buffer: Buffer.from(HTML_SECTIONS_WITH_ATTRS),
    });
    const parsed = await revealHtmlAdapter.parse({ ingestion });
    const normalized = await revealHtmlAdapter.normalize({ parsed, file });

    // The vertical sub-slide has data-transition="fade"
    const subSlide = normalized.slides.find((s) => s.isSubtopic);
    expect(subSlide).toBeDefined();
    expect(subSlide.revealMeta.dataAttributes?.["data-transition"]).toBe(
      "fade",
    );
  });

  it("preserves class and data-background-image on vertical-only sections", async () => {
    const ingestion = await revealHtmlAdapter.ingest({
      buffer: Buffer.from(HTML_VERTICAL_NESTED),
    });
    const parsed = await revealHtmlAdapter.parse({ ingestion });
    const normalized = await revealHtmlAdapter.normalize({ parsed, file });

    expect(normalized.slides.length).toBeGreaterThanOrEqual(2);

    const slide1 = normalized.slides[0];
    expect(slide1.revealMeta.slideClass).toBe("vertical-first");
    expect(slide1.revealMeta.dataAttributes?.["data-background-image"]).toBe(
      "bg.png",
    );

    const slide2 = normalized.slides[1];
    expect(slide2.revealMeta.slideClass).toBe("vertical-second");
    expect(slide2.revealMeta.dataAttributes?.["data-background-image"]).toBe(
      "bg2.png",
    );
  });

  it("data-state attribute on a flat slide is preserved", async () => {
    const ingestion = await revealHtmlAdapter.ingest({
      buffer: Buffer.from(HTML_SECTIONS_WITH_ATTRS),
    });
    const parsed = await revealHtmlAdapter.parse({ ingestion });
    const normalized = await revealHtmlAdapter.normalize({ parsed, file });

    // The last flat section has data-state="special"
    const lastSlide = normalized.slides[normalized.slides.length - 1];
    expect(lastSlide.revealMeta.dataAttributes?.["data-state"]).toBe("special");
  });

  it("routes :::clock directives through markdown intermediary for reveal slides", async () => {
    const normalized = await revealHtmlAdapter.normalize({
      parsed: {
        slides: [
          {
            title: "Dinamica",
            content: [
              ":::clock mode=activity",
              "duration: 2",
              "title: Resolucao em dupla",
              ":::",
            ].join("\n"),
            isSubtopic: true,
            slideClass: "primary-slide",
            dataAttributes: {
              "data-state": "special",
            },
          },
        ],
      },
      file,
    });

    expect(normalized.slides).toHaveLength(1);
    expect(normalized.slides[0]).toEqual(
      expect.objectContaining({
        type: "clock",
        title: "Resolucao em dupla",
        isSubtopic: true,
        revealMeta: {
          slideClass: "primary-slide",
          dataAttributes: {
            "data-state": "special",
          },
        },
        clock: {
          duration: 120,
          title: "Resolucao em dupla",
          mode: "activity",
        },
      }),
    );
  });
});
