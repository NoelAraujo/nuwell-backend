import sanitizeHtml from "sanitize-html";
import { LOCAL_ASSET_REF } from "../../../contracts/localasset-ref.js";
// Dono único do escape: shared/util.js (as cópias locais foram unificadas lá).
export { escapeHtml } from "../shared/util.js";
import { escapeHtml } from "../shared/util.js";
import { Stash } from "../../shared/stash.js";
import { SANITIZER_OPTIONS } from "./markdown-sanitizer-policy.js";

// NOTA: o frontend `HtmlImageWithFallback` ja tem fallback nativo (state
// React + onError event) que renderiza placeholder quando a imagem falha.
// Atributo `onerror` inline nao e' necessario e quebra o React19 que
// rejeita event handlers em lowercase (warning "Invalid event handler
// property `onerror`. Did you mean `onError`?"). Removido.

/**
 * Sanitizes compiled markdown HTML while preserving math placeholders and safe media tags.
 * @param {string} html
 * @returns {string}
 */
export function sanitizeCompiledHtml(html) {
  // Stash de display math: o conteúdo `<div class="md-math-display">…</div>`
  // vai inteiro para o slot, e a posição no HTML recebe um marcador textual
  // `@@MDMATH_n@@`. `sanitize-html` ignora texto cru (não está em tag
  // proibida nem em `href`/`src`), portanto o marcador sobrevive à sanitização
  // e o `restore()` coloca o `<div>` original de volta, byte a byte.
  const mathStash = new Stash("MDMATH");
  const stashed = String(html || "").replace(
    /<div class="md-math-display">([\s\S]*?)<\/div>/g,
    (match) => mathStash.put(match),
  );

  const sanitized = sanitizeHtml(stashed, SANITIZER_OPTIONS);

  return mathStash.restore(sanitized);
}

/**
 * Sanitizes inline links emitted by markdown compilation.
 * @param {string} url
 * @returns {string}
 */
export function sanitizeInlineUrl(url) {
  const trimmed = String(url || "").trim();
  if (isLocalAssetUrl(trimmed)) return trimmed;
  if (/^(https?:\/\/|mailto:|\/|#)/i.test(trimmed)) return trimmed;
  return "#";
}

/**
 * Referência de mídia que mora no registro local do navegador.
 *
 * Aceita as formas em uso:
 *   - `localasset://<uuid>` (mídia grande retirada do upload);
 *   - `localasset://<uuid>/crop/<l>_<t>_<r>_<b>` (recorte calculado pelo backend
 *     e executado no navegador);
 *   - `localasset://<pasta>/<arquivo>` (formato antigo).
 * Sem isto o compilador tratava a referência como URL insegura e trocava o
 * `src` por `#`, que é exatamente o "Imagem não encontrada" na tela.
 */
/**
 * Predicate do `localasset://…`. Exportado para que `markdown-sanitizer-policy`
 * possa reimportá-lo e manter a fronteira dos helpers de URL em
 * `markdown-compiler.js` (sem duplicar a regex `LOCAL_ASSET_REF`).
 * @param {string} url
 * @returns {boolean}
 */
export function isLocalAssetUrl(url) {
  return LOCAL_ASSET_REF.test(String(url || "").trim());
}

/**
 * Sanitizes inline image source URLs while preserving safe forms (http(s),
 * local paths, data URIs and `localasset://…`). Exportada porque o objeto
 * `SANITIZER_OPTIONS` em `markdown-sanitizer-policy.js` referencia esta função
 * nos `transformTags` de `img`/`video[poster]`.
 * @param {string} url
 * @returns {string}
 */
export function sanitizeInlineImageUrl(url) {
  const trimmed = String(url || "").trim();
  if (isLocalAssetUrl(trimmed)) return trimmed;
  if (/^(https?:\/\/|\/)/i.test(trimmed)) return trimmed;
  if (
    /^(?![a-z]+:)(?!\/\/)(?!.*\.\.)(?:[a-z0-9._-]+\/)*[a-z0-9._-]+$/i.test(
      trimmed,
    )
  )
    return trimmed;
  if (
    /^data:image\/(png|jpe?g|gif|webp|svg\+xml);base64,[a-z0-9+/=\s]+$/i.test(
      trimmed,
    )
  )
    return trimmed.replace(/\s+/g, "");
  return "#";
}

/**
 * Sanitizes inline media URLs so compiled markdown can safely embed videos.
 * @param {string} url
 * @returns {string}
 */
export function sanitizeInlineMediaUrl(url) {
  const trimmed = String(url || "").trim();
  if (isLocalAssetUrl(trimmed)) return trimmed;
  if (/^(https?:\/\/|\/)/i.test(trimmed)) return trimmed;
  if (
    /^(?![a-z]+:)(?!\/\/)(?!.*\.\.)(?:[a-z0-9._-]+\/)*[a-z0-9._-]+$/i.test(
      trimmed,
    )
  )
    return trimmed;
  if (/^data:video\/[a-z0-9.+-]+;base64,[a-z0-9+/=\s]+$/i.test(trimmed))
    return trimmed.replace(/\s+/g, "");
  return "#";
}

/**
 * Renders inline markdown emphasis, links, media, and math placeholders inside one text fragment.
 * @param {string} text
 * @returns {string}
 */
export function parseInlineMarkdown(text) {
  const tokens = [];
  let raw = String(text || "");

  function pushToken(html) {
    const token = `@@MDTOKEN${tokens.length}@@`;
    tokens.push(html);
    return token;
  }

  raw = raw.replace(/\$\$([^$\n]+)\$\$/g, (_, expr) =>
    pushToken(`$$${String(expr || "").trim()}$$`),
  );
  raw = raw.replace(/\$([^$\n]+)\$/g, (_, expr) =>
    pushToken(`$${String(expr || "").trim()}$`),
  );
  raw = raw.replace(/`([^`]+)`/g, (_, code) =>
    pushToken(`<code>${escapeHtml(code)}</code>`),
  );
  raw = raw.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, altText, url) => {
    const safeSrc = escapeHtml(sanitizeInlineImageUrl(url));
    const safeAlt = escapeHtml(String(altText || "imagem"));
    return pushToken(
      `<img src="${safeSrc}" alt="${safeAlt}" class="md-inline-image" loading="eager" decoding="async">`,
    );
  });
  raw = raw.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, url) => {
    const safeHref = escapeHtml(sanitizeInlineUrl(url));
    const safeLabel = escapeHtml(label);
    return pushToken(
      `<a href="${safeHref}" target="_blank" rel="noopener noreferrer">${safeLabel}</a>`,
    );
  });
  raw = raw.replace(
    /<\/?(?:a|table|thead|tbody|tr|td|th|caption|div|ul|ol|li|p|h[1-6]|span|strong|em|code|pre|blockquote|hr|br|img|video|source)(?:\s+[^>]+)?>/gi,
    (match) => pushToken(match),
  );

  let parsed = escapeHtml(raw);
  parsed = parsed
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/__([^_]+)__/g, "<strong>$1</strong>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>")
    .replace(/_([^_]+)_/g, "<em>$1</em>");

  parsed = parsed.replace(
    /@@MDTOKEN(\d+)@@/g,
    (_, index) => tokens[Number(index)] || "",
  );
  return parsed;
}
