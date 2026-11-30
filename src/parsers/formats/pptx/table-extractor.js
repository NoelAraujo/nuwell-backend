import { getChildren, getFirstChild } from "./xml-utils.js";
import { extractTextFromTxBody } from "./shape-extractor.js";

/** Map OOXML paragraph alignment codes to canonical names. */
const ALIGN_MAP = {
  l: "left",
  ctr: "center",
  r: "right",
  just: "justify",
  dist: "distribute",
};

function getTableRowCells(tableNode) {
  return getChildren(tableNode, "tr")
    .map((tr) => getChildren(tr, "tc"))
    .filter((cells) => cells.length > 0);
}

function extractNormalizedCellText(tc) {
  const txBody = getFirstChild(tc, "txBody");
  if (!txBody) return "";

  return extractTextFromTxBody(txBody)
    .map((line) =>
      String(line || "")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter(Boolean)
    .join("\n")
    .trim();
}

function normalizeTableRowsFromCells(rowCells = []) {
  if (!rowCells.length) return [];

  const rows = rowCells.map((cells) =>
    cells.map((tc) => extractNormalizedCellText(tc)),
  );

  const width = Math.max(...rows.map((row) => row.length));
  return rows.map((row) => {
    const out = row.slice();
    while (out.length < width) out.push("");
    return out;
  });
}

function cellAlignment(tc) {
  const txBody = getFirstChild(tc, "txBody");
  if (!txBody) return null;
  const paras = getChildren(txBody, "p");
  for (const para of paras) {
    const pPr = getFirstChild(para, "pPr");
    const algn = String(pPr?.["@_algn"] || "").trim();
    if (algn && ALIGN_MAP[algn]) return ALIGN_MAP[algn];
  }
  return null;
}

function extractTableRows(tableNode) {
  return normalizeTableRowsFromCells(getTableRowCells(tableNode));
}

/**
 * Like extractTableRows but also returns per-column alignment derived from
 * the first row that has explicit paragraph alignment set.
 *
 * Input: one OOXML table node.
 * Output: `{ rows, columnAlignments }`, where rows are padded to a common width
 * and each column alignment is inferred from the first explicit paragraph alignment found.
 *
 * @param {object} tableNode
 * @returns {{ rows: string[][], columnAlignments: (string | null)[] }}
 */
function extractTableRowsWithAlignment(tableNode) {
  const allRows = getTableRowCells(tableNode);
  const rows = normalizeTableRowsFromCells(allRows);
  if (!rows.length) return { rows: [], columnAlignments: [] };

  const width = rows[0]?.length || 0;

  // Derive per-column alignment: use the first non-null alignment found scanning rows
  const columnAlignments = Array.from({ length: width }, (_, colIdx) => {
    for (const cells of allRows) {
      const tc = cells[colIdx];
      if (!tc) continue;
      const align = cellAlignment(tc);
      if (align) return align;
    }
    return null;
  });

  return { rows, columnAlignments };
}

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

/**
 * Converts absolute OOXML bounds into slide-relative normalized coordinates.
 *
 * Input: raw shape bounds and slide size in EMU-like units.
 * Output: normalized `{ x, y, w, h }` values clamped to `[0, 1]`, or `null`
 * when the bounds or slide size are invalid.
 *
 * @param {{ x: number, y: number, cx: number, cy: number }} bounds
 * @param {{ cx: number, cy: number }} slideSize
 * @returns {{ x: number, y: number, w: number, h: number } | null}
 */
function normalizeLayoutBounds(bounds, slideSize) {
  const width = Number(slideSize?.cx || 0);
  const height = Number(slideSize?.cy || 0);
  if (!bounds || width <= 0 || height <= 0) return null;

  return {
    x: clamp01(bounds.x / width),
    y: clamp01(bounds.y / height),
    w: clamp01(bounds.cx / width),
    h: clamp01(bounds.cy / height),
  };
}

function normalizeTextForTableCell(text) {
  return String(text || "")
    .replace(/\|/g, "\\|")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .join("<br>");
}

import { escapeHtml } from "../shared/util.js";

function normalizeTextForTwoColumnBlock(text) {
  return String(text || "")
    .split(/\r?\n/)
    .map((line) => escapeHtml(line).trim())
    .filter(Boolean)
    .join("<br>");
}

function overlapSize(startA, endA, startB, endB) {
  const start = Math.max(startA, startB);
  const end = Math.min(endA, endB);
  return Math.max(0, end - start);
}

function extractTableMarkdown(tableNode) {
  const normalized = normalizeTableRowsFromCells(getTableRowCells(tableNode));
  if (!normalized.length) return "";

  const header = normalized[0];
  const body = normalized.slice(1);
  const separator = new Array(header.length).fill("---");

  const tableLines = [];
  tableLines.push(
    `| ${header.map((cell) => normalizeTextForTableCell(cell)).join(" | ")} |`,
  );
  tableLines.push(`| ${separator.join(" | ")} |`);
  body.forEach((row) => {
    tableLines.push(
      `| ${row.map((cell) => normalizeTextForTableCell(cell)).join(" | ")} |`,
    );
  });

  return tableLines.join("\n");
}

export {
  extractTableRows,
  extractTableRowsWithAlignment,
  clamp01,
  normalizeLayoutBounds,
  normalizeTextForTableCell,
  escapeHtml,
  normalizeTextForTwoColumnBlock,
  overlapSize,
  extractTableMarkdown,
};
