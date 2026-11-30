/**
 * @module notebook-outputs
 * @description Traduz os `outputs` de um `.ipynb` para markdown canônico.
 *
 * POR QUE
 * -------
 * O adapter de Jupyter só olhava `image/png|jpeg|svg`. Todo o resto do caderno
 * era descartado: o `print` (output `stream`), o `DataFrame` que a última
 * expressão da célula devolve (`execute_result` com `text/html`) e o
 * `text/plain` de reserva. O slide saía só com o código e o professor perdia
 * exatamente o resultado da aula.
 *
 * O QUE SAI DAQUI
 * ---------------
 * - `stream` e `error` → bloco de código cercado (o alinhamento monoespaçado do
 *   `show(df)` só sobrevive assim);
 * - `execute_result`/`display_data` com `text/html` de tabela → tabela markdown
 *   (o compilador promove tabela de dados a `md-table--interactive` sozinho);
 * - `text/plain` (sem HTML melhor) → bloco de código cercado, com ANSI e `\r`
 *   removidos (a barra de progresso não pode virar centenas de linhas);
 * - imagem continua saindo como descritor para o adapter virar asset.
 *
 * A ordem dos outputs é preservada: o slide mostra o que a célula produziu, na
 * ordem em que produziu.
 */

const MAX_OUTPUT_TABLE_ROWS = 50;
const MAX_OUTPUT_TEXT_CHARS = 6000;

/** MIME de imagem que o notebook pode embutir (e o frontend sabe enxugar). */
export const NOTEBOOK_IMAGE_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/svg+xml",
];

/** Escapes ANSI CSI (`\u001b[1m`, `\u001b[90m`, `\u001b[36m`) comuns no show(). */
const ANSI_CSI_PATTERN = new RegExp(
  `${String.fromCharCode(27)}\\[[0-?]*[ -/]*[@-~]`,
  "g",
);

export function stripAnsi(text) {
  return String(text || "").replace(ANSI_CSI_PATTERN, "");
}

/** Remove o efeito de `\r` (barras de progresso): fica só o que sobrescreve. */
function collapseCarriageReturns(text) {
  return String(text || "").replace(/[^\n]*\r/g, "");
}

/** Decodifica as entidades que o HTML de DataFrames costuma emitir. */
export function decodeHtmlEntities(text) {
  return String(text || "")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/gi, "'")
    .replace(/&apos;/gi, "'")
    .replace(/&amp;/gi, "&");
}

/** Texto puro de um trecho de HTML (uma célula de tabela, um rótulo). */
export function htmlToPlainText(html) {
  return decodeHtmlEntities(
    String(html || "")
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<[^>]*>/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Extrai as linhas (<tr>) de um trecho de tabela HTML como matriz de texto.
 * @param {string} html Trecho contendo `<tr>`/`<th>`/`<td>`.
 * @returns {string[][]} Linhas não vazias, cada uma com o texto das células.
 */
export function extractHtmlTableRows(html) {
  const rows = [];

  for (const rowMatch of String(html || "").matchAll(
    /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi,
  )) {
    const cells = [];
    for (const cellMatch of rowMatch[1].matchAll(
      /<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi,
    )) {
      cells.push(htmlToPlainText(cellMatch[1]));
    }
    if (cells.length) rows.push(cells);
  }

  return rows;
}

/** Um pipe literal dentro da célula não pode virar coluna fantasma. */
function escapeTableCell(text) {
  return String(text == null ? "" : text)
    .replace(/\|/g, "\\|")
    .trim();
}

/**
 * Monta uma tabela markdown (GFM) a partir de linhas já extraídas.
 *
 * A primeira linha é o cabeçalho. Cabeçalho todo vazio ganha `Coluna N` — o
 * compilador usa a linha de cabeçalho tanto para renderizar quanto para decidir
 * se a tabela é de dados.
 *
 * @param {string[][]} rows Linhas da tabela (cabeçalho primeiro).
 * @param {{ maxRows?: number }} [options]
 * @returns {{ markdown: string, truncated: boolean, totalRows: number }|null}
 */
export function buildMarkdownTable(
  rows,
  { maxRows = MAX_OUTPUT_TABLE_ROWS } = {},
) {
  const all = (Array.isArray(rows) ? rows : []).filter(
    (row) => Array.isArray(row) && row.length > 0,
  );
  if (all.length < 2) return null;

  const width = Math.max(...all.map((row) => row.length));
  const header = Array.from({ length: width }, (_, index) =>
    escapeTableCell(all[0][index]),
  );
  if (header.every((cell) => !cell)) {
    header.forEach((_, index) => {
      header[index] = `Coluna ${index + 1}`;
    });
  }

  const body = all.slice(1);
  const shown = body.slice(0, Math.max(0, maxRows));
  const lines = [
    `| ${header.join(" | ")} |`,
    `| ${header.map(() => "---").join(" | ")} |`,
  ];

  for (const row of shown) {
    const cells = Array.from({ length: width }, (_, index) =>
      escapeTableCell(row[index]),
    );
    lines.push(`| ${cells.join(" | ")} |`);
  }

  return {
    markdown: lines.join("\n"),
    truncated: body.length > shown.length,
    totalRows: body.length,
  };
}

/**
 * Converte o `text/html` de um output em tabela markdown, quando ele tem uma.
 *
 * DataFrames do Julia (`<table class="data-frame">`) e do pandas
 * (`<table class="dataframe">`) caem aqui. O rótulo curto fora da tabela
 * (`5×7 DataFrame`) vira legenda em itálico.
 *
 * @param {string} html Payload `text/html` do output.
 * @returns {string|null} Tabela markdown (com legenda opcional) ou `null`.
 */
export function htmlTableToMarkdown(html) {
  const source = String(html || "");
  const tableMatch = source.match(/<table\b[^>]*>[\s\S]*?<\/table>/i);
  if (!tableMatch) return null;

  const tableHtml = tableMatch[0];
  const theadMatch = tableHtml.match(/<thead\b[^>]*>([\s\S]*?)<\/thead>/i);
  const tbodyMatch = tableHtml.match(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/i);
  const allRows = extractHtmlTableRows(tableHtml);

  // O `<thead>` pode ter mais de uma linha (o `show(df)` do Julia põe os tipos
  // embaixo dos nomes). Markdown só tem UMA linha de cabeçalho: fica a primeira.
  const theadRows = theadMatch ? extractHtmlTableRows(theadMatch[1]) : [];
  const tbodyRows = tbodyMatch ? extractHtmlTableRows(tbodyMatch[1]) : [];

  let header;
  let bodyRows;
  if (theadRows.length > 0) {
    header = theadRows[0];
    bodyRows = tbodyMatch ? tbodyRows : allRows.slice(theadRows.length);
  } else if (tbodyRows.length > 0) {
    // Sem `<thead>`: a primeira linha do corpo é o cabeçalho.
    header = tbodyRows[0];
    bodyRows = tbodyRows.slice(1);
  } else {
    header = allRows[0];
    bodyRows = allRows.slice(1);
  }
  if (!header) return null;

  const built = buildMarkdownTable([header, ...bodyRows]);
  if (!built) return null;

  const sections = [];
  const caption = htmlToPlainText(source.slice(0, tableMatch.index));
  if (caption && caption.length <= 60) sections.push(`*${caption}*`);
  sections.push(built.markdown);
  if (built.truncated) {
    sections.push(`*Tabela truncada: ${built.totalRows} linhas no total.*`);
  }

  return sections.join("\n\n");
}

/**
 * Bloco de código cercado com cerca maior que qualquer backtick do conteúdo.
 * @param {string} text Conteúdo do bloco.
 * @param {string} [language] Linguagem do fence (padrão `text`).
 * @returns {string} Markdown do bloco, ou string vazia para conteúdo vazio.
 */
export function buildFencedBlock(text, language = "text") {
  const body = stripAnsi(collapseCarriageReturns(text))
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!body) return "";

  const capped =
    body.length > MAX_OUTPUT_TEXT_CHARS
      ? `${body.slice(0, MAX_OUTPUT_TEXT_CHARS).trimEnd()}\n… (saida truncada)`
      : body;

  const longestFence = Math.max(
    0,
    ...[...capped.matchAll(/`{3,}/g)].map((match) => match[0].length),
  );
  const fence = "`".repeat(Math.max(3, longestFence + 1));

  return `${fence}${language}\n${capped}\n${fence}`;
}

function normalizeOutputData(raw) {
  if (Array.isArray(raw)) return raw.join("");
  return String(raw || "");
}

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

/**
 * Classifica UM output de célula na forma que o adapter sabe renderizar.
 *
 * @param {object} output Entrada de `cell.outputs`.
 * @param {number} outputIndex Índice do output dentro da célula.
 * @returns {{kind: string, [key: string]: unknown}|null} Descritor ou `null`
 *   quando o output não tem nada apresentável.
 */
export function classifyNotebookOutput(output, outputIndex) {
  if (!output || typeof output !== "object") return null;

  const outputType = String(output.output_type || "").toLowerCase();

  if (outputType === "stream") {
    const text = normalizeOutputData(output.text);
    const block = buildFencedBlock(text, "text");
    return block
      ? { kind: "markdown", markdown: block, source: "stream" }
      : null;
  }

  if (outputType === "error") {
    const headline = [output.ename, output.evalue].filter(Boolean).join(": ");
    const traceback = Array.isArray(output.traceback)
      ? output.traceback.join("\n")
      : String(output.traceback || "");
    const block = buildFencedBlock(
      [headline, traceback].filter(Boolean).join("\n"),
      "text",
    );
    return block
      ? { kind: "markdown", markdown: block, source: "error" }
      : null;
  }

  // `execute_result`/`display_data` — e entradas sem `output_type` — seguem
  // para o tratamento de `data`. Outros tipos sem `data` caem no `null` abaixo.

  const data =
    output.data && typeof output.data === "object" ? output.data : null;
  if (!data) return null;

  const imageMime = NOTEBOOK_IMAGE_MIME_TYPES.find((mime) =>
    hasOwn(data, mime),
  );
  if (imageMime) {
    const payload = normalizeOutputData(data[imageMime]).trim();
    if (payload) {
      return {
        kind: "image",
        mimeType: imageMime,
        payload,
        outputIndex,
      };
    }
  }

  const html = normalizeOutputData(data["text/html"]);
  if (html.trim()) {
    const table = htmlTableToMarkdown(html);
    if (table) return { kind: "markdown", markdown: table, source: "table" };

    const plain = normalizeOutputData(data["text/plain"]);
    if (plain.trim()) {
      const block = buildFencedBlock(plain, "text");
      return block
        ? { kind: "markdown", markdown: block, source: "text" }
        : null;
    }

    const stripped = htmlToPlainText(html);
    const block = buildFencedBlock(stripped, "text");
    return block ? { kind: "markdown", markdown: block, source: "html" } : null;
  }

  const plain = normalizeOutputData(data["text/plain"]);
  if (plain.trim()) {
    const block = buildFencedBlock(plain, "text");
    return block ? { kind: "markdown", markdown: block, source: "text" } : null;
  }

  // `text/latex` só (LaTeX cru do `show`) não vira slide: o compilador tentaria
  // interpretar `\begin{tabular}` como matemática.
  return null;
}

/**
 * Percorre os outputs de uma célula de código em ordem.
 * @param {{ outputs?: Array<object> }|null|undefined} cell Célula do notebook.
 * @returns {Array<object>} Descritores (imagem ou markdown) na ordem original.
 */
export function collectNotebookOutputBlocks(cell) {
  const outputs = Array.isArray(cell?.outputs) ? cell.outputs : [];
  const blocks = [];

  outputs.forEach((output, outputIndex) => {
    const descriptor = classifyNotebookOutput(output, outputIndex);
    if (descriptor) blocks.push(descriptor);
  });

  return blocks;
}

export const notebookOutputsTestUtils = Object.freeze({
  MAX_OUTPUT_TABLE_ROWS,
  stripAnsi,
  decodeHtmlEntities,
  htmlToPlainText,
  extractHtmlTableRows,
  buildMarkdownTable,
  htmlTableToMarkdown,
  buildFencedBlock,
  classifyNotebookOutput,
  collectNotebookOutputBlocks,
});
