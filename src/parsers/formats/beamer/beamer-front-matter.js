// Extração e normalização do front matter do Beamer (\title, \author,
// \institute, \date). Código movido verbatim de beamer-server-parser.js.

import { cleanupBeamerText } from "./text-cleanup.js";
import { extractLatexCommandArgument } from "./block-converters.js";

/**
 * Normalizes Beamer front matter after text cleanup.
 *
 * Input: raw Beamer command content such as `\title{...}` or `\institute{...}`.
 * Output: one plain-text line with HTML stripped, repeated whitespace collapsed,
 * and comma spacing normalized.
 *
 * @param {string} rawValue
 * @param {object} [options]
 * @returns {string}
 */
function normalizeBeamerFrontMatterText(rawValue, options = {}) {
  // Repassa options.diagnostics para cleanupBeamerText. Os callers
  // que ja tem diagnosticsCtx no escopo (parseBeamerToSlides) passam
  // via spread ({ ...options, diagnostics: diagnosticsCtx }); callers
  // que nao tem (testes diretos da helper) passam diagnostics no
  // proprio options, ou nada (back-compat).
  return cleanupBeamerText(rawValue, options)
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\s*,\s*/g, ", ")
    .replace(/^,\s*|\s*,\s*$/g, "")
    .trim();
}

/**
 * Removes figure-like LaTeX content from front matter fields that should be text-only.
 *
 * Input: raw command body from fields such as `\institute{...}` that may contain
 * `figure`, `minipage`, `\includegraphics`, `\centering`, or `\hfill` markup.
 * Output: the same string with non-text layout/media fragments removed so later
 * normalization can derive a readable plain-text label.
 *
 * @param {string} rawValue
 * @returns {string}
 */
function stripNonTextFrontMatterContent(rawValue) {
  return String(rawValue || "")
    .replace(/\\begin\{figure\}(?:\[[^\]]*\])?[\s\S]*?\\end\{figure\}/g, " ")
    .replace(
      /\\begin\{minipage\}(?:\[[^\]]*\])?\{[^}]*\}[\s\S]*?\\end\{minipage\}/g,
      " ",
    )
    .replace(/\\includegraphics(?:\[[^\]]*\])?\{[^}]*\}/g, " ")
    .replace(/\\centering\b/g, " ")
    .replace(/\\hfill\b/g, " ")
    .trim();
}

/**
 * Extracts one Beamer command argument and returns its normalized text form.
 *
 * Input: the full TeX source, a regex that matches the opening of the command,
 * optional cleanup options, and an optional raw-value transformer.
 * Output: normalized plain text for the first matching command or an empty string.
 *
 * @param {string} sourceTex
 * @param {RegExp} commandRegex
 * @param {object} [options]
 * @param {(rawValue: string) => string} [transformRaw]
 * @returns {string}
 */
function extractBeamerCommandArgumentText(
  sourceTex,
  commandRegex,
  options = {},
  transformRaw,
) {
  const extracted = extractLatexCommandArgument(sourceTex, commandRegex);
  if (!extracted || !String(extracted.value || "").trim()) return "";
  const rawValue =
    typeof transformRaw === "function"
      ? transformRaw(extracted.value)
      : extracted.value;
  return normalizeBeamerFrontMatterText(rawValue, options);
}

/**
 * Extracts the document title from Beamer source.
 *
 * @param {string} sourceTex
 * @param {object} [options]
 * @returns {string}
 */
function extractBeamerDocumentTitle(sourceTex, options = {}) {
  return extractBeamerCommandArgumentText(
    sourceTex,
    /\\title(?:\[[^\]]*\])?\s*\{/i,
    options,
  );
}

/**
 * Extracts presentation-level Beamer front matter.
 *
 * Input: full Beamer source text.
 * Output: an object with normalized `title`, `author`, `institute`, and `date`.
 * The `institute` field is sanitized through `stripNonTextFrontMatterContent`
 * before text normalization so logos and layout containers do not leak into metadata.
 *
 * @param {string} sourceTex
 * @param {object} [options]
 * @returns {{ title: string, author: string, institute: string, date: string }}
 */
function extractBeamerFrontMatter(sourceTex, options = {}) {
  const source = String(sourceTex || "");
  const title = extractBeamerCommandArgumentText(
    source,
    /\\title(?:\[[^\]]*\])?\s*\{/i,
    options,
  );
  const author = extractBeamerCommandArgumentText(
    source,
    /\\author(?:\[[^\]]*\])?\s*\{/i,
    options,
  );
  const institute = extractBeamerCommandArgumentText(
    source,
    /\\institute(?:\[[^\]]*\])?\s*\{/i,
    options,
    stripNonTextFrontMatterContent,
  );
  const date = extractBeamerCommandArgumentText(
    source,
    /\\date(?:\[[^\]]*\])?\s*\{/i,
    options,
  );

  return { title, author, institute, date };
}

export {
  normalizeBeamerFrontMatterText,
  stripNonTextFrontMatterContent,
  extractBeamerCommandArgumentText,
  extractBeamerDocumentTitle,
  extractBeamerFrontMatter,
};
