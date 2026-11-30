// Shared utilities for all parsers
// DONO ÚNICO do escape/sanitize de HTML e URL dos parsers (e dos serviços de
// render TikZ/Mermaid). Cópias locais que sobreviveram por aquí (tabela/video/
// tikz/mermaid/source-code) foram unificadas AQUI; os módulos importam desta
// função em vez de repetir a cadeia de `.replace`.

import { LOCAL_ASSET_REF } from "../../../contracts/localasset-ref.js";

/**
 * Escape HTML special characters to prevent XSS and rendering issues.
 * Converts &, <, >, ", ' to their HTML entity equivalents.
 * Tolerante a não-string: `String(text || "")` — produz "" para undefined/null.
 * @param {string} text - Text to escape
 * @returns {string} HTML-escaped text (empty string if input not string)
 * @example
 * escapeHtml('<script>alert("xss")</script>')
 * // => '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'
 */
export function escapeHtml(text) {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Sanitize URL for links: allow http/https/mailto/tel, relative paths, and anchor links.
 * Blocks javascript:, data:, and other dangerous protocols.
 * @param {string} url - URL to sanitize
 * @returns {string} Safe URL or empty string if unsafe
 * @example
 * sanitizeInlineUrl('https://example.com')  // => 'https://example.com'
 * sanitizeInlineUrl('#section')              // => '#section'
 * sanitizeInlineUrl('javascript:alert(1)')  // => ''
 * sanitizeInlineUrl('mailto:user@ex.com')   // => 'mailto:user@ex.com'
 */
function sanitizeInlineUrl(url) {
  if (typeof url !== "string") return "";
  if (isLocalAssetUrl(url)) return url;
  // Only allow http, https, mailto, tel, data:image, relative URLs, and anchor links
  if (/^(https?:|mailto:|tel:|data:image\/)/i.test(url)) return url;
  if (/^[/#.]/.test(url)) return url;
  return "";
}

/**
 * Referência de mídia que mora no registro local do navegador.
 *
 * Aceita `localasset://<uuid>`, a forma com recorte
 * `localasset://<uuid>/crop/<l>_<t>_<r>_<b>` (o backend calcula, o navegador
 * corta) e o antigo `localasset://<pasta>/<arquivo>`. Sem o uuid a referência
 * caía no fallback `#` e o slide mostrava "Imagem não encontrada".
 */
function isLocalAssetUrl(url) {
  return LOCAL_ASSET_REF.test(String(url || "").trim());
}

/**
 * Sanitize image URLs: allow https, localasset://, relative paths, data:image base64.
 * Falls back to '#' (safe no-op anchor) for unsafe URLs.
 * @param {string} url - Image URL to sanitize
 * @returns {string} Safe image URL or '#' fallback
 * @example
 * sanitizeInlineImageUrl('https://cdn.ex.com/pic.jpg')    // => 'https://cdn.ex.com/pic.jpg'
 * sanitizeInlineImageUrl('localasset://images/logo.png')  // => 'localasset://images/logo.png'
 * sanitizeInlineImageUrl('../assets/pic.jpg')             // => '../assets/pic.jpg'
 * sanitizeInlineImageUrl('data:image/png;base64,iVBOR...') // => 'data:image/png;base64,iVBOR...'
 * sanitizeInlineImageUrl('javascript:alert(1)')           // => '#'
 */
function sanitizeInlineImageUrl(url) {
  const trimmed = String(url || "").trim();
  if (isLocalAssetUrl(trimmed)) {
    return trimmed;
  }
  if (/^(https?:\/\/|\/)/i.test(trimmed)) {
    return trimmed;
  }
  // Allow relative paths including ../ and ./
  if (
    /^(?![a-z]+:)(?!\/\/)(\.\.\/)*(\.\/)?(?:[a-z0-9._-]+\/)*[a-z0-9._-]+$/i.test(
      trimmed,
    )
  ) {
    return trimmed;
  }
  if (
    /^data:image\/(png|jpe?g|gif|webp|svg\+xml);base64,[a-z0-9+/=\s]+$/i.test(
      trimmed,
    )
  ) {
    return trimmed.replace(/\s+/g, "");
  }
  return "#";
}

/**
 * Sanitize media URLs (video/audio): allow https, localasset://, relative paths, data:video base64.
 * Falls back to '#' (safe no-op anchor) for unsafe URLs.
 * @param {string} url - Media URL to sanitize
 * @returns {string} Safe media URL or '#' fallback
 * @example
 * sanitizeInlineMediaUrl('https://cdn.ex.com/video.mp4')    // => 'https://cdn.ex.com/video.mp4'
 * sanitizeInlineMediaUrl('localasset://videos/movie.webm')  // => 'localasset://videos/movie.webm'
 * sanitizeInlineMediaUrl('./videos/clip.mp4')               // => './videos/clip.mp4'
 * sanitizeInlineMediaUrl('data:video/mp4;base64,AAAA...')   // => 'data:video/mp4;base64,AAAA...'
 * sanitizeInlineMediaUrl('javascript:alert(1)')             // => '#'
 */
function sanitizeInlineMediaUrl(url) {
  const trimmed = String(url || "").trim();
  if (isLocalAssetUrl(trimmed)) {
    return trimmed;
  }
  if (/^(https?:\/\/|\/)/i.test(trimmed)) {
    return trimmed;
  }
  if (
    /^(?![a-z]+:)(?!\/\/)(?!.*\.\.)?(?:[a-z0-9._-]+\/)*[a-z0-9._-]+$/i.test(
      trimmed,
    )
  ) {
    return trimmed;
  }
  if (/^data:video\/[a-z0-9.+-]+;base64,[a-z0-9+/=\s]+$/i.test(trimmed)) {
    return trimmed.replace(/\s+/g, "");
  }
  return "#";
}

/**
 * Convert array of rows to delimited text (CSV/TSV).
 * Properly quotes cells containing quotes, newlines, or separator characters.
 * @param {Array<Array<string|number|null>>} rows - 2D array of cells
 * @param {string} separator - Delimiter: ',' for CSV, '\t' for TSV. Default: ','
 * @returns {string} Delimited text with proper escaping
 * @example
 * rowsToDelimitedText([
 *   ['Name', 'Age'],
 *   ['Alice', 30],
 *   ['Bob "Bobby" Smith', 25]
 * ], ',')
 * // => 'Name,Age\nAlice,30\n"Bob ""Bobby"" Smith",25'
 */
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

/**
 * Normalize slides to consistent structure with metadata.
 * Ensures all slides have required fields and default metadata.
 * @param {Array<Object>} rawSlides - Array of slide objects with title, content, structuredBlocks
 * @param {string} sourceFormat - Format source (e.g., 'markdown', 'pptx', 'beamer'). Lowercase + trimmed
 * @param {Object} customSemanticStructure - Optional custom semantic structure metadata
 * @returns {Array<Object>} Normalized slides with consistent structure and metadata
 * @example
 * normalizeSlides(
 *   [{ title: 'Intro', content: 'Hello' }],
 *   'markdown',
 *   { type: 'educational' }
 * )
 * // => [{
 * //   title: 'Intro',
 * //   content: 'Hello',
 * //   sourceFormat: 'markdown',
 * //   metadata: {
 * //     slideIndex: 0,
 * //     parserVersion: '1.0.0',
 * //     assetIds: [],
 * //     semanticStructure: { type: 'educational' }
 * //   },
 * //   structuredBlocks: []
 * // }]
 */
function normalizeSlides(
  rawSlides,
  sourceFormat,
  customSemanticStructure = {},
) {
  const fmt = String(sourceFormat || "unknown")
    .toLowerCase()
    .trim();
  return rawSlides.map((slide, index) => ({
    title: slide.title || "",
    content: slide.content || "",
    sourceFormat: fmt,
    metadata: {
      slideIndex: index,
      parserVersion: "1.0.0",
      assetIds: [],
      semanticStructure: customSemanticStructure || {},
    },
    structuredBlocks: slide.structuredBlocks || [],
  }));
}

export {
  sanitizeInlineUrl,
  sanitizeInlineImageUrl,
  sanitizeInlineMediaUrl,
  rowsToDelimitedText,
  normalizeSlides,
};
