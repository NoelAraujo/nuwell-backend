export const SVG_TOKEN_PREFIX = "@@REVEALSVG";

/**
 * Extracts <svg> blocks and replaces them with temporary tokens to protect them
 * from subsequent HTML stripping.
 *
 * @param {string} html Input HTML
 * @returns {{ tokenized: string, svgBlocks: string[] }}
 */
export function extractAndTokenizeSvg(html) {
  const svgBlocks = [];
  const tokenized = String(html || "").replace(
    /<svg\b[^>]*>[\s\S]*?<\/svg>/gi,
    (match) => {
      const idx = svgBlocks.length;
      svgBlocks.push(match);
      return `\n\n${SVG_TOKEN_PREFIX}${idx}@@\n\n`;
    },
  );
  return { tokenized, svgBlocks };
}

/**
 * Restores preserved SVG tokens with their original <svg> markup.
 *
 * @param {string} text Markdown or HTML with SVG tokens
 * @param {string[]} svgBlocks Array of preserved SVG snippets
 * @returns {string} Restored text
 */
export function restoreSvgTokens(text, svgBlocks) {
  if (!svgBlocks || !svgBlocks.length) return text;
  return String(text || "").replace(
    new RegExp(`${SVG_TOKEN_PREFIX}(\\d+)@@`, "g"),
    (_, idx) => svgBlocks[Number(idx)] || "",
  );
}

/**
 * Replaces <canvas> elements with a user-facing placeholder notice.
 *
 * @param {string} html Input HTML
 * @returns {string} HTML with canvas elements replaced
 */
export function replaceCanvasWithPlaceholder(html) {
  return String(html || "")
    .replace(
      /<canvas\b[^>]*>[\s\S]*?<\/canvas>/gi,
      "\n\n*[Canvas: conteúdo dinâmico — requer JavaScript]*\n\n",
    )
    .replace(
      /<canvas\b[^>]*\/>/gi,
      "\n\n*[Canvas: conteúdo dinâmico — requer JavaScript]*\n\n",
    );
}

/**
 * Converts Reveal.js / MathJax math notation (\(...\), \[...\], \begin{align*})
 * to standard markdown math ($...$, $$...$$).
 *
 * @param {string} text Text containing math notation
 * @returns {string} Converted markdown math
 */
export function convertRevealMathToMarkdown(text) {
  return (
    String(text || "")
      // Environment math: \begin{align*}...\end{align*}, equation, gather, etc.
      .replace(
        /\\begin\{(equation\*?|align\*?|alignat\*?|flalign\*?|gather\*?|multline\*?|aligned\*?|alignedat\*?)\}([\s\S]*?)\\end\{\1\}/g,
        (_, env, body) => {
          const trimmed = String(body || "").trim();
          if (!trimmed) return "";
          const envName = String(env || "").toLowerCase();

          if (
            envName.startsWith("align") ||
            envName.startsWith("flalign") ||
            envName.startsWith("aligned")
          ) {
            return `\n\n$$\n\\begin{aligned}\n${trimmed}\n\\end{aligned}\n$$\n\n`;
          }

          if (envName.startsWith("gather")) {
            return `\n\n$$\n\\begin{gathered}\n${trimmed}\n\\end{gathered}\n$$\n\n`;
          }

          if (envName.startsWith("multline")) {
            return `\n\n$$\n\\begin{aligned}\n${trimmed}\n\\end{aligned}\n$$\n\n`;
          }

          return `\n\n$$\n${trimmed}\n$$\n\n`;
        },
      )
      // Display math: \[ ... \]  (possibly multiline)
      .replace(/\\\[\s*([\s\S]*?)\s*\\\]/g, (_, expr) => {
        const trimmed = expr.trim();
        if (!trimmed) return "";
        return `\n\n$$\n${trimmed}\n$$\n\n`;
      })
      // Inline math: \( ... \)
      .replace(/\\\(\s*([\s\S]*?)\s*\\\)/g, (_, expr) => {
        const trimmed = expr.trim();
        if (!trimmed) return "";
        return `$${trimmed}$`;
      })
  );
}
