// filepath: src/parsers/formats/beamer/itemize-enumerate.js
/**
 * Converters for LaTeX list environments: `itemize` and `enumerate`.
 * Supports Beamer overlay specifications like `\item<1->`, `\item<2>`.
 *
 * Extracted from `block-converters.js` as part of `parser-v2/Etapa 2`.
 */
import { cleanupBeamerText } from "./text-cleanup.js";

/**
 * Converts a Beamer `\begin{itemize}...\end{itemize}` block into markdown bullet items.
 *
 * @param {string} block
 * @param {object} [options]
 * @returns {string}
 */
export function convertItemizeBlock(block, options = {}) {
  const items = [];
  const regex =
    /\\item(?:<([^>]*)>)?\s*([\s\S]*?)(?=(\\item(?:<[^>]*>)?\s*|$))/g;
  let match;
  while ((match = regex.exec(block)) !== null) {
    const overlaySpec = String(match[1] || "").trim();
    const content = cleanupBeamerText(match[2], options);
    if (!content) continue;

    const overlayStepMatch = overlaySpec.match(/^(\d+)/);
    const overlayStep = overlayStepMatch
      ? Math.max(1, parseInt(overlayStepMatch[1], 10))
      : null;
    if (overlayStep) {
      items.push(
        `- <span class="reveal-fragment" data-reveal-step="${overlayStep}">${content}</span>`,
      );
    } else {
      items.push(`- ${content}`);
    }
  }
  return items.join("\n");
}

/**
 * Converts a Beamer `\begin{enumerate}...\end{enumerate}` block into numbered markdown items.
 *
 * @param {string} block
 * @param {object} [options]
 * @returns {string}
 */
export function convertEnumerateBlock(block, options = {}) {
  const items = [];
  const regex =
    /\\item(?:<([^>]*)>)?\s*([\s\S]*?)(?=(\\item(?:<[^>]*>)?\s*|$))/g;
  let match;
  let index = 1;
  while ((match = regex.exec(block)) !== null) {
    const overlaySpec = String(match[1] || "").trim();
    const content = cleanupBeamerText(match[2], options);
    if (!content) continue;

    const overlayStepMatch = overlaySpec.match(/^(\d+)/);
    const overlayStep = overlayStepMatch
      ? Math.max(1, parseInt(overlayStepMatch[1], 10))
      : null;
    if (overlayStep) {
      items.push(
        `${index}. <span class="reveal-fragment" data-reveal-step="${overlayStep}">${content}</span>`,
      );
    } else {
      items.push(`${index}. ${content}`);
    }
    index += 1;
  }
  return items.join("\n");
}
