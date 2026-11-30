// Extração de tabelas ODF (`table:table`): linhas, alinhamentos por coluna e
// markdown. Código movido verbatim de odp-parser.js; a lógica não mudou.

import { asArray, getChildren, localName } from "../pptx/xml-utils.js";
import { getAttr, extractCellLines } from "./odp-xml.js";
import { resolveTextAlign } from "./odp-styles.js";

/**
 * Extrai linhas de uma tabela ODF (`table:table`). Expande colunas repetidas
 * e espaçadas; repete linhas até um teto defensivo.
 *
 * @param {object} tableNode
 * @returns {string[][]}
 */
function extractOdpTableRows(tableNode) {
  const rows = [];

  const visitRow = (rowNode) => {
    const repeated = positiveRepeat(
      getAttr(rowNode, "table", "number-rows-repeated"),
    );
    const row = [];
    const cells = getChildren(rowNode, "table-cell");

    for (const cell of cells) {
      const cellRepeated = positiveRepeat(
        getAttr(cell, "table", "number-columns-repeated"),
      );
      const spanned = positiveRepeat(
        getAttr(cell, "table", "number-columns-spanned"),
      );
      const cellText = extractCellLines(cell)
        .join("\n")
        .replace(/\s+/g, " ")
        .trim();
      for (let i = 0; i < cellRepeated; i += 1) row.push(cellText);
      for (let i = 1; i < spanned; i += 1) row.push("");
    }

    for (let i = 0; i < repeated; i += 1) {
      rows.push(row.slice());
    }
  };

  const walkRows = (container) => {
    if (!container || typeof container !== "object") return;
    for (const [key, value] of Object.entries(container)) {
      if (String(key).startsWith("@_")) continue;
      const lk = localName(key);
      if (lk === "table-row") {
        for (const rowNode of asArray(value)) {
          if (rowNode && typeof rowNode === "object") visitRow(rowNode);
        }
      } else if (lk === "table-header-rows") {
        for (const headerBlock of asArray(value)) {
          if (headerBlock && typeof headerBlock === "object")
            walkRows(headerBlock);
        }
      }
    }
  };

  walkRows(tableNode);
  return rows.filter((row) => row.length > 0);
}

/** Inteiro positivo de um atributo ODF, com fallback e teto defensivo. */
function positiveRepeat(raw, fallback = 1, cap = 40) {
  const value = Number(String(raw || "").trim());
  return Number.isFinite(value) && value > 0 ? Math.min(value, cap) : fallback;
}

/**
 * Alinhamento horizontal por coluna de uma tabela ODF.
 *
 * É o sinal de FORMATAÇÃO do classificador de tabela de dados
 * (`shared/table-classifier.js`): coluna de medida costuma vir à direita/centro.
 * Segue a mesma expansão de colunas repetidas/espaçadas de
 * `extractOdpTableRows`, e usa o primeiro alinhamento explícito de cada coluna
 * (como o extrator do PPTX).
 *
 * @param {object} tableNode
 * @param {object} styleContext
 * @returns {(string|null)[]}
 */
function extractOdpTableColumnAlignments(tableNode, styleContext) {
  const alignments = [];

  const cellAlign = (cell) => {
    const paragraphs = getChildren(cell, "p");
    for (const paragraph of paragraphs) {
      const styleName = String(
        getAttr(paragraph, "text", "style-name") || "",
      ).trim();
      if (!styleName) continue;
      const align = resolveTextAlign({
        styleContext,
        styleNames: [styleName],
      });
      if (align) return align;
    }
    return null;
  };

  const visitRow = (rowNode) => {
    let col = 0;
    for (const cell of getChildren(rowNode, "table-cell")) {
      const repeated = positiveRepeat(
        getAttr(cell, "table", "number-columns-repeated"),
      );
      const spanned = positiveRepeat(
        getAttr(cell, "table", "number-columns-spanned"),
      );
      const align = cellAlign(cell);
      for (let i = 0; i < repeated; i += 1) {
        if (alignments[col] == null && align) alignments[col] = align;
        col += 1;
      }
      for (let i = 1; i < spanned; i += 1) col += 1;
    }
  };

  const walkRows = (container) => {
    if (!container || typeof container !== "object") return;
    for (const [key, value] of Object.entries(container)) {
      if (String(key).startsWith("@_")) continue;
      const local = localName(key);
      if (local === "table-row") {
        for (const rowNode of asArray(value)) {
          if (rowNode && typeof rowNode === "object") visitRow(rowNode);
        }
      } else if (local === "table-header-rows") {
        for (const headerBlock of asArray(value)) {
          if (headerBlock && typeof headerBlock === "object")
            walkRows(headerBlock);
        }
      }
    }
  };

  walkRows(tableNode);
  return alignments;
}

function normalizeTableCellText(text) {
  return String(text || "")
    .replace(/\|/g, "\\|")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .join("<br>");
}

/**
 * Monta uma tabela markdown (cabeçalho + separador + corpo) a partir das
 * linhas extraídas. Requer pelo menos 2 linhas para produzir tabela.
 *
 * @param {string[][]} rows
 * @returns {string}
 */
function buildTableMarkdown(rows) {
  if (!rows.length) return "";
  const [header, ...body] = rows;
  if (!body.length) return "";

  const columnCount = Math.max(header.length, ...body.map((row) => row.length));
  if (columnCount === 0) return "";

  const padRow = (row) => {
    const cells = [];
    for (let i = 0; i < columnCount; i += 1) {
      cells.push(String(row[i] ?? ""));
    }
    return cells;
  };

  const renderRow = (row) =>
    `| ${padRow(row).map(normalizeTableCellText).join(" | ")} |`;
  const separator = `| ${Array(columnCount).fill("---").join(" | ")} |`;

  return [renderRow(header), separator, ...body.map(renderRow)].join("\n");
}

export {
  extractOdpTableRows,
  extractOdpTableColumnAlignments,
  buildTableMarkdown,
};
