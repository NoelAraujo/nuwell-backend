import { describe, it, expect } from "vitest";

import { parseOdp } from "../parsers/formats/odp/odp-parser.js";
import {
  prepareSlides,
  renderDeckMarkdown,
} from "../parsers/formats/shared/layout-engine.js";
import {
  buildOdp,
  defaultStylesXml,
  textFrameXml,
  imageFrameXml,
} from "./fixtures/odp.js";

describe("parseOdp", () => {
  it("extrai título, corpo, lista e notas do apresentador", async () => {
    const buffer = await buildOdp({
      stylesXml: defaultStylesXml({ backgroundColor: "#ffffff" }),
      pages: [
        `<draw:page draw:name="page1" draw:style-name="dp1" draw:master-page-name="BLANK">`,
        textFrameXml({
          class: "title",
          x: "1cm",
          y: "1cm",
          width: "23cm",
          height: "3cm",
          body: `<text:p text:style-name="P1"><text:span>Meu título</text:span></text:p>`,
        }),
        textFrameXml({
          class: "outline",
          x: "1cm",
          y: "5cm",
          width: "23cm",
          height: "6cm",
          body: `
            <text:p text:style-name="P1"><text:span>Primeira linha</text:span></text:p>
            <text:list text:style-name="L1">
              <text:list-item><text:p><text:span>Bullet 1</text:span></text:p></text:list-item>
              <text:list-item><text:p><text:span>Bullet 2</text:span></text:p></text:list-item>
            </text:list>`,
        }),
        `<presentation:notes draw:style-name="dp2">`,
        `<draw:frame presentation:class="notes"><draw:text-box><text:p><text:span>Nota do professor</text:span></text:p></draw:text-box></draw:frame>`,
        `</presentation:notes>`,
        `</draw:page>`,
      ],
    });

    const parsed = await parseOdp(buffer);
    expect(parsed.slides).toHaveLength(1);

    const slide = parsed.slides[0];
    expect(slide.title).toBe("Meu título");
    expect(slide.markdown).toContain("Primeira linha");
    expect(slide.markdown).toContain("- Bullet 1");
    expect(slide.markdown).toContain("- Bullet 2");
    expect(slide.notesText).toBe("Nota do professor");
    expect(slide.pptxLayout.layoutName).toBe("BLANK");
    expect(slide.pptxLayout.slideSize).toEqual({ cx: 960, cy: 540 });
  });

  it("aninha listas com recuo por profundidade", async () => {
    const buffer = await buildOdp({
      pages: [
        `<draw:page draw:name="page1" draw:master-page-name="BLANK">`,
        textFrameXml({
          class: "outline",
          body: `<text:list>
            <text:list-item>
              <text:p>Nível 1</text:p>
              <text:list>
                <text:list-item><text:p>Nível 2</text:p></text:list-item>
              </text:list>
            </text:list-item>
          </text:list>`,
        }),
        `</draw:page>`,
      ],
    });

    const parsed = await parseOdp(buffer);
    const markdown = parsed.slides[0].markdown;
    expect(markdown).toContain("- Nível 1");
    expect(markdown).toContain("  - Nível 2");
  });

  it("converte tabela em markdown e preserva layout element", async () => {
    const buffer = await buildOdp({
      pages: [
        `<draw:page draw:name="page1" draw:master-page-name="BLANK">`,
        `<draw:frame draw:name="Table 1" draw:style-name="gr1" svg:width="20cm" svg:height="6cm" svg:x="2cm" svg:y="3cm">`,
        `<table:table>`,
        `<table:table-column table:number-columns-repeated="2"/>`,
        `<table:table-row><table:table-cell office:value-type="string"><text:p>Nome</text:p></table:table-cell><table:table-cell office:value-type="string"><text:p>Qtd</text:p></table:table-cell></table:table-row>`,
        `<table:table-row><table:table-cell office:value-type="string"><text:p>Farinha</text:p></table:table-cell><table:table-cell office:value-type="string"><text:p>2 xícaras</text:p></table:table-cell></table:table-row>`,
        `</table:table>`,
        `</draw:frame>`,
        `</draw:page>`,
      ],
    });

    const parsed = await parseOdp(buffer);
    const markdown = parsed.slides[0].markdown;
    expect(markdown).toContain("| Nome | Qtd |");
    expect(markdown).toContain("| --- | --- |");
    expect(markdown).toContain("| Farinha | 2 xícaras |");

    const tableElement = parsed.slides[0].pptxLayout.elements.find(
      (el) => el.type === "table",
    );
    expect(tableElement).toBeDefined();
    expect(tableElement.rows[0]).toEqual(["Nome", "Qtd"]);
    // Bounds normalizados a partir de px arredondados (2cm→76px, 20cm→756px
    // num slide de 960×540px).
    expect(tableElement.bounds).toEqual({
      x: expect.closeTo(76 / 960, 4),
      y: expect.closeTo(113 / 540, 4),
      w: expect.closeTo(756 / 960, 4),
      h: expect.closeTo(227 / 540, 4),
    });
  });

  it("extrai imagens como assets com base64 e elementos de layout", async () => {
    const pngBytes = Buffer.from("%PNG-fake-image-bytes-1234");
    const buffer = await buildOdp({
      pages: [
        `<draw:page draw:name="page5" draw:master-page-name="BLANK">`,
        imageFrameXml({
          href: "Pictures/foto.jpg",
          x: "2cm",
          y: "1cm",
          width: "12cm",
          height: "9cm",
        }),
        `</draw:page>`,
      ],
      extraFiles: { "Pictures/foto.jpg": pngBytes },
    });

    const parsed = await parseOdp(buffer, { includeAssetData: true });
    expect(parsed.assets).toHaveLength(1);
    expect(parsed.assets[0]).toEqual({
      path: "Pictures/foto.jpg",
      contentType: "image/jpeg",
      base64: pngBytes.toString("base64"),
    });

    const slide = parsed.slides[0];
    expect(slide.markdown).toBe("![Imagem 1 - slide 1](Pictures/foto.jpg)");
    const imageElement = slide.pptxLayout.elements.find(
      (el) => el.type === "image",
    );
    expect(imageElement).toMatchObject({
      role: "picture",
      src: "Pictures/foto.jpg",
    });
  });

  it("deduplica assets repetidos entre slides", async () => {
    const bytes = Buffer.from("same-image");
    const samePage = [
      `<draw:page draw:name="page1" draw:master-page-name="BLANK">`,
      imageFrameXml({ href: "Pictures/shared.png" }),
      `</draw:page>`,
    ].join("");
    const buffer = await buildOdp({
      pages: [samePage, samePage],
      extraFiles: { "Pictures/shared.png": bytes },
    });

    const parsed = await parseOdp(buffer, { includeAssetData: true });
    expect(parsed.assets).toHaveLength(1);
  });

  it("converte fórmulas MathML embutidas em $$latex$$", async () => {
    const buffer = await buildOdp({
      pages: [
        `<draw:page draw:name="page1" draw:master-page-name="BLANK">`,
        `<draw:frame draw:name="Formula 1" svg:width="8cm" svg:height="3cm" svg:x="2cm" svg:y="2cm">`,
        `<draw:object xlink:href="Object 1" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/>`,
        `<draw:image xlink:href="ObjectReplacements/Object 1.png" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/>`,
        `</draw:frame>`,
        `</draw:page>`,
      ],
      extraFiles: {
        "Object 1/content.xml": `<?xml version="1.0" encoding="UTF-8"?>
<math:math xmlns:math="http://www.w3.org/1998/Math/MathML">
  <math:mrow>
    <math:mi>x</math:mi>
    <math:mo>+</math:mo>
    <math:mn>1</math:mn>
    <math:mo>=</math:mo>
    <math:mfrac><math:mn>1</math:mn><math:mn>2</math:mn></math:mfrac>
  </math:mrow>
</math:math>`,
      },
    });

    const parsed = await parseOdp(buffer);
    const markdown = parsed.slides[0].markdown;
    expect(markdown).toContain("$$x+1=\\frac{1}{2}$$");
    // O preview ObjectReplacements NÃO vira asset (evita duplicar a fórmula).
    expect(parsed.assets).toHaveLength(0);
  });

  it("resolve cor de fundo do slide via master page", async () => {
    const buffer = await buildOdp({
      stylesXml: defaultStylesXml({ backgroundColor: "#f55e61" }),
      pages: [
        `<draw:page draw:name="page1" draw:style-name="dp1" draw:master-page-name="BLANK">`,
        textFrameXml({ class: "title", body: `<text:p>Título</text:p>` }),
        `</draw:page>`,
      ],
    });

    const parsed = await parseOdp(buffer);
    expect(parsed.slides[0].backgroundColor).toBe("#f55e61");
  });

  it("promove font-size 32pt do estilo de span para style.fontSizePx", async () => {
    const buffer = await buildOdp({
      pages: [
        `<draw:page draw:name="page1" draw:master-page-name="BLANK">`,
        textFrameXml({
          class: "title",
          body: `<text:p text:style-name="P1"><text:span text:style-name="T1">Título grande</text:span></text:p>`,
        }),
        `</draw:page>`,
      ],
    });

    const parsed = await parseOdp(buffer);
    const titleElement = parsed.slides[0].pptxLayout.elements.find(
      (el) => el.role === "title",
    );
    // 32pt = 32 * 96/72 = 42.67 → 43px
    expect(titleElement.style.fontSizePx).toBe(43);
  });

  it("promove textbox que contém apenas URL para image element standalone", async () => {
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

    const parsed = await parseOdp(buffer);
    const slide = parsed.slides[0];
    // URL não duplica no body markdown...
    expect(slide.markdown).not.toContain("https://");
    // ... mas vira image element standalone-url-image no layout.
    const urlElement = slide.pptxLayout.elements.find(
      (el) => el.role === "standalone-url-image",
    );
    expect(urlElement).toMatchObject({
      type: "image",
      src: "https://c.tenor.com/Um9OilVICcYAAAAd/tenor.gif",
    });
  });

  it("falha com erro descritivo quando content.xml não existe", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("mimetype", "application/vnd.oasis.opendocument.presentation");
    zip.file("styles.xml", defaultStylesXml());
    const buffer = await zip.generateAsync({ type: "nodebuffer" });

    await expect(parseOdp(buffer)).rejects.toThrow(/content\.xml/);
  });

  it("detecta ODP inválido sem office:presentation", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("mimetype", "application/vnd.oasis.opendocument.presentation");
    zip.file(
      "content.xml",
      `<?xml version="1.0"?><office:document-content><office:body><office:text><text:p>não é apresentação</text:p></office:text></office:body></office:document-content>`,
    );
    const buffer = await zip.generateAsync({ type: "nodebuffer" });

    await expect(parseOdp(buffer)).rejects.toThrow(/office:presentation/);
  });

  it("mantém a ordem do texto com negrito parcial (conteúdo misto do Impress)", async () => {
    const buffer = await buildOdp({
      contentStyles: `
        <style:style style:name="T1" style:family="text"><style:text-properties fo:font-weight="bold"/></style:style>
        <style:style style:name="T2" style:family="text"><style:text-properties fo:font-weight="normal"/></style:style>
        <style:style style:name="P9" style:family="paragraph"><style:text-properties fo:font-weight="bold"/></style:style>`,
      pages: [
        `<draw:page draw:name="page1" draw:master-page-name="BLANK">`,
        textFrameXml({
          class: "outline",
          // XML exatamente como o LibreOffice Impress grava (texto cru ao lado
          // dos spans, sem espaços de indentação entre os nós).
          body:
            `<text:p>A velocidade <text:span text:style-name="T1">média</text:span> é a razão entre <text:span text:style-name="T1">distância</text:span> e tempo.</text:p>` +
            `<text:p><text:span text:style-name="T1">Definição:</text:span> texto<text:s text:c="2"/>normal<text:line-break/>segunda linha</text:p>` +
            `<text:p><text:span text:style-name="T1">Tudo negrito</text:span></text:p>` +
            `<text:p text:style-name="P9">Negrito com <text:span text:style-name="T2">exceção</text:span></text:p>` +
            `<text:list text:style-name="L1"><text:list-item><text:p>Item com <text:span text:style-name="T1">negrito</text:span> no meio</text:p></text:list-item></text:list>`,
        }),
        `</draw:page>`,
      ],
    });

    const parsed = await parseOdp(buffer);
    const blocks = parsed.slides[0].frames.flatMap((frame) => frame.blocks);

    expect(blocks.map(({ text, bold }) => ({ text, bold }))).toEqual([
      {
        text: "A velocidade média é a razão entre distância e tempo.",
        bold: false,
      },
      { text: "Definição: texto  normal\nsegunda linha", bold: false },
      { text: "Tudo negrito", bold: true },
      { text: "Negrito com exceção", bold: false },
      { text: "Item com negrito no meio", bold: false },
    ]);
    expect(parsed.slides[0].markdown).toContain(
      "A velocidade média é a razão entre distância e tempo.",
    );
    expect(parsed.slides[0].markdown).toContain("- Item com negrito no meio");

    // O negrito parcial chega ao markdown do slide via `richText`.
    expect(blocks.map((block) => block.richText)).toEqual([
      "A velocidade **média** é a razão entre **distância** e tempo.",
      "**Definição:** texto  normal\nsegunda linha",
      undefined,
      "**Negrito com** exceção",
      "Item com **negrito** no meio",
    ]);
    const layoutMarkdown = renderDeckMarkdown(
      prepareSlides([{ ...parsed.slides[0], originalIndex: 0 }]),
    )[0];
    expect(layoutMarkdown).toContain(
      "A velocidade **média** é a razão entre **distância** e tempo.",
    );
    expect(layoutMarkdown).toContain("- Item com **negrito** no meio");
  });
});
