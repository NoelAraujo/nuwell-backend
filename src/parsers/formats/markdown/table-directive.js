"use strict";

import { escapeHtml } from "../shared/util.js";

const TABLE_DIRECTIVE_REGEX =
  /^:::table(?:\s+([^\n]*))?\n([\s\S]*?)\n?:::(?=\n|$)/gm;

function encodeBase64Utf8(text) {
  return Buffer.from(String(text || ""), "utf8").toString("base64");
}

function stripWrappingQuotes(value) {
  const source = String(value || "").trim();
  if (!source) return "";
  if (
    (source.startsWith('"') && source.endsWith('"')) ||
    (source.startsWith("'") && source.endsWith("'"))
  ) {
    return source.slice(1, -1).trim();
  }
  return source;
}

function parseDirectiveHeaderOptions(rawHeader) {
  const source = String(rawHeader || "").trim();
  if (!source) return { title: "", source: "" };

  const options = { title: "", source: "" };
  const consumedRanges = [];
  const optionRegex = /([a-zA-Z][a-zA-Z0-9_-]*)\s*=\s*("[^"]*"|'[^']*'|\S+)/g;
  let match;

  while ((match = optionRegex.exec(source)) !== null) {
    const key = String(match[1] || "")
      .trim()
      .toLowerCase();
    const value = stripWrappingQuotes(match[2] || "");
    consumedRanges.push([match.index, match.index + match[0].length]);
    if (key === "title" || key === "name" || key === "titulo")
      options.title = value;
    if (
      key === "source" ||
      key === "src" ||
      key === "arquivo" ||
      key === "file" ||
      key === "csv"
    )
      options.source = value;
  }

  const remainderChars = source.split("");
  consumedRanges.forEach(([start, end]) => {
    for (let index = start; index < end; index += 1) {
      remainderChars[index] = " ";
    }
  });
  const remainder = remainderChars.join("").trim().replace(/\s+/g, " ");
  if (!options.title && remainder) options.title = remainder;

  return options;
}

function splitDirectiveBodyLines(body) {
  return String(body || "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => String(line || ""));
}

function extractTableDirectiveBodyConfig(body) {
  const lines = splitDirectiveBodyLines(body);
  const contentLines = [];
  const config = { title: "", source: "" };

  lines.forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed) {
      contentLines.push(line);
      return;
    }

    const configMatch = trimmed.match(
      /^(title|titulo|source|src|arquivo|file|csv)\s*:\s*(.+)$/i,
    );
    if (configMatch) {
      const key = String(configMatch[1] || "")
        .trim()
        .toLowerCase();
      const value = stripWrappingQuotes(configMatch[2] || "");
      if ((key === "title" || key === "titulo") && !config.title)
        config.title = value;
      if (
        (key === "source" ||
          key === "src" ||
          key === "arquivo" ||
          key === "file" ||
          key === "csv") &&
        !config.source
      )
        config.source = value;
      return;
    }

    contentLines.push(line);
  });

  const content = contentLines.join("\n").trim();
  if (
    !config.source &&
    content &&
    !content.includes("\n") &&
    /\.(csv|tsv)$/i.test(content)
  ) {
    config.source = content;
    return { ...config, content: "" };
  }

  return { ...config, content };
}

function rowsToDelimitedText(rows, separator) {
  const sep = separator || ",";
  return rows
    .map((row) =>
      row
        .map((cell) => {
          const text = String(cell ?? "");
          if (
            !text.includes('"') &&
            !text.includes("\n") &&
            !text.includes("\r") &&
            !text.includes(sep)
          ) {
            return text;
          }
          return `"${text.replace(/"/g, '""')}"`;
        })
        .join(sep),
    )
    .join("\n");
}

function splitMarkdownTableCells(line) {
  return String(line || "")
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

function isMarkdownTableSeparator(line) {
  const cells = splitMarkdownTableCells(line);
  if (!cells.length) return false;
  return cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

function parseMarkdownTableRows(tableMarkdown) {
  const lines = String(tableMarkdown || "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => String(line || "").trim())
    .filter(Boolean);

  if (lines.length < 2) return null;
  if (!lines[0].includes("|") || !isMarkdownTableSeparator(lines[1]))
    return null;

  const rows = [splitMarkdownTableCells(lines[0])];
  for (let index = 2; index < lines.length; index += 1) {
    const line = lines[index];
    if (!line.includes("|")) return null;
    rows.push(splitMarkdownTableCells(line));
  }

  return rows;
}

export function buildTableDirectiveHtml({
  title,
  text,
  separator,
  hideTitle = false,
  discreet = false,
  preserveEmptyTitle = false,
}) {
  const rawTitle = String(title || "").trim();
  const resolvedTitle = preserveEmptyTitle ? rawTitle : rawTitle || "Tabela";
  const resolvedSeparator = separator || ",";
  const contentB64 = encodeBase64Utf8(text || "");
  const hideTitleAttr = hideTitle ? ' data-csv-table-hide-title="true"' : "";
  const discreetAttr = discreet ? ' data-csv-table-discreet="true"' : "";
  return `<div class="csv-table-widget csv-table-inline-widget" data-csv-table-root="true" data-csv-table-title="${escapeHtml(resolvedTitle)}" data-csv-table-content-b64="${escapeHtml(contentB64)}" data-csv-table-separator="${escapeHtml(resolvedSeparator)}"${hideTitleAttr}${discreetAttr}></div>`;
}

function buildTableDirectiveErrorHtml(message) {
  return `<div class="md-table-wrap"><p>${escapeHtml(message || "Nao foi possivel carregar a tabela.")}</p></div>`;
}

function normalizeResolvedTableSource(result) {
  if (!result) return null;
  if (typeof result === "string") {
    return {
      text: result,
      filename: "",
      separator: /\t/.test(result) ? "\t" : ",",
    };
  }

  return {
    text: String(result.text || ""),
    filename: String(result.filename || ""),
    separator: result.separator === "\t" ? "\t" : result.separator || ",",
  };
}

function resolveInlineTableDirectiveSync(rawHeader, rawBody) {
  const headerOptions = parseDirectiveHeaderOptions(rawHeader);
  const bodyConfig = extractTableDirectiveBodyConfig(rawBody);
  const title = bodyConfig.title || headerOptions.title || "";
  const explicitSource = bodyConfig.source || headerOptions.source || "";

  if (explicitSource) {
    return buildTableDirectiveErrorHtml(
      `Tabela referenciada nao encontrada: ${explicitSource}`,
    );
  }

  const content = String(bodyConfig.content || "").trim();
  if (!content) {
    return buildTableDirectiveErrorHtml(
      "A diretiva :::table precisa de uma tabela markdown ou de um arquivo CSV/TSV.",
    );
  }

  const markdownRows = parseMarkdownTableRows(content);
  if (markdownRows) {
    return buildTableDirectiveHtml({
      title,
      text: rowsToDelimitedText(markdownRows, ","),
      separator: ",",
    });
  }

  const separator = /\t/.test(content) ? "\t" : ",";
  return buildTableDirectiveHtml({ title, text: content, separator });
}

async function resolveInlineTableDirectiveAsync(
  rawHeader,
  rawBody,
  options = {},
) {
  const headerOptions = parseDirectiveHeaderOptions(rawHeader);
  const bodyConfig = extractTableDirectiveBodyConfig(rawBody);
  const title = bodyConfig.title || headerOptions.title || "";
  const explicitSource = bodyConfig.source || headerOptions.source || "";

  if (explicitSource) {
    const resolved =
      typeof options.resolveTableSource === "function"
        ? normalizeResolvedTableSource(
            await options.resolveTableSource(explicitSource),
          )
        : null;
    if (!resolved || !String(resolved.text || "").trim()) {
      return buildTableDirectiveErrorHtml(
        `Tabela referenciada nao encontrada: ${explicitSource}`,
      );
    }
    return buildTableDirectiveHtml({
      title: title || resolved.filename || explicitSource,
      text: resolved.text,
      separator: resolved.separator,
    });
  }

  return resolveInlineTableDirectiveSync(rawHeader, rawBody);
}

/**
 * Replaces :::table directives with inline CSV widget placeholders using synchronous resolution.
 * @param {string} markdownSource
 * @returns {string}
 */
export function replaceTableDirectivesSync(markdownSource) {
  return String(markdownSource || "").replace(
    TABLE_DIRECTIVE_REGEX,
    (_match, rawHeader, rawBody) => {
      return resolveInlineTableDirectiveSync(rawHeader, rawBody);
    },
  );
}

/**
 * Replaces :::table directives with async source resolution for CSV and TSV assets.
 * @param {string} markdownSource
 * @param {{ resolveTableSource?: (source: string) => Promise<string | { text?: string, filename?: string, separator?: string }> }} [options]
 * @returns {Promise<string>}
 */
export async function replaceTableDirectivesAsync(
  markdownSource,
  options = {},
) {
  const source = String(markdownSource || "");
  let cursor = 0;
  let output = "";
  let match;

  TABLE_DIRECTIVE_REGEX.lastIndex = 0;
  while ((match = TABLE_DIRECTIVE_REGEX.exec(source)) !== null) {
    output += source.slice(cursor, match.index);
    output += await resolveInlineTableDirectiveAsync(
      match[1],
      match[2],
      options,
    );
    cursor = match.index + match[0].length;
  }
  output += source.slice(cursor);
  TABLE_DIRECTIVE_REGEX.lastIndex = 0;
  return output;
}
