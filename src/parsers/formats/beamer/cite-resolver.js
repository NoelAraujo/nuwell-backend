/**
 * cite-resolver.js
 *
 * Pure, framework-agnostic helpers for per-frame BibTeX citation resolution.
 *
 * Responsibilities:
 *   - Extract unique cite keys from a single LaTeX fragment (one frame body)
 *   - Format a citation-label string for any bibStyle
 *   - Build one <div class="ref-entry"> row of HTML
 *   - Build the complete <div class="slide-ref-bar"> HTML block for a slide
 *
 * These functions have no side effects and no knowledge of the Beamer DOM.
 * They can be reused by any parser that handles BibTeX citations
 * (Beamer, Org-mode, Markdown, etc.).
 *
 * CSS contract expected by the calling renderer:
 *   .slide-ref-bar   — wrapper strip at the bottom of a slide
 *   .ref-entry       — grid row: label | full citation text
 *   .ref-key         — the bold label cell ([1], [Gon18], "Author, year")
 *   .ref-entry--missing — modifier applied when the .bib key is not found
 *
 * CONTRATO DE ESCAPE: o HTML daqui carrega o TEXTO CRU (sem entidades). O
 * compilador de markdown que recebe este bloco é quem escapa os nós de texto
 * uma única vez. Escapar aqui também produziria escape duplo — foi o que
 * mostrou `&amp;amp;` no rótulo `[Silva & Souza, 2024]`. O `sanitize-html`
 * do fim do compilador continua sendo a rede de segurança contra markup
 * vindo do `.bib`.
 */

import { formatInlineAuthors, formatFullAuthors } from "./bibliography.js";
import { emit as emitDiagnostic } from "../../shared/diagnostics.js";

// ─── Regex recognising all cite-like commands ──────────────────────────────
// Matches: \cite, \citep, \citet, \citeauthor, \citeyear, \parencite, \nocite, etc.
// Captures group 1 = the brace-delimited key list (may be comma-separated).
// Note: \citeauthor, \citeyear, \citeyearpar are subsumed by [a-zA-Z]*cite[a-zA-Z*]* —
// the simplified form below is equivalent and avoids dead alternation branches.
const CITE_KEYS_RE = /\\[a-zA-Z]*cite[a-zA-Z*]*(?:\[[^\]]*\]){0,2}\{([^}]+)\}/g;

// ─── Public API ────────────────────────────────────────────────────────────

/**
 * Extract all unique cite keys referenced in a block of LaTeX source.
 * Preserves first-appearance order; deduplicates; normalises to lowercase.
 *
 * @param {string} latexSource - raw LaTeX fragment (e.g. a single frame body)
 * @returns {string[]} ordered, deduplicated citation keys
 */
function extractFrameCiteKeys(latexSource) {
  const src = String(latexSource || "");
  const seen = new Set();
  const keys = [];
  // Create a fresh regex instance so this function is stateless
  const re = new RegExp(CITE_KEYS_RE.source, "g");
  let match;
  while ((match = re.exec(src)) !== null) {
    for (const raw of String(match[1] || "").split(",")) {
      const key = raw.trim().toLowerCase();
      // Skip \nocite{*} wildcard — not a real cite key and would produce a
      // spurious "missing" entry in the ref bar.
      if (key && key !== "*" && !seen.has(key)) {
        seen.add(key);
        keys.push(key);
      }
    }
  }
  return keys;
}

/**
 * Build the short inline label for a reference-bar entry.
 * Mirrors the style of inline citations already placed in the slide body.
 *
 * @param {string}      key        - cite key (lowercase)
 * @param {Object|null} ref        - bibtex entry tags; null if not found in .bib
 * @param {string}      bibStyle   - 'numeric' | 'authoryear' | 'alphabetic' | 'super'
 * @param {number}      num        - numeric citation number (used for numeric/super)
 * @param {string}      alphaLabel - alphabetic label e.g. "Gon18" (used for alphabetic)
 * @returns {string}
 */
function buildRefLabel(key, ref, bibStyle, num, alphaLabel) {
  if (bibStyle === "authoryear") {
    const author = formatInlineAuthors(
      (ref || {}).author || (ref || {}).editor || key,
    );
    const year = (ref || {}).year || "s.d.";
    return `${author}, ${year}`;
  }
  if (bibStyle === "alphabetic") return String(alphaLabel || key);
  // numeric and super both use the number
  return String(num || "?");
}

/**
 * Build the HTML for a single reference-entry row inside .slide-ref-bar.
 *
 * @param {string}      key      - cite key (lowercase)
 * @param {Object|null} ref      - bibtex entry tags; null if not found in .bib
 * @param {string}      label    - pre-formatted label produced by buildRefLabel
 * @returns {string} HTML string (texto cru — ver CONTRATO DE ESCAPE no topo)
 */
function buildRefEntryHtml(key, ref, label, ctx) {
  if (!ref) {
    if (ctx) {
      emitDiagnostic(ctx, {
        code: "E_CITE_UNRESOLVED",
        severity: "info",
        message: `Cite '${key}' has no bibliography entry`,
        hint: `Cite '${key}' has no bibliography entry`,
      });
    }
    return (
      `<div class="ref-entry ref-entry--missing">` +
      `<span class="ref-key">[${label}]</span>` +
      `<span>${key} <em>(referência não encontrada no .bib)</em></span>` +
      `</div>`
    );
  }

  const author = formatFullAuthors(ref.author || ref.editor || "");
  const title = stripLatexText(String(ref.title || "Sem título"));
  const year = ref.year || "s.d.";
  const venue = stripLatexText(
    String(ref.journal || ref.booktitle || ref.publisher || ""),
  );

  let body = `${author}. <em>${title}</em>. ${year}.`;
  if (venue) body += ` ${venue}.`;

  return (
    `<div class="ref-entry">` +
    `<span class="ref-key">[${label}]</span>` +
    `<span>${body}</span>` +
    `</div>`
  );
}

/**
 * Build the complete `.slide-ref-bar` HTML block for a slide.
 * Returns an empty string when no cite keys are provided so that slides
 * without citations do not get any extra markup.
 *
 * @param {string[]} keys           - ordered, deduped cite keys for this frame
 * @param {Object}  bibMap          - key (lowercase) → bibtex entry tags
 * @param {string}  bibStyle        - 'numeric' | 'authoryear' | 'alphabetic' | 'super'
 * @param {Object}  citationNumbers - key → number
 * @param {Object}  alphaLabels     - key → alphabetic label string
 * @param {Object}  [ctx]           - optional diagnostics context
 * @returns {string} HTML string (empty if keys array is empty)
 */
function buildSlideRefBarHtml(
  keys,
  bibMap,
  bibStyle,
  citationNumbers,
  alphaLabels,
  ctx,
) {
  if (!Array.isArray(keys) || keys.length === 0) return "";

  const map = bibMap || {};
  const nums = citationNumbers || {};
  const alphas = alphaLabels || {};

  const rows = keys.map((key) => {
    const ref = map[key] || null;
    const label = buildRefLabel(key, ref, bibStyle, nums[key], alphas[key]);
    return buildRefEntryHtml(key, ref, label, ctx);
  });

  return `\n<div class="slide-ref-bar">\n${rows.join("\n")}\n</div>`;
}

// ─── Internal helpers ──────────────────────────────────────────────────────

/**
 * Strip common LaTeX markup from a plain-text field value.
 * Handles \cmd{content} → content, $math$ → math, and stray braces.
 * Does NOT attempt full LaTeX parsing — sufficient for .bib title/venue fields.
 */
function stripLatexText(str) {
  return String(str || "")
    .replace(/\\[a-zA-Z]+\{([^}]*)\}/g, "$1") // \emph{X} → X
    .replace(/\$([^$]*)\$/g, "$1") // $math$ → math
    .replace(/\\[a-zA-Z]+\s*/g, "") // stray \cmd → ''
    .replace(/[{}]/g, "") // stray braces
    .trim();
}

/** Minimal HTML escaping for plain text values injected into HTML attributes / text nodes. */
import { escapeHtml } from "../shared/util.js";

// ─── Exports ───────────────────────────────────────────────────────────────

export {
  extractFrameCiteKeys,
  buildRefLabel,
  buildRefEntryHtml,
  buildSlideRefBarHtml,
  // escapeHtml saiu dos call-sites (o compilador de markdown escapa o texto
  // uma única vez — ver CONTRATO DE ESCAPE), mas segue exportado para testes.
  escapeHtml as _escapeHtml,
};
