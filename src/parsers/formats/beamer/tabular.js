// filepath: src/parsers/formats/beamer/tabular.js
/**
 * Converters and helpers for LaTeX tabular-like environments:
 * `tabular`, `tabular*`, `tabularx`, etc.
 *
 * Extracted from `block-converters.js` as part of `parser-v2/Etapa 2`
 * (decomposition). All functions here deal with column specifications
 * (parseColSpec), inline MD/HTML conversion (inlineMdToHtml, stripInlineMd),
 * and tabular rendering (renderTabularAsHtml, convertTabularBlock).
 */
import { buildTableDirectiveHtml } from "../markdown/table-directive.js";
import { rowsToDelimitedText } from "../shared/util.js";
import { cleanupBeamerText } from "./text-cleanup.js";

/**
 * Parse a LaTeX tabular column spec into an array of column descriptors.
 * Handles >{\ preamble} modifiers, l/c/r, X (tabularx stretch), p{}/m{}/b{} fixed widths.
 */
export function parseColSpec(spec) {
  const cols = [];
  // Compress spec: strip whitespace, border bars, @{} and !{} decorators
  let s = String(spec || "")
    .replace(/\s+/g, "")
    .replace(/\|+/g, "")
    .replace(/@\{(?:[^{}]|\{[^{}]*\})*\}/g, "")
    .replace(/!\{(?:[^{}]|\{[^{}]*\})*\}/g, "");

  let i = 0;
  let nextAlign = null;
  while (i < s.length) {
    const ch = s[i];
    if (ch === ">") {
      // >{ preamble } — look for centering hints
      if (s[i + 1] === "{") {
        let j = i + 1;
        let depth = 0;
        let inner = "";
        while (j < s.length) {
          if (s[j] === "{") depth++;
          else if (s[j] === "}") {
            depth--;
            if (!depth) {
              j++;
              break;
            }
          }
          inner += s[j];
          j++;
        }
        if (/centering/.test(inner)) nextAlign = "center";
        else if (/raggedleft/.test(inner)) nextAlign = "right";
        else if (/raggedright/.test(inner)) nextAlign = "left";
        i = j;
        continue;
      }
    }
    const defAlign = ch === "r" ? "right" : ch === "c" ? "center" : "left";
    const align = nextAlign || defAlign;
    nextAlign = null;
    if (ch === "l" || ch === "c" || ch === "r") {
      cols.push({ type: "auto", align });
      i++;
    } else if (ch === "X") {
      cols.push({ type: "stretch", align });
      i++;
    } else if (/[pmb]/.test(ch)) {
      // skip optional fixed-width arg
      let j = i + 1;
      if (s[j] === "{") {
        let depth = 0;
        while (j < s.length) {
          if (s[j] === "{") depth++;
          else if (s[j] === "}") {
            depth--;
            if (!depth) {
              j++;
              break;
            }
          }
          j++;
        }
      }
      cols.push({ type: "fixed", align });
      i = j;
    } else {
      i++;
    }
  }
  return cols;
}

/** Convert inline markdown bold/italic to HTML for use inside HTML tables */
export function inlineMdToHtml(text) {
  return String(text || "")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>")
    .replace(/`([^`]+)`/g, "<code>$1</code>");
}

export function stripInlineMd(text) {
  return String(text || "")
    .replace(/<[^>]*>/g, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .trim();
}

/**
 * Render parsed table rows as an HTML table, honouring column spec widths.
 * Used when the col spec contains stretch (X) columns.
 */
export function renderTabularAsHtml(rows, colSpec) {
  const getCellStyle = (colIndex, isHeader) => {
    const col = colSpec ? colSpec[colIndex] : null;
    const parts = [
      "border:1px solid #e2e8f0",
      "padding:6px 10px",
      "vertical-align:top",
    ];
    if (isHeader) parts.push("font-weight:600", "background:#f8fafc");
    if (!col || col.type === "auto")
      parts.push("white-space:nowrap", "width:1%");
    if (col && col.align === "right") parts.push("text-align:right");
    else if (col && col.align === "center") parts.push("text-align:center");
    return `style="${parts.join(";")}"`;
  };

  const header = rows[0];
  const body = rows.slice(1);
  const th = header
    .map((h, i) => `<td ${getCellStyle(i, true)}>${inlineMdToHtml(h)}</td>`)
    .join("");
  const trs = body
    .map((row) => {
      const tds = row
        .map(
          (c, i) => `<td ${getCellStyle(i, false)}>${inlineMdToHtml(c)}</td>`,
        )
        .join("");
      return `<tr>${tds}</tr>`;
    })
    .join("\n");
  return `<table style="border-collapse:collapse;width:100%;table-layout:auto"><tbody><tr>${th}</tr>\n${trs}</tbody></table>`;
}

export function countNonEmptyCells(row) {
  return (row || []).filter((cell) => String(cell || "").trim()).length;
}

export function expandCompositeHeaderLabels(row) {
  const expanded = [];
  let activeLabel = "";
  for (let index = 0; index < (row || []).length; index += 1) {
    const rawCell = String(row[index] || "").trim();
    if (rawCell) {
      activeLabel = rawCell;
      expanded.push(rawCell);
      continue;
    }
    expanded.push(activeLabel || "");
  }
  return expanded;
}

export function mergeCompositeHeaderRows(rows) {
  if (!Array.isArray(rows) || rows.length < 2) return rows;

  const firstRow = rows[0] || [];
  const secondRow = rows[1] || [];
  const firstRowFilled = countNonEmptyCells(firstRow);
  const secondRowFilled = countNonEmptyCells(secondRow);
  const minMeaningfulCells = Math.max(2, Math.ceil(firstRow.length / 2));

  if (
    firstRowFilled === 0 ||
    secondRowFilled < minMeaningfulCells ||
    firstRowFilled >= secondRowFilled
  ) {
    return rows;
  }

  const expandedTop = expandCompositeHeaderLabels(firstRow);
  const mergedHeader = secondRow.map((cell, index) => {
    const top = String(expandedTop[index] || "").trim();
    const bottom = String(cell || "").trim();
    if (top && bottom && top !== bottom) return `${top} ${bottom}`.trim();
    return bottom || top || "";
  });

  return [mergedHeader, ...rows.slice(2)];
}

export function convertTabularBlock(block, options = {}) {
  let content = String(block || "");

  // Strip structural/layout commands that don't carry cell content
  content = content
    .replace(/\\noalign\{[^{}]*\}/g, "")
    .replace(/\\hline/g, "")
    .replace(/\\toprule|\\midrule|\\bottomrule/g, "")
    .replace(/\\cline\{[^}]*\}/g, "")
    .replace(/\\arrayrulecolor\{[^{}]*\}/g, "")
    .trim();

  // Resolve multi-arg commands and colour macros before cell splitting
  // Allow one level of nested braces in the text arg (e.g. \textbf{Turma})
  content = content
    .replace(/\\multirow\{[^{}]*\}\{[^{}]*\}\{((?:[^{}]|\{[^{}]*\})*)\}/g, "$1")
    // \multicolumn{n}{spec}{text} → text + (n-1) empty cells to preserve column alignment
    .replace(
      /\\multicolumn\{(\d+)\}\{[^{}]*\}\{((?:[^{}]|\{[^{}]*\})*)\}/g,
      (_, n, text) => text + "&".repeat(Math.max(0, parseInt(n, 10) - 1)),
    )
    .replace(/\\rowcolor\{[^{}]*\}/g, "")
    .replace(/\\cellcolor\{[^{}]*\}/g, "")
    .replace(/\\color\{[^{}]*\}/g, "")
    .replace(/\\checkmark/g, "\u2713")
    .replace(/\\times/g, "\u00d7")
    .replace(/\\cdot/g, "\u00b7");

  const rawRows = content
    .split(/\\\\(?:\[[^\]]*\])?/)
    .map((row) => row.trim())
    .filter(Boolean);

  if (!rawRows.length) return "";

  const rows = rawRows.map((row) => {
    const normalized = row
      .replace(/\\\$/g, "\u0024") // \$ → literal $ (before other processing)
      .replace(/\\%/g, "%")
      .replace(/\\_/g, "_")
      .replace(/\\,/g, "") // LaTeX thin space — invisible, drop it
      .trim();

    return normalized
      .split("&")
      .map((cell) =>
        cleanupBeamerText(cell, options).replace(/\|/g, "\\|").trim(),
      );
  });

  const colCount = Math.max(...rows.map((r) => r.length));
  rows.forEach((r) => {
    while (r.length < colCount) r.push("");
  });

  const normalizedRows = mergeCompositeHeaderRows(rows);

  if (options.dynamicTables !== false) {
    const dynamicRows = normalizedRows.map((row) =>
      row.map((cell) => stripInlineMd(cell)),
    );
    return buildTableDirectiveHtml({
      title: "",
      text: rowsToDelimitedText(dynamicRows, ","),
      separator: ",",
      hideTitle: true,
      discreet: true,
      preserveEmptyTitle: true,
    });
  }

  // If column spec contains stretch (X) columns, produce an HTML table with
  // proper auto/stretch widths instead of equal-width markdown columns.
  if (options.colSpec) {
    const colSpec = parseColSpec(options.colSpec);
    if (colSpec.some((c) => c.type === "stretch")) {
      return renderTabularAsHtml(normalizedRows, colSpec);
    }
  }

  const header = normalizedRows[0];
  const separator = new Array(colCount).fill("---");
  const body = normalizedRows.slice(1);

  const lines = [
    `| ${header.join(" | ")} |`,
    `| ${separator.join(" | ")} |`,
    ...body.map((r) => `| ${r.join(" | ")} |`),
  ];

  return lines.join("\n");
}

/**
 * Replace all instances of \begin{envName}...\end{envName} in `text`,
 * skipping the column-spec arg (and optional leading width arg) using proper
 * balanced-brace counting — handles arbitrarily-nested specs like
 * >{\centering\arraybackslash\columncolor{c}}p{2cm} or !{\color{blue}\vrule}.
 */
export function replaceTabularEnv(
  text,
  envName,
  hasWidthArg,
  converterOptions,
) {
  const opener = `\\begin{${envName}}`;
  const closer = `\\end{${envName}}`;

  function skipBraces(s, pos) {
    if (s[pos] !== "{") return pos;
    let depth = 0;
    for (let i = pos; i < s.length; i++) {
      if (s[i] === "{") depth++;
      else if (s[i] === "}") {
        depth--;
        if (depth === 0) return i + 1;
      }
    }
    return s.length;
  }

  let result = "";
  let pos = 0;
  while (pos < text.length) {
    const idx = text.indexOf(opener, pos);
    if (idx === -1) {
      result += text.slice(pos);
      break;
    }
    result += text.slice(pos, idx);
    let p = idx + opener.length;
    if (hasWidthArg && text[p] === "{") p = skipBraces(text, p);
    if (text[p] !== "{") {
      result += text[idx];
      pos = idx + 1;
      continue;
    }
    const specStart = p + 1; // save spec content start
    p = skipBraces(text, p); // skip column-spec
    const colSpec = text.slice(specStart, p - 1); // extract spec text
    const closeIdx = text.indexOf(closer, p);
    if (closeIdx === -1) {
      result += text.slice(idx);
      break;
    }
    result += convertTabularBlock(text.slice(p, closeIdx), {
      ...converterOptions,
      colSpec,
    });
    pos = closeIdx + closer.length;
  }
  return result;
}

/**
 * Convert a markdown table block (array of pipe-delimited lines) to an HTML <table>.
 * Returns null if the lines don't form a valid table.
 */
export function convertMarkdownTableToHtml(tableLines) {
  if (tableLines.length < 2) return null;
  const isSepLine = (l) => /^\|[\s|:~-]+\|$/.test(l);
  if (!isSepLine(tableLines[1])) return null;
  const parseCells = (line) =>
    line
      .split("|")
      .filter((_, i, a) => i > 0 && i < a.length - 1)
      .map((c) => c.trim());
  const header = parseCells(tableLines[0]);
  const bodyRows = tableLines.slice(2).map(parseCells);
  // Use only <table>/<tbody>/<tr>/<td> — these are stashed by cleanupBeamerText
  // (<thead> and <th> are not stashed and would get stripped)
  const hrow = `<tr>${header.map((h) => `<td style="border:1px solid #ddd;padding:4px 8px;font-weight:600">${h}</td>`).join("")}</tr>`;
  const trs = bodyRows
    .map((row) => {
      const tds = row
        .map(
          (c) => `<td style="border:1px solid #ddd;padding:4px 8px">${c}</td>`,
        )
        .join("");
      return `<tr>${tds}</tr>`;
    })
    .join("");
  return `<table style="border-collapse:collapse;width:100%;font-size:0.9em;"><tbody>${hrow}${trs}</tbody></table>`;
}
