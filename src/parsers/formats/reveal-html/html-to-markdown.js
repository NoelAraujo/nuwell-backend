import { decodeHtmlEntities } from "./entities.js";
import {
  COLUMN_BREAK_TOKEN,
  convertHtmlTableToMarkdown,
} from "./table-emit.js";
import {
  extensionFromLanguage,
  extractCodeBlocksFromHtml,
} from "./code-blocks.js";
import {
  extractAndTokenizeSvg,
  restoreSvgTokens,
  replaceCanvasWithPlaceholder,
  convertRevealMathToMarkdown,
} from "./media-math.js";
import {
  stripTagsKeepingText,
  normalizeMarkdownSpacing,
} from "./tag-stripper.js";

/**
 * Converts a Reveal.js HTML slide fragment into canonical Markdown.
 *
 * @param {string} html Raw Reveal HTML
 * @returns {string} Converted Markdown
 */
function htmlToMarkdown(html) {
  // Extract SVG blocks before processing (protect from tag stripping)
  const { tokenized, svgBlocks } = extractAndTokenizeSvg(html);

  // Replace <canvas> with placeholder
  const withCanvasPlaceholder = replaceCanvasWithPlaceholder(tokenized);

  // Main tag → markdown pipeline
  const plain = stripTagsKeepingText(withCanvasPlaceholder, svgBlocks);

  // Decode entities and restore special tokens
  let decoded = decodeHtmlEntities(plain);
  decoded = decoded.replace(new RegExp(COLUMN_BREAK_TOKEN, "g"), "<br>");
  decoded = restoreSvgTokens(decoded, svgBlocks);

  // Convert Reveal math notation to markdown math
  decoded = convertRevealMathToMarkdown(decoded);

  return normalizeMarkdownSpacing(decoded);
}

export {
  htmlToMarkdown,
  convertHtmlTableToMarkdown,
  convertRevealMathToMarkdown,
  extractAndTokenizeSvg,
  restoreSvgTokens,
  extractCodeBlocksFromHtml,
  extensionFromLanguage,
};
