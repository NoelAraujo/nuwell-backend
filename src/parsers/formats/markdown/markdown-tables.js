import { classifyTable } from "../shared/table-classifier.js";
import { parseInlineMarkdown } from "./markdown-inline.js";

/**
 * Splits a markdown table row into cells, respecting `\|` as a literal pipe
 * inside the cell (the layout engine escapes cell text and nested tables this
 * way). Without un-escaping, the old `split("|")` blew the cell apart and the
 * table grew phantom columns — the data leaked to the right of the slide.
 * @param {string} line
 * @returns {string[]}
 */
function splitMarkdownTableCells(line) {
  const raw = String(line || "")
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "");
  // `\|` é um pipe LITERAL dentro da célula (o motor de layout escapa assim
  // textos e as tabelas aninhadas de `tableHtml`). Sem desfazer o escape, o
  // `split("|")` antigo quebrava a célula no meio e a tabela ganhava colunas
  // fantasma — o dado vazava para a direita do slide.
  const cells = [];
  let buffer = "";
  for (let index = 0; index < raw.length; index += 1) {
    const char = raw[index];
    if (char === "\\" && raw[index + 1] === "|") {
      buffer += "|";
      index += 1;
      continue;
    }
    if (char === "|") {
      cells.push(buffer.trim());
      buffer = "";
      continue;
    }
    buffer += char;
  }
  cells.push(buffer.trim());
  return cells;
}

function isMarkdownTableSeparator(line) {
  const cells = splitMarkdownTableCells(line);
  if (!cells.length) return false;
  return cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

/**
 * Detects a GFM table header line (current line + next line form a header
 * separator row) and returns the emitted `<table>` block plus how many source
 * lines were consumed (header + separator + body rows). Returns `null` when
 * the current line is not a table header.
 * @param {string} line Current source line.
 * @param {string[]} lines All source lines.
 * @param {number} lineIndex Index of the current line.
 * @returns {{ html: string, consumed: number }|null}
 */
export function tryRenderMarkdownTable(line, lines, lineIndex) {
  const nextLine = lines[lineIndex + 1] || "";
  const looksLikeTableHeader =
    line.includes("|") &&
    nextLine.includes("|") &&
    isMarkdownTableSeparator(nextLine);
  if (!looksLikeTableHeader) return null;

  const headerCells = splitMarkdownTableCells(line);
  const rows = [];
  let consumeIndex = lineIndex + 2;
  while (
    consumeIndex < lines.length &&
    lines[consumeIndex].includes("|") &&
    lines[consumeIndex].trim()
  ) {
    rows.push(splitMarkdownTableCells(lines[consumeIndex]));
    consumeIndex += 1;
  }
  // Consumimos header (1) + separator (1) + rows (N).
  const consumed = consumeIndex - lineIndex;

  const headerHtml = headerCells
    .map((cell) => {
      const widthMatch = cell.match(
        /style=["'](?:[^"']*;\s*)?width\s*:\s*([^"';]+)/i,
      );
      const styleAttr = widthMatch
        ? ` style="width:${widthMatch[1].trim()}"`
        : "";
      const cleaned = cell
        .replace(/<span\s+style=["'][^"']*width[^"']*["']><\/span>/gi, "")
        .trim();
      return `<th${styleAttr}>${parseInlineMarkdown(cleaned)}</th>`;
    })
    .join("");
  const rowsHtml = rows
    .map(
      (cells) =>
        `<tr>${cells.map((cell) => `<td>${parseInlineMarkdown(cell)}</td>`).join("")}</tr>`,
    )
    .join("");
  const hasExplicitWidth = headerCells.some((cell) =>
    /style=["'](?:[^"']*;\s*)?width\s*:\s*([^"';]+)/i.test(cell),
  );
  const tableStyle = hasExplicitWidth
    ? ' style="table-layout:fixed; width:calc(100% * var(--slides-zoom, 1)); min-width:100%;"'
    : "";

  // CONTRATO (frontend vs backend): só tabelas de DADOS reais viram interativas
  // (`md-table--interactive`). Tabelas de referência curtas, de layout ou
  // que carregam imagem ficam como <table> plano. Um professor marca
  // explicitamente a interatividade via `data-csv-table-root` no HTML.
  //
  // A decisão dado-vs-layout é do módulo compartilhado
  // (`shared/table-classifier.js`): conteúdo (densidade numérica), estrutura
  // (colunas/linhas, imagem, tabela aninhada) e formatação (alinhamento).
  // O widget só lê `textContent`, então uma célula com imagem ou com tabela
  // aninhada nunca pode ser promovida — o conteúdo desapareceria.
  const cellHasImage = (cell) => /!\[|<img[\s>]/i.test(cell);
  const hasImage =
    headerCells.some(cellHasImage) || rows.flat().some(cellHasImage);
  const cellHasNestedTable = (cell) => /<table[\s>]/i.test(cell);
  const hasNestedTable =
    headerCells.some(cellHasNestedTable) ||
    rows.flat().some(cellHasNestedTable);
  const classification = classifyTable({
    // Os `<span style="width:…">` do motor de grade são só largura de
    // coluna, não texto de cabeçalho.
    header: headerCells.map((cell) =>
      cell.replace(/<span\s+style=["'][^"']*width[^"']*["']><\/span>/gi, ""),
    ),
    body: rows,
  });
  const tableClass =
    classification.isDataTable && !hasImage && !hasNestedTable
      ? "md-table md-table--interactive"
      : "md-table";

  const html = `<div class="md-table-wrap"><table class="${tableClass}"${tableStyle}><thead><tr>${headerHtml}</tr></thead><tbody>${rowsHtml}</tbody></table></div>`;
  return { html, consumed };
}
