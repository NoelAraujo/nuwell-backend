import { describe, expect, it } from "vitest";

import { compileMarkdownToHtml } from "./markdown-compiler.js";

describe("markdown compiler math blocks", () => {
  it("wraps display math when $$ delimiters are attached to content", () => {
    const markdown = [
      "$$\\begin{aligned}",
      "\\max Z &= 5x_1 + 4x_2 \\\\",
      "6x_1 + 4x_2 &\\leq 24",
      "\\end{aligned}$$",
    ].join("\n");

    const html = compileMarkdownToHtml(markdown);

    expect(html).toContain('<div class="md-math-display">$$\n\\begin{aligned}');
    expect(html).toContain("x_1 + 4x_2");
    expect(html).toContain("&\\leq 24");
    expect(html).not.toContain("<em>");
    expect(html).not.toContain("<p>$$");
  });

  it("keeps \\[ ... \\] display math intact when aligned uses \\\\[4pt] row spacing", () => {
    const markdown = [
      "\\[",
      "\\begin{aligned}",
      "\\max \\quad & Z = 40x_1 + 30x_2 \\\\[4pt]",
      "\\text{sujeito a:} \\quad",
      "& 2x_1 + x_2 \\leq 40 \\\\",
      "& x_1 + 2x_2 \\leq 50 \\\\",
      "& x_1, x_2 \\geq 0",
      "\\end{aligned}",
      "\\]",
    ].join("\n");

    const html = compileMarkdownToHtml(markdown);

    expect(html).toContain('<div class="md-math-display">$$\n\\begin{aligned}');
    expect(html).toContain("\\max \\quad & Z = 40x_1 + 30x_2 \\\\[4pt]");
    expect(html).toContain("\\end{aligned}");
    expect(html).not.toContain('class="md-math-display">$$\n\\end{aligned}');
  });

  it("wraps an un-delimited `\\begin{aligned}` body as display math", () => {
    const markdown = [
      "Uma empresa produz dois produtos:",
      "",
      "\\begin{aligned}",
      "\\max \\quad & Z = 40x_1 + 30x_2 \\\\[4pt]",
      "\\text{sujeito a:} \\quad",
      "& 2x_1 + x_2 \\leq 40 \\\\",
      "\\end{aligned}",
      "",
      "Depois disso.",
    ].join("\n");

    const html = compileMarkdownToHtml(markdown);

    expect(html).toContain('<div class="md-math-display">$$\n\\begin{aligned}');
    expect(html).toContain("\\end{aligned}\n$$</div>");
    expect(html).toContain("<p>Depois disso.</p>");
    expect(html).not.toContain("<em>");
  });
});

describe("markdown compiler table cells", () => {
  it("mantém uma tabela aninhada dentro da célula da tabela externa", () => {
    // O motor de layout emite a tabela de dados como HTML dentro da célula da
    // grade (imagem à esquerda, dados à direita). Se os `|` internos fossem
    // tratados como separadores, a linha externa explodia em N colunas e o
    // dado vazava para a direita do slide.
    const markdown = [
      '| <span style="width:60%"></span> | <span style="width:40%"></span> |',
      "| --- | --- |",
      '| <img src="a.png" alt="a.png" width="400" height="300" /> | <table class="md-table md-table--nested"><thead><tr><th>Resistor 1</th><th></th></tr></thead><tbody><tr><td>Corrente (mA)</td><td>Tensão (V)</td></tr><tr><td>0,814</td><td>1,2</td></tr></tbody></table> |',
    ].join("\n");

    const html = compileMarkdownToHtml(markdown);

    expect(html).toContain('<table class="md-table md-table--nested">');
    expect(html).toContain("<td>Corrente (mA)</td>");
    // a linha externa tem 2 células, não dezenas: remove as tabelas aninhadas
    // antes de contar os `<td>` da tabela externa.
    const outer = html.replace(
      /<table class="md-table md-table--nested">[\s\S]*?<\/table>/g,
      "",
    );
    const bodyRow =
      outer.match(/<tbody><tr>[\s\S]*?<\/tr><\/tbody>/)?.[0] || "";
    expect(bodyRow.match(/<td>/g) || []).toHaveLength(2);
    expect(outer).not.toContain("<td>---</td>");
  });

  it("não promove a tabela externa a interativa quando há tabela aninhada", () => {
    const markdown = [
      "| Região | Gráfico |",
      "| --- | --- |",
      '| <table class="md-table md-table--nested"><thead><tr><th>R1</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table> | <table class="md-table md-table--nested"><thead><tr><th>R2</th></tr></thead><tbody><tr><td>2</td></tr></tbody></table> |',
      '| <table class="md-table md-table--nested"><thead><tr><th>R3</th></tr></thead><tbody><tr><td>3</td></tr></tbody></table> | <table class="md-table md-table--nested"><thead><tr><th>R4</th></tr></thead><tbody><tr><td>4</td></tr></tbody></table> |',
    ].join("\n");

    const html = compileMarkdownToHtml(markdown);

    expect(html).toContain('class="md-table"');
    expect(html).not.toContain("md-table--interactive");
  });

  it("preserva um pipe escapado dentro de uma única célula", () => {
    const markdown = [
      "| Grandeza | Valor |",
      "| --- | --- |",
      "| razão a\\|b | 2 |",
    ].join("\n");

    const html = compileMarkdownToHtml(markdown);

    expect(html).toContain("<td>razão a|b</td>");
    expect(html).not.toContain("<td>razão a</td>");
  });
});
