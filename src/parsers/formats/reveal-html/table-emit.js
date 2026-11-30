import { decodeHtmlEntities } from "./entities.js";

export const COLUMN_BREAK_TOKEN = "@@REVEALCOLBR@@";

/**
 * Strips HTML tags, decodes entities, and collapses whitespace to a single line.
 *
 * @param {string} html Raw HTML fragment
 * @returns {string} Plain inline text
 */
export function toInlineText(html) {
  return decodeHtmlEntities(String(html || ""))
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Escapes table cell delimiters (|).
 *
 * @param {string} text Raw text
 * @returns {string} Escaped cell text
 */
export function escapeTableCell(text) {
  return String(text || "")
    .replace(/\|/g, "\\|")
    .trim();
}

/**
 * Converts HTML content inside a column into single-cell text with line break tokens.
 *
 * @param {string} html Inner column HTML
 * @returns {string} Formatted cell text
 */
export function toColumnCellText(html) {
  return decodeHtmlEntities(String(html || ""))
    .replace(/<li\b[^>]*>/gi, "\n• ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|section|article|blockquote|pre|ul|ol|li)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/\n/g, COLUMN_BREAK_TOKEN)
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * Converts <li> elements from list HTML into an array of formatted bullet or numbered items.
 *
 * @param {string} listInnerHtml Inner list HTML
 * @param {boolean} [ordered=false] Whether the list is ordered
 * @returns {string[]} Formatted item lines
 */
export function listInnerToItems(listInnerHtml, ordered = false) {
  const source = String(listInnerHtml || "");
  const matches = source.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi);
  const items = [];
  let index = 1;

  for (const match of matches) {
    const text = toInlineText(match[1]);
    if (!text) continue;
    if (ordered) {
      items.push(`${index}. ${text}`);
      index += 1;
    } else {
      items.push(`• ${text}`);
    }
  }

  return items;
}

/**
 * Converts two adjacent <ul> or <ol> lists into a 2-column Markdown table.
 *
 * @param {string} html Source HTML
 * @returns {string} Converted HTML/Markdown
 */
export function convertAdjacentListsToColumnsMarkdown(html) {
  const source = String(html || "");
  const pairRegex =
    /<(ul|ol)\b[^>]*>([\s\S]*?)<\/\1>\s*(?:<\/div>\s*)?(?:<div\b[^>]*>\s*)?<(ul|ol)\b[^>]*>([\s\S]*?)<\/\3>/gi;

  return source.replace(
    pairRegex,
    (_, leftType, leftInner, rightType, rightInner) => {
      const leftItems = listInnerToItems(
        leftInner,
        String(leftType).toLowerCase() === "ol",
      );
      const rightItems = listInnerToItems(
        rightInner,
        String(rightType).toLowerCase() === "ol",
      );
      if (!leftItems.length || !rightItems.length) {
        return _;
      }

      const leftCell = escapeTableCell(leftItems.join(COLUMN_BREAK_TOKEN));
      const rightCell = escapeTableCell(rightItems.join(COLUMN_BREAK_TOKEN));
      return `\n\n| Coluna 1 | Coluna 2 |\n| --- | --- |\n| ${leftCell} | ${rightCell} |\n\n`;
    },
  );
}

/**
 * Converts generic Reveal multi-column containers (<div class="columns">) into a Markdown table.
 *
 * @param {string} html Source HTML
 * @returns {string} Converted HTML/Markdown
 */
export function convertRevealColumnsToMarkdown(html) {
  const source = String(html || "");
  const columnsWrapperRegex =
    /<div\b[^>]*class=["'][^"']*\bcolumns\b[^"']*["'][^>]*>\s*((?:<div\b[^>]*class=["'][^"']*\bcolumn\b[^"']*["'][^>]*>[\s\S]*?<\/div>\s*){2,})<\/div>/gi;
  return source.replace(columnsWrapperRegex, (fullMatch, columnsInner) => {
    const columnMatches = Array.from(
      String(columnsInner || "").matchAll(
        /<div\b[^>]*class=["'][^"']*\bcolumn\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/gi,
      ),
    );

    if (columnMatches.length < 2) return fullMatch;

    const headers = columnMatches.map((_, idx) => `Coluna ${idx + 1}`);
    const cells = columnMatches.map((match) =>
      escapeTableCell(toColumnCellText(match[1])),
    );

    if (cells.every((cell) => !cell)) return fullMatch;

    return `\n\n| ${headers.join(" | ")} |\n| ${headers.map(() => "---").join(" | ")} |\n| ${cells.join(" | ")} |\n\n`;
  });
}

/**
 * Converts HTML <table> elements into GFM Markdown tables.
 *
 * @param {string} html Source HTML
 * @returns {string} Converted Markdown tables
 */
export function convertHtmlTableToMarkdown(html) {
  return String(html || "").replace(
    /<table\b[^>]*>([\s\S]*?)<\/table>/gi,
    (_, tableContent) => {
      const rows = [];
      const trMatches = tableContent.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi);

      for (const trMatch of trMatches) {
        const cells = [];
        const cellMatches = trMatch[1].matchAll(
          /<(th|td)\b[^>]*>([\s\S]*?)<\/\1>/gi,
        );
        for (const cellMatch of cellMatches) {
          cells.push(escapeTableCell(toInlineText(cellMatch[2])));
        }
        if (cells.length) rows.push(cells);
      }

      if (!rows.length) return "";

      const header = rows[0];
      const separator = header.map(() => "---");
      const dataRows = rows.slice(1);

      let md = `\n\n| ${header.join(" | ")} |\n`;
      md += `| ${separator.join(" | ")} |\n`;
      for (const row of dataRows) {
        while (row.length < header.length) row.push("");
        md += `| ${row.join(" | ")} |\n`;
      }

      return md + "\n";
    },
  );
}
