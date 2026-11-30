import { protectLatexMath, restoreLatexMath } from "./latex-math.js";
import { Stash } from "../../shared/stash.js";

/**
 * Protects LaTeX math blocks and initializes the HTML tag stash before text cleanup rules run.
 *
 * @param {string} text Source text
 * @param {Object} [options={}] Options including optional diagnostics context
 * @returns {{ protectedText: string, tokens: Array, htmlStash: Stash, stashHtml: (tag: string) => string }}
 */
export function protectBeamerRuns(text, options = {}) {
  const diagnosticsCtx =
    options && options.diagnostics && typeof options.diagnostics === "object"
      ? options.diagnostics
      : null;

  const { text: mathProtected, tokens } = protectLatexMath(
    text,
    diagnosticsCtx,
  );

  // Protect markdown code spans (`...`) from the LaTeX cleanup rules.
  //
  // A code span is literal text: its content must reach the renderer verbatim.
  // Without this, the `\command` and `{`/`}` strippers inside
  // applyBeamerCleanupRules chewed through it — `` `\alpha + \beta` `` became
  // `` ` + ` `` and `` `\input` `` became `` `` `` (empty). That was reachable
  // twice over: \texttt{\textbackslash input} emits a code span, and
  // convertBeamerBodyToMarkdown runs cleanupBeamerText a second time over the
  // already-converted body.
  const codeStash = new Stash("MDCODE");
  const protectedText = mathProtected.replace(
    // Inline code span: 1..n backticks, no backtick inside, same delimiter to close.
    /(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/g,
    (match) => codeStash.put(match),
  );

  const htmlStash = new Stash("HTMLTAG");
  const stashHtml = (tag) => htmlStash.put(tag);

  return {
    protectedText,
    tokens,
    codeStash,
    htmlStash,
    stashHtml,
  };
}

/**
 * Restores code spans, math blocks and stashed HTML tags back into the cleaned text.
 *
 * @param {string} text Cleaned text with @@MDCODE_n@@, @@MATH_n@@ and @@HTMLTAG_n@@ tokens
 * @param {{ tokens: Array, codeStash: Stash, htmlStash: Stash }} protectionHandles Handles returned by protectBeamerRuns
 * @returns {string} Final restored text
 */
export function restoreBeamerRuns(
  text,
  { tokens, codeStash, htmlStash, diagnosticsCtx },
) {
  let restored = restoreLatexMath(text, tokens, diagnosticsCtx);

  if (codeStash) {
    restored = codeStash.restore(restored);
  }

  if (htmlStash) {
    restored = htmlStash.restore(restored);
  }

  // Collapse doubled display-math delimiters that can appear when \[...\] wraps
  // an already-stashed equation environment ($$\n$$...$$\n$$ → $$...$$).
  return restored.replace(/\n{3,}/g, "\n\n").trim();
}
