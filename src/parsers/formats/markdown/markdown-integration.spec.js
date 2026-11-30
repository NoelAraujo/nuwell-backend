import { describe, expect, it } from "vitest";

import {
  compileMarkdownToHtml,
  compileMarkdownToHtmlAsync,
  parseInlineMarkdown,
} from "./markdown-compiler.js";

describe("markdown compiler integration", () => {
  it("renders core markdown structures into sanitized HTML", () => {
    const markdown = [
      "# Title",
      "",
      "- Item 1",
      "- Item 2",
      "",
      "> Quote",
      "",
      "| A | B |",
      "| --- | --- |",
      "| 1 | 2 |",
      "",
      "```js",
      'var x = "<script>";',
      "```",
      "",
      "$$",
      "E = mc^2",
      "$$",
    ].join("\n");

    const html = compileMarkdownToHtml(markdown);

    expect(html).toContain('<h1 id="title">Title</h1>');
    expect(html).toContain("<ul>");
    expect(html).toContain("<li>Item 1</li>");
    expect(html).toContain("<blockquote>Quote</blockquote>");
    expect(html).toContain(
      '<div class="md-table-wrap"><table class="md-table">',
    );
    expect(html).toContain("<th>A</th>");
    expect(html).toContain(
      '<pre class="md-code-block"><code class="language-js">',
    );
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain('<div class="md-math-display">$$');
  });

  it("parses inline emphasis, code, links, and images safely", () => {
    const html = parseInlineMarkdown(
      "**bold** with `code` and [link](https://example.com) and ![alt](image.png)",
    );

    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain("<code>code</code>");
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain(
      '<img src="image.png" alt="alt" class="md-inline-image" loading="eager" decoding="async"',
    );
  });

  it("compiles video and table directives alongside surrounding markdown", () => {
    const markdown = [
      "# Lesson Content",
      "",
      "Watch this **important** video:",
      "",
      ":::video source=intro.mp4",
      "Welcome video",
      ":::",
      "",
      ':::table title="Users"',
      "| Name | Age |",
      "| --- | --- |",
      "| Alice | 30 |",
      ":::",
      "",
      "Review the `summary` after the table.",
    ].join("\n");

    const html = compileMarkdownToHtml(markdown);

    expect(html).toContain('<h1 id="lesson-content">Lesson Content</h1>');
    expect(html).toContain("<strong>important</strong>");
    expect(html).toContain('<div class="md-video">');
    expect(html).toContain("intro.mp4");
    expect(html).toContain("Welcome video");
    expect(html).toContain("csv-table-widget");
    expect(html).toContain('data-csv-table-title="Users"');
    expect(html).toContain("<code>summary</code>");
  });

  it("supports async tikz processing hooks", async () => {
    const html = await compileMarkdownToHtmlAsync(
      "```tikz\n\\draw (0,0) -- (1,1);\n```",
      async (code) => `<div class="tikz-processed">${code}</div>`,
    );

    expect(html).toContain(
      '<div class="tikz-processed">\\draw (0,0) -- (1,1);</div>',
    );
  });

  it("routes pgfplots fenced blocks through the tikz processor", async () => {
    const html = await compileMarkdownToHtmlAsync(
      "```pgfplots\n\\begin{axis}\n\\addplot {x^2};\n\\end{axis}\n```",
      async (code) => `<div class="pgfplots-ok">${code}</div>`,
    );

    expect(html).toContain('<div class="pgfplots-ok">');
    expect(html).toContain("\\begin{axis}");
    expect(html).toContain("\\addplot {x^2};");
  });
});

describe("structured-blocks pgfplots directive", () => {
  it("parses :::pgfplots as a tikz-like block", async () => {
    const { parseStructuredBlocks } =
      await import("../../structured-blocks.js");
    const blocks = parseStructuredBlocks(
      ":::pgfplots\n\\begin{axis}\n\\addplot {x^2};\n\\end{axis}\n:::",
    );

    expect(blocks).toHaveLength(1);
    expect(blocks[0].type).toBe("markdown");
    expect(blocks[0].content).toContain("\\begin{axis}");
  });
  it("marca tabelas de dados (header + 2 linhas) como md-table--interactive", () => {
    const markdown = [
      "| Col A | Col B |",
      "| --- | --- |",
      "| 1 | 2 |",
      "| 3 | 4 |",
    ].join("\n");
    const html = compileMarkdownToHtml(markdown);
    expect(html).toContain('<table class="md-table md-table--interactive"');
    // e continua exportando o CSV quando o frontend o promove
    expect(html).toContain("md-table-wrap");
  });

  it("nao marca tabela curta (1 linha de corpo) nem tabela com imagem", () => {
    const oneRow = compileMarkdownToHtml(
      ["| A | B |", "| --- | --- |", "| 1 | 2 |"].join("\n"),
    );
    expect(oneRow).toContain('<table class="md-table"');
    expect(oneRow).not.toContain("md-table--interactive");

    const withImage = compileMarkdownToHtml(
      [
        "| Foto | Valor |",
        "| --- | --- |",
        "| ![alt](a.png) | 1 |",
        "| ![alt2](b.png) | 2 |",
      ].join("\n"),
    );
    expect(withImage).not.toContain("md-table--interactive");
  });
});

describe("markdown compiler — quebras de linha do LaTeX (softBreaks: false)", () => {
  it("junta as linhas do mesmo parágrafo com espaço em vez de <br>", () => {
    const markdown = "Plataformas abertas permitem\nreconstruir o itinerário.";

    // Padrão (markdown/PPTX/ODP): a quebra da fonte é hard break.
    expect(compileMarkdownToHtml(markdown)).toContain(
      "permitem<br />reconstruir",
    );

    // LaTeX: a quebra da fonte é só um espaço.
    const latexHtml = compileMarkdownToHtml(markdown, { softBreaks: false });
    expect(latexHtml).toContain("<p>Plataformas abertas permitem reconstruir");
    expect(latexHtml).not.toContain("<br");
  });

  it("interpreta negrito/itálico que quebram no meio do delimitador", () => {
    const html = compileMarkdownToHtml(
      "ano de **3.138\nbrasileiros** e *por\nkm*.",
      { softBreaks: false },
    );

    expect(html).toContain("<strong>3.138 brasileiros</strong>");
    expect(html).toContain("<em>por km</em>");
  });

  it("junta a continuação de um item de lista no próprio <li>", () => {
    const markdown = "- Esta aula assume grau,\n        conexidade e MST.";

    const latexHtml = compileMarkdownToHtml(markdown, { softBreaks: false });
    expect(latexHtml).toContain(
      "<li>Esta aula assume grau, conexidade e MST.</li>",
    );
    // Nada de <p> dentro do <ul> (HTML inválido + vão no meio do item).
    expect(latexHtml).not.toContain("<p>");

    // O modo padrão continua tratando a linha como parágrafo separado.
    expect(compileMarkdownToHtml(markdown)).toContain(
      "<li>Esta aula assume grau,</li>",
    );
  });
});
