// filepath: src/parsers/formats/beamer/latex-arguments.js
/**
 * Pure helpers for extracting and removing LaTeX command arguments from
 * a source string. Used by `block-converters.js` (figure caption/source
 * extraction) and `beamer-server-parser.js` (frame title extraction).
 *
 * Extracted from `block-converters.js` as part of `parser-v2/Etapa 2`
 * (decomposition). The functions have no dependencies on the rest of
 * the parser — they only manipulate strings — so they can live in their
 * own module without circular imports.
 */

/**
 * Extracts the first argument body for a LaTeX command matched by a regex.
 *
 * Input: source text and a regex that ends at the opening `{` of the command.
 * Output: `{ value, start, end }` for the extracted argument, or `null` when
 * the command is absent or the braces are unbalanced.
 *
 * @param {string} sourceText
 * @param {RegExp} commandRegex
 * @returns {{ value: string, start: number, end: number } | null}
 */
export function extractLatexCommandArgument(sourceText, commandRegex) {
  const source = String(sourceText || "");
  const regex =
    commandRegex instanceof RegExp
      ? new RegExp(
          commandRegex.source,
          commandRegex.flags.includes("g")
            ? commandRegex.flags
            : `${commandRegex.flags}g`,
        )
      : null;
  if (!regex) return null;

  const match = regex.exec(source);
  if (!match) return null;

  const fullMatch = String(match[0] || "");
  const openBraceIndex = fullMatch.lastIndexOf("{");
  if (openBraceIndex < 0) return null;

  const absoluteOpenIndex = match.index + openBraceIndex;
  let cursor = absoluteOpenIndex + 1;
  let depth = 1;

  while (cursor < source.length && depth > 0) {
    const ch = source[cursor];
    if (ch === "{") depth += 1;
    else if (ch === "}") depth -= 1;
    cursor += 1;
  }

  if (depth !== 0) return null;

  return {
    value: source.slice(absoluteOpenIndex + 1, cursor - 1),
    start: match.index,
    end: cursor,
  };
}

/**
 * Returns `sourceText` with the slice described by `extractedArg` removed.
 * When `extractedArg` is null/undefined, returns `sourceText` unchanged.
 *
 * @param {string} sourceText
 * @param {{ start: number, end: number } | null} extractedArg
 * @returns {string}
 */
export function removeExtractedArgument(sourceText, extractedArg) {
  if (!extractedArg) return String(sourceText || "");
  return (
    String(sourceText || "").slice(0, extractedArg.start) +
    String(sourceText || "").slice(extractedArg.end)
  );
}
