import { cleanupBeamerText } from "./text-cleanup.js";
import { normalizeCssLengthFromTeX } from "./graphics.js";
import { inlineMdToHtml, convertMarkdownTableToHtml } from "./tabular.js";
import { convertBeamerBodyToMarkdown } from "./block-converters.js";

/**
 * Renders multiple column markdown bodies into a responsive CSS grid layout.
 *
 * @param {string[]} columnBodies Array of markdown bodies for each column
 * @param {string[]} [columnWidths=[]] Optional array of CSS widths for each column
 * @returns {string} HTML representation of columns grid
 */
export function renderColumnsAsHtmlTable(columnBodies, columnWidths = []) {
  const columnCount = Math.max(1, (columnBodies || []).length);
  const gridTemplate =
    Array.isArray(columnWidths) && columnWidths.length === columnCount
      ? columnWidths.map((width) => String(width || "minmax(0, 1fr)")).join(" ")
      : `repeat(${columnCount}, minmax(0, 1fr))`;
  const cells = (columnBodies || []).map((body) => {
    const rawLines = String(body || "")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);

    const isHtmlLine = (line) =>
      /^<\/?(?:div|span|img|table|tbody|tr|td|br|ul|ol|li|strong|em|code)\b/i.test(
        line,
      );
    const parts = [];
    let i = 0;

    while (i < rawLines.length) {
      const line = rawLines[i];

      // Detect markdown table: pipe-delimited header + separator on next line
      if (
        line.startsWith("|") &&
        i + 1 < rawLines.length &&
        /^\|[\s|:~-]+\|$/.test(rawLines[i + 1])
      ) {
        const tableLines = [];
        while (i < rawLines.length && rawLines[i].startsWith("|")) {
          tableLines.push(rawLines[i]);
          i += 1;
        }
        const html = convertMarkdownTableToHtml(tableLines);
        parts.push(html || tableLines.join("<br>"));
        continue;
      }

      // Preserve display-math blocks intact so KaTeX can render them later.
      if (line === "$$") {
        const mathLines = [line];
        i += 1;
        while (i < rawLines.length) {
          mathLines.push(rawLines[i]);
          const current = rawLines[i];
          i += 1;
          if (current === "$$") break;
        }
        const compactMath = mathLines.join(" ").replace(/\s+/g, " ").trim();
        parts.push(`<div class="md-math-display">${compactMath}</div>`);
        continue;
      }

      if (/^[*-]\s+/.test(line)) {
        const items = [];
        while (i < rawLines.length && /^[*-]\s+/.test(rawLines[i])) {
          items.push(rawLines[i].replace(/^[*-]\s+/, ""));
          i += 1;
        }
        parts.push(
          `<ul style="margin:0; padding-left:1.2em;">${items.map((item) => `<li>${inlineMdToHtml(item)}</li>`).join("")}</ul>`,
        );
        continue;
      }

      if (/^\d+\.\s+/.test(line)) {
        const items = [];
        while (i < rawLines.length && /^\d+\.\s+/.test(rawLines[i])) {
          items.push(rawLines[i].replace(/^\d+\.\s+/, ""));
          i += 1;
        }
        parts.push(
          `<ol style="margin:0; padding-left:1.2em;">${items.map((item) => `<li>${inlineMdToHtml(item)}</li>`).join("")}</ol>`,
        );
        continue;
      }

      if (isHtmlLine(line)) {
        parts.push(line);
        i += 1;
        continue;
      }

      const paragraphLines = [];
      while (i < rawLines.length) {
        const current = rawLines[i];
        if (
          (current.startsWith("|") &&
            i + 1 < rawLines.length &&
            /^\|[\s|:~-]+\|$/.test(rawLines[i + 1])) ||
          current === "$$" ||
          /^[*-]\s+/.test(current) ||
          /^\d+\.\s+/.test(current) ||
          isHtmlLine(current)
        ) {
          break;
        }
        paragraphLines.push(current);
        i += 1;
      }

      const paragraphHtml = paragraphLines
        .map((entry) => {
          if (/^#{1,6}\s+/.test(entry)) {
            return `<strong>${inlineMdToHtml(entry.replace(/^#{1,6}\s+/, ""))}</strong>`;
          }
          return inlineMdToHtml(entry);
        })
        .join("<br>");

      if (paragraphHtml) {
        parts.push(`<div class="md-column-block">${paragraphHtml}</div>`);
      }
    }

    const htmlContent = parts.join("");
    return `<div class="md-column" style="padding:0.5rem;">${htmlContent}</div>`;
  });

  return `\n<div class="md-columns" style="display:grid; grid-template-columns:${gridTemplate}; gap:0.75rem; align-items:start;">${cells.join("")}</div>\n`;
}

/**
 * Converts adjacent minipage environments into a multi-column grid layout.
 *
 * @param {string} text Source text containing minipage blocks
 * @param {Object} [options={}] Options including stashHtmlBlock and convertBody
 * @returns {string} Text with minipages converted to columns
 */
export function convertMinipageGroups(text, options = {}) {
  const source = String(text || "");
  const minipageRegex =
    /\\begin\{minipage\}(?:\[[^\]]*\])?\{([^}]*)\}([\s\S]*?)\\end\{minipage\}/g;
  const blocks = [];
  let match;

  while ((match = minipageRegex.exec(source)) !== null) {
    blocks.push({
      start: match.index,
      end: minipageRegex.lastIndex,
      widthSpec: String(match[1] || "").trim(),
      body: String(match[2] || ""),
    });
  }

  if (!blocks.length) return source;

  const separatorRegex = /^(?:\s|%[^\n]*\n|\\hfill|\\vspace\*?\{[^}]*\})*$/;
  let result = "";
  let pos = 0;
  let index = 0;

  const convertBody = options.convertBody || convertBeamerBodyToMarkdown;

  while (index < blocks.length) {
    const block = blocks[index];
    result += source.slice(pos, block.start);

    const group = [block];
    let groupEnd = block.end;
    let nextIndex = index + 1;

    while (nextIndex < blocks.length) {
      const separator = source.slice(groupEnd, blocks[nextIndex].start);
      if (!separatorRegex.test(separator)) break;
      group.push(blocks[nextIndex]);
      groupEnd = blocks[nextIndex].end;
      nextIndex += 1;
    }

    if (group.length >= 2) {
      const columnBodies = group.map(({ body }) =>
        convertBody(body, {
          ...options,
          skipColumns: true,
          skipMinipages: true,
          stashHtmlBlock: null,
        }).trim(),
      );
      const columnWidths = group.map(({ widthSpec }) => {
        const cssWidth = normalizeCssLengthFromTeX(widthSpec);
        return cssWidth && cssWidth.endsWith("%") ? cssWidth : "minmax(0, 1fr)";
      });
      const html = renderColumnsAsHtmlTable(columnBodies, columnWidths);
      result +=
        typeof options.stashHtmlBlock === "function"
          ? options.stashHtmlBlock(html)
          : html;
      pos = groupEnd;
      index = nextIndex;
      continue;
    }

    result += source.slice(block.start, block.end);
    pos = block.end;
    index += 1;
  }

  result += source.slice(pos);
  return result;
}

/**
 * Converts a Beamer `columns` environment to a responsive HTML layout or markdown.
 *
 * @param {string} block Content of the columns environment
 * @param {Object} [options={}] Parsing options
 * @returns {string} Converted layout
 */
export function convertColumnsBlock(block, options = {}) {
  const source = String(block || "");
  const columns = [];
  const columnRegex =
    /\\begin\{column\}(?:\[[^\]]*\])?\{[^}]*\}([\s\S]*?)\\end\{column\}/g;
  let match;

  const convertBody = options.convertBody || convertBeamerBodyToMarkdown;

  while ((match = columnRegex.exec(source)) !== null) {
    const columnBody = convertBody(match[1] || "", {
      ...options,
      skipColumns: true,
    }).trim();
    if (columnBody) columns.push(columnBody);
  }

  if (!columns.length) {
    const markerRegex = /\\column\{[^}]*\}/g;
    const markers = [];
    let markerMatch;

    while ((markerMatch = markerRegex.exec(source)) !== null) {
      markers.push({
        start: markerMatch.index,
        end: markerMatch.index + markerMatch[0].length,
      });
    }

    if (markers.length) {
      for (let index = 0; index < markers.length; index += 1) {
        const bodyStart = markers[index].end;
        const bodyEnd =
          index + 1 < markers.length ? markers[index + 1].start : source.length;
        const rawBody = source.slice(bodyStart, bodyEnd);
        const columnBody = convertBody(rawBody, {
          ...options,
          skipColumns: true,
        }).trim();
        if (columnBody) columns.push(columnBody);
      }
    }
  }

  if (!columns.length) {
    return cleanupBeamerText(source, options);
  }

  // As colunas SEMPRE viram a grade (md-columns). A regra antiga que
  // degradava para `columns.join("\n\n")` quando havia matemática empilhava
  // as colunas na vertical e a slide deixava de ocupar a largura toda — era
  // o caso de `\column{...}$C_{10}$...`. A grade preserva `$...$` inline
  // (inlineMdToHtml não mexe no delimitador) e trata blocos `$$` em
  // renderColumnsAsHtmlTable, então o KaTeX do viewer renderiza normalmente.
  const html = renderColumnsAsHtmlTable(columns);
  return typeof options.stashHtmlBlock === "function"
    ? options.stashHtmlBlock(html)
    : html;
}
