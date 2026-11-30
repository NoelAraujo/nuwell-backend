// Normalização da fonte de frames do Beamer (\frame{...} → ambiente frame),
// corpo do documento e título entre chaves. Código movido verbatim de beamer-server-parser.js.

/**
 * Normalize Beamer \frame{...} shorthand to the canonical
 * \begin{frame}...\end{frame} syntax so the main frame regex can
 * match it. Keep this compatibility path until older decks are migrated
 * or dedicated fixtures prove the shorthand can be dropped safely.
 *
 * Input: raw Beamer source that may mix `\frame{...}` and `\begin{frame}` blocks.
 * Output: source with shorthand frames rewritten to canonical frame environments.
 *
 * @param {string} text
 * @returns {string}
 */
function normalizeOldStyleFrames(text) {
  if (!text.includes("\\frame")) return text;
  const out = [];
  let i = 0;
  // Matches \frame optionally followed by [overlay/options] then {
  while (i < text.length) {
    const m = /\\frame(\s*\[[^\]]*\])?\s*\{/.exec(text.slice(i));
    if (!m) {
      out.push(text.slice(i));
      break;
    }
    const matchStart = i + m.index;
    out.push(text.slice(i, matchStart));
    const optionsPart = m[1] ? m[1].trim() : "";
    // Find the matching closing brace via brace counting
    const openPos = matchStart + m[0].length - 1; // index of '{'
    let depth = 1;
    let j = openPos + 1;
    while (j < text.length && depth > 0) {
      if (text[j] === "{") depth++;
      else if (text[j] === "}") depth--;
      j++;
    }
    // j is now one past the closing '}'
    const body = text.slice(openPos + 1, j - 1);
    out.push(`\\begin{frame}${optionsPart}\n${body}\n\\end{frame}`);
    i = j;
  }
  return out.join("");
}

function isBibliographyPlaceholderFrame(frameSource) {
  return /\\(?:bibliography|printbibliography|bibliographystyle)\b/.test(
    String(frameSource || ""),
  );
}

/**
 * Returns the body of a LaTeX document — what sits between `\\begin{document}`
 * and `\\end{document}`.
 *
 * Input: full LaTeX source. Output: the body, or the source unchanged when
 * there is no `\\begin{document}` (fragments and snippets, which are already
 * body-only).
 *
 * @param {string} sourceTex
 * @returns {string}
 */
function extractLatexDocumentBody(sourceTex) {
  const text = String(sourceTex || "");
  const beginMatch = /\\begin\s*\{document\}/.exec(text);
  if (!beginMatch) return text;

  const bodyStart = beginMatch.index + beginMatch[0].length;
  const endMatch = /\\end\s*\{document\}/.exec(text.slice(bodyStart));
  const body = endMatch
    ? text.slice(bodyStart, bodyStart + endMatch.index)
    : text.slice(bodyStart);

  return body.trim() ? body : text;
}

/**
 * Reads a leading brace group from `text`, honouring nesting and escaped
 * `\{` / `\}` sequences.
 *
 * Used to recover the `\begin{frame}{Título}` title. Titles that document
 * LaTeX syntax embed escaped braces (e.g. `\textbackslash text\{Max \}`),
 * which a flat `[^{}]+` regex cannot handle — it stops at the first `\{`
 * and the title is lost. Escaped braces are treated as literal characters
 * and do not affect the nesting depth.
 *
 * Input: `text` possibly starting with `{`. Output: `{ value, end }` where
 * `end` is the index just past the closing brace, or `null` when `text` does
 * not start with a brace group (or the group never closes on the same line).
 *
 * @param {string} text
 * @returns {{ value: string, end: number } | null}
 */
function extractLeadingBraceGroup(text) {
  const source = String(text || "");
  const start = source.search(/\S/);
  if (start < 0 || source[start] !== "{") return null;

  let depth = 0;
  for (let i = start; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === "\\") {
      // Skip the escaped character (\{, \}, \\, ...) — never a real delimiter.
      i += 1;
      continue;
    }
    if (ch === "{") {
      depth += 1;
      continue;
    }
    if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        return { value: source.slice(start + 1, i), end: i + 1 };
      }
      continue;
    }
    // A title never spans lines; bail out instead of swallowing the body.
    if (ch === "\n") return null;
  }
  return null;
}

export {
  normalizeOldStyleFrames,
  isBibliographyPlaceholderFrame,
  extractLatexDocumentBody,
  extractLeadingBraceGroup,
};
