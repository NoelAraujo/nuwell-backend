const VIDEO_DIRECTIVE_REGEX =
  /^:::video(?:[ \t]+([^\r\n]*))?(?:\r?\n([\s\S]*?))?\r?\n:::(?=\r?\n|$)/gm;

import { hasLocalAssetPrefix } from "../../../contracts/localasset-ref.js";
import { escapeHtml } from "../shared/util.js";

function normalizeQuotedValue(rawValue) {
  const source = String(rawValue || "").trim();
  if (!source) return "";
  if (
    (source.startsWith('"') && source.endsWith('"')) ||
    (source.startsWith("'") && source.endsWith("'"))
  ) {
    return source.slice(1, -1).trim();
  }
  return source;
}

function looksLikeVideoReference(rawValue) {
  const value = String(rawValue || "").trim();
  if (!value) return false;
  // Mídia que mora no navegador: `localasset://<uuid>` (sem extensão — o
  // manifesto guarda o mime) ou o antigo `localasset://video/<arquivo>`. Numa
  // diretiva :::video a intenção já é vídeo, então qualquer ref local serve.
  if (hasLocalAssetPrefix(value)) return true;
  if (/^(https?:\/\/|\/)/i.test(value))
    return /\.(mp4|webm|ogg|mov|m4v)(?:[?#]|$)/i.test(value);
  return /\.(mp4|webm|ogg|mov|m4v)(?:[?#]|$)/i.test(value);
}

function buildVideoDirectiveErrorHtml(message) {
  return `<div class="md-video-wrap"><p>${escapeHtml(message || "Nao foi possivel carregar o video.")}</p></div>`;
}

function parseVideoDirective(rawHeader, rawBody) {
  const header = String(rawHeader || "").trim();
  const body = String(rawBody || "");
  let source = "";
  let poster = "";
  const captionLines = [];

  const sourceHeaderMatch = header.match(
    /(?:^|\s)(?:source|src|arquivo|file|video)\s*=\s*("[^"]*"|'[^']*'|\S+)/i,
  );
  if (sourceHeaderMatch) {
    source = normalizeQuotedValue(sourceHeaderMatch[1]);
  }

  const posterHeaderMatch = header.match(
    /(?:^|\s)(?:poster|thumb|thumbnail)\s*=\s*("[^"]*"|'[^']*'|\S+)/i,
  );
  if (posterHeaderMatch) {
    poster = normalizeQuotedValue(posterHeaderMatch[1]);
  }

  const lines = body.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = String(line || "").trim();
    if (!trimmed) continue;

    const sourceLineMatch = trimmed.match(
      /^(?:source|src|arquivo|file|video)\s*:\s*(.+)$/i,
    );
    if (sourceLineMatch) {
      if (!source) {
        source = normalizeQuotedValue(sourceLineMatch[1]);
      }
      continue;
    }

    const posterLineMatch = trimmed.match(
      /^(?:poster|thumb|thumbnail)\s*:\s*(.+)$/i,
    );
    if (posterLineMatch) {
      if (!poster) {
        poster = normalizeQuotedValue(posterLineMatch[1]);
      }
      continue;
    }

    if (!source && looksLikeVideoReference(trimmed)) {
      source = normalizeQuotedValue(trimmed);
      continue;
    }

    captionLines.push(trimmed);
  }

  if (!source) {
    return buildVideoDirectiveErrorHtml(
      "A diretiva :::video precisa de um arquivo ou URL de video.",
    );
  }

  const safeSource = escapeHtml(source);
  const safePoster = poster ? escapeHtml(poster) : "";
  const caption = captionLines.join(" ").trim();
  const safeCaption = caption ? escapeHtml(caption) : "";
  const posterAttr = safePoster ? ` poster="${safePoster}"` : "";
  const captionHtml = safeCaption
    ? `\n<p class="md-video-caption">${safeCaption}</p>`
    : "";

  return [
    '<div class="md-video">',
    `  <video class="md-inline-video" controls preload="metadata" playsinline src="${safeSource}"${posterAttr}></video>${captionHtml}`,
    "</div>",
  ].join("\n");
}

/**
 * Replaces :::video directives with safe inline HTML using synchronous resolution.
 * @param {string} markdownSource
 * @returns {string}
 */
export function replaceVideoDirectivesSync(markdownSource) {
  return String(markdownSource || "").replace(
    VIDEO_DIRECTIVE_REGEX,
    (_, rawHeader, rawBody) => {
      const html = parseVideoDirective(rawHeader, rawBody);
      return (
        html || `:::video${rawHeader ? ` ${rawHeader}` : ""}\n${rawBody}\n:::`
      );
    },
  );
}

/**
 * Async wrapper for :::video directive replacement to keep compiler API shape consistent.
 * @param {string} markdownSource
 * @returns {Promise<string>}
 */
export async function replaceVideoDirectivesAsync(markdownSource) {
  return replaceVideoDirectivesSync(markdownSource);
}
