import { applyBeamerSizeCommands } from "./colors.js";
import { protectBeamerRuns, restoreBeamerRuns } from "./protect-runs.js";
import { applyBeamerCleanupRules } from "./apply-rules.js";

/**
 * Normalizes raw Beamer frame text into markdown-friendly content.
 *
 * Input: raw text extracted from one Beamer fragment plus optional named colors.
 * Output: cleaned text where common Beamer formatting/link commands become
 * markdown or safe inline HTML, speaker notes/layout directives are removed,
 * `\includegraphics` becomes HTML, and protected LaTeX math is restored at the end.
 *
 * @param {string} text
 * @param {{ namedColors?: Record<string, string>, diagnostics?: Object }} [options]
 * @returns {string}
 */
function cleanupBeamerText(text, options = {}) {
  const namedColors = options && options.namedColors ? options.namedColors : {};
  const { protectedText, tokens, codeStash, htmlStash, stashHtml } =
    protectBeamerRuns(text, options);
  const withSizes = applyBeamerSizeCommands(protectedText);
  const diagnosticsCtx =
    options && options.diagnostics && typeof options.diagnostics === "object"
      ? options.diagnostics
      : null;
  const cleaned = applyBeamerCleanupRules(withSizes, {
    namedColors,
    stashHtml,
    diagnostics: diagnosticsCtx,
    // Repassa o controle da remoção de comentários: o corpo do frame passa
    // por cleanupBeamerText mais de uma vez e, na segunda passada, um `%`
    // já decodificado de `\%` não é comentário.
    stripLatexComments: options.stripLatexComments,
  });

  return restoreBeamerRuns(cleaned, {
    tokens,
    codeStash,
    htmlStash,
    diagnosticsCtx,
  });
}

export {
  cleanupBeamerText,
  protectBeamerRuns,
  restoreBeamerRuns,
  applyBeamerCleanupRules,
};
