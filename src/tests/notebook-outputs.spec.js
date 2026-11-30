import { describe, expect, it } from "vitest";

import {
  notebookOutputsTestUtils,
  NOTEBOOK_IMAGE_MIME_TYPES,
} from "../parsers/formats/jupyter/notebook-outputs.js";

const {
  stripAnsi,
  decodeHtmlEntities,
  htmlToPlainText,
  extractHtmlTableRows,
  buildMarkdownTable,
  htmlTableToMarkdown,
  buildFencedBlock,
  classifyNotebookOutput,
  collectNotebookOutputBlocks,
} = notebookOutputsTestUtils;

// Recorte fiel do `show(io, MIME"text/html"(), df)` do Julia: `<thead>` com
// DUAS linhas (nomes e tipos), `<tbody>` com os dados e um rótulo antes.
const JULIA_DATAFRAME_HTML = [
  '<div><div style = "float: left;"><span>2×3 DataFrame</span></div>',
  '<div style = "clear: both;"></div></div>',
  '<div class = "data-frame" style = "overflow-x: scroll;">',
  '<table class = "data-frame" style = "margin-bottom: 6px;">',
  '<thead><tr class = "columnLabelRow">',
  '<th class = "stubheadLabel" style = "font-weight: bold;">Row</th>',
  '<th style = "text-align: left;">companhia</th>',
  '<th style = "text-align: right;">preco_brl</th></tr>',
  '<tr class = "columnLabelRow"><th class = "stubheadLabel"></th>',
  '<th title = "String">String</th><th title = "Float64">Float64</th></tr>',
  "</thead><tbody>",
  '<tr class = "dataRow"><td class = "rowLabel">1</td><td>Gol</td><td>553.6</td></tr>',
  '<tr class = "dataRow"><td class = "rowLabel">2</td><td>Azul</td><td>570.8</td></tr>',
  "</tbody></table></div>",
].join("");

describe("notebook-outputs", () => {
  it("stripAnsi remove os códigos de cor do show()", () => {
    expect(stripAnsi("\u001b[1m5×7 DataFrame\u001b[0m")).toBe("5×7 DataFrame");
    expect(stripAnsi("sem cor")).toBe("sem cor");
  });

  it("htmlToPlainText decodifica entidades e achata tags", () => {
    expect(htmlToPlainText("<b>a</b>&nbsp;&amp;<!-- --><span>b</span>")).toBe(
      "a & b",
    );
    expect(decodeHtmlEntities("&#65;&#x42;&lt;x&gt;")).toBe("AB<x>");
  });

  it("extractHtmlTableRows lê linhas e células de thead/tbody", () => {
    expect(extractHtmlTableRows(JULIA_DATAFRAME_HTML)).toEqual([
      ["Row", "companhia", "preco_brl"],
      ["", "String", "Float64"],
      ["1", "Gol", "553.6"],
      ["2", "Azul", "570.8"],
    ]);
  });

  it("buildMarkdownTable usa a primeira linha como cabeçalho e escapa pipes", () => {
    const built = buildMarkdownTable([
      ["nome", "obs"],
      ["a|b", "ok"],
      ["c", "d"],
    ]);

    expect(built).toEqual({
      markdown: [
        "| nome | obs |",
        "| --- | --- |",
        "| a\\|b | ok |",
        "| c | d |",
      ].join("\n"),
      truncated: false,
      totalRows: 2,
    });
  });

  it("buildMarkdownTable nomeia colunas quando o cabeçalho vem vazio", () => {
    const built = buildMarkdownTable([
      ["", ""],
      ["1", "2"],
      ["3", "4"],
    ]);

    expect(built.markdown.split("\n")[0]).toBe("| Coluna 1 | Coluna 2 |");
  });

  it("buildMarkdownTable trunca tabelas longas e reporta o total", () => {
    const rows = [["n"], ...Array.from({ length: 12 }, (_, i) => [String(i)])];
    const built = buildMarkdownTable(rows, { maxRows: 5 });

    expect(built.truncated).toBe(true);
    expect(built.totalRows).toBe(12);
    expect(built.markdown.split("\n")).toHaveLength(2 + 5);
  });

  it("buildMarkdownTable recusa menos de duas linhas", () => {
    expect(buildMarkdownTable([["a", "b"]])).toBeNull();
    expect(buildMarkdownTable([])).toBeNull();
  });

  it("htmlTableToMarkdown converte DataFrame do Julia (com legenda) e ignora o resto", () => {
    const markdown = htmlTableToMarkdown(JULIA_DATAFRAME_HTML);

    expect(markdown).toContain("*2×3 DataFrame*");
    expect(markdown).toContain("| Row | companhia | preco_brl |");
    // A linha de tipos do `<thead>` não pode virar uma linha de dados.
    expect(markdown).toContain("| 1 | Gol | 553.6 |");
    expect(markdown).not.toContain("| String |");
    expect(htmlTableToMarkdown("<div>sem tabela</div>")).toBeNull();
  });

  it("htmlTableToMarkdown converte tabela sem thead/tbody", () => {
    const markdown = htmlTableToMarkdown(
      "<table><tr><td>a</td><td>b</td></tr><tr><td>1</td><td>2</td></tr><tr><td>3</td><td>4</td></tr></table>",
    );

    expect(markdown.split("\n").slice(0, 2)).toEqual([
      "| a | b |",
      "| --- | --- |",
    ]);
  });

  it("htmlTableToMarkdown não repete a linha quando só há tbody", () => {
    const markdown = htmlTableToMarkdown(
      "<table><tbody><tr><th>nome</th><th>n</th></tr><tr><td>a</td><td>1</td></tr><tr><td>b</td><td>2</td></tr></tbody></table>",
    );

    expect(markdown.split("\n")).toEqual([
      "| nome | n |",
      "| --- | --- |",
      "| a | 1 |",
      "| b | 2 |",
    ]);
  });

  it("buildFencedBlock usa cerca maior que os backticks do conteúdo", () => {
    const block = buildFencedBlock("linha\n```\nfim", "text");
    expect(block.startsWith("````text\n")).toBe(true);
    expect(block.endsWith("\n````")).toBe(true);
  });

  it("buildFencedBlock limpa ANSI, CR e devolve vazio para conteúdo vazio", () => {
    expect(buildFencedBlock("\u001b[32mok\u001b[0m")).toBe("```text\nok\n```");
    expect(buildFencedBlock("50%\r100%\ndone")).toBe(
      "```text\n100%\ndone\n```",
    );
    expect(buildFencedBlock("   ")).toBe("");
  });

  it("classifyNotebookOutput trata stream, erro e texto puro", () => {
    expect(
      classifyNotebookOutput(
        { output_type: "stream", text: ["a\n", "b\n"] },
        0,
      ),
    ).toEqual({
      kind: "markdown",
      markdown: "```text\na\nb\n```",
      source: "stream",
    });

    const error = classifyNotebookOutput(
      {
        output_type: "error",
        ename: "LoadError",
        evalue: "UndefVarError",
        traceback: ["linha 1", "linha 2"],
      },
      1,
    );
    expect(error.markdown).toBe(
      "```text\nLoadError: UndefVarError\nlinha 1\nlinha 2\n```",
    );

    expect(
      classifyNotebookOutput(
        { output_type: "execute_result", data: { "text/plain": ["42"] } },
        2,
      ),
    ).toEqual({
      kind: "markdown",
      markdown: "```text\n42\n```",
      source: "text",
    });
  });

  it("classifyNotebookOutput prefere imagem, depois tabela HTML", () => {
    const image = classifyNotebookOutput(
      {
        output_type: "display_data",
        data: { "image/png": ["YWJj"], "text/plain": ["<Figure>"] },
      },
      3,
    );
    expect(image).toEqual({
      kind: "image",
      mimeType: "image/png",
      payload: "YWJj",
      outputIndex: 3,
    });

    // SVG cru (não base64) sai como está: quem normaliza é o adapter.
    expect(
      classifyNotebookOutput(
        {
          output_type: "display_data",
          data: { "image/svg+xml": ["<svg></svg>"] },
        },
        7,
      ),
    ).toEqual({
      kind: "image",
      mimeType: "image/svg+xml",
      payload: "<svg></svg>",
      outputIndex: 7,
    });

    const table = classifyNotebookOutput(
      {
        output_type: "execute_result",
        data: { "text/html": [JULIA_DATAFRAME_HTML] },
      },
      4,
    );
    expect(table.kind).toBe("markdown");
    expect(table.source).toBe("table");
    expect(table.markdown).toContain("| Row | companhia | preco_brl |");
  });

  it("classifyNotebookOutput cai no text/plain quando o HTML não é tabela", () => {
    const descriptor = classifyNotebookOutput(
      {
        output_type: "display_data",
        data: { "text/html": ["<b>oi</b>"], "text/plain": ["oi"] },
      },
      5,
    );
    expect(descriptor).toEqual({
      kind: "markdown",
      markdown: "```text\noi\n```",
      source: "text",
    });
  });

  it("classifyNotebookOutput ignora saída só com text/latex", () => {
    expect(
      classifyNotebookOutput(
        {
          output_type: "execute_result",
          data: { "text/latex": ["\\begin{tabular}{c}a\\end{tabular}"] },
        },
        6,
      ),
    ).toBeNull();
  });

  it("collectNotebookOutputBlocks preserva a ordem dos outputs", () => {
    const blocks = collectNotebookOutputBlocks({
      outputs: [
        { output_type: "stream", text: "rodando...\n" },
        { output_type: "display_data", data: { "image/png": ["YWJj"] } },
        {
          output_type: "execute_result",
          data: { "text/html": [JULIA_DATAFRAME_HTML] },
        },
      ],
    });

    expect(blocks.map((block) => block.kind)).toEqual([
      "markdown",
      "image",
      "markdown",
    ]);
    expect(blocks[0].source).toBe("stream");
    expect(blocks[2].source).toBe("table");
  });

  it("expõe a lista de MIME de imagem suportados", () => {
    expect(NOTEBOOK_IMAGE_MIME_TYPES).toEqual([
      "image/png",
      "image/jpeg",
      "image/svg+xml",
    ]);
  });
});
