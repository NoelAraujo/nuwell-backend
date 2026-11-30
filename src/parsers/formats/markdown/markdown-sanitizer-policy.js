/**
 * Política de sanitização para o HTML compilado pelo `markdown-compiler`.
 *
 * Extraída de `markdown-compiler.js` (PR #1 do plano de redução de LOC) sem
 * mudança de comportamento: cada tag/atributo/esquema/transform é idêntico ao
 * que estava inline. As funções de sanitização de URL (`sanitizeInlineUrl`,
 * `sanitizeInlineImageUrl`, `sanitizeInlineMediaUrl`, `isLocalAssetUrl`)
 * continuam vivendo em `markdown-compiler.js` — este módulo apenas as importa
 * para dentro dos `transformTags`. Os closures são avaliados por `sanitize-html`
 * apenas no momento da sanitização (não na carga do módulo), por isso a
 * importação circular abaixo resolve via live-bindings de ESM.
 */

import {
  sanitizeInlineUrl,
  sanitizeInlineImageUrl,
  sanitizeInlineMediaUrl,
  isLocalAssetUrl,
} from "./markdown-compiler.js";

export const SANITIZER_OPTIONS = {
  allowedTags: [
    "a",
    "p",
    "br",
    "hr",
    "blockquote",
    "ul",
    "ol",
    "li",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "strong",
    "em",
    "code",
    "pre",
    "span",
    "div",
    "table",
    "thead",
    "tbody",
    "tr",
    "th",
    "td",
    "caption",
    "img",
    "video",
    "source",
    "figure",
    "figcaption",
    "svg",
    "g",
    "path",
    "rect",
    "circle",
    "ellipse",
    "line",
    "polyline",
    "polygon",
    "text",
    "tspan",
    "defs",
    "use",
    "title",
    "desc",
  ],
  allowedAttributes: {
    "*": ["class", "id", "style"],
    span: ["class", "id", "style", "data-figure-number"],
    div: [
      "class",
      "id",
      "style",
      "data-trim-left",
      "data-trim-bottom",
      "data-trim-right",
      "data-trim-top",
      "data-trim-clip",
      "data-trim-zoom",
      "data-csv-table-root",
      "data-csv-table-title",
      "data-csv-table-content-b64",
      "data-csv-table-separator",
      "data-csv-table-hide-title",
      "data-csv-table-discreet",
      "data-inline-activity-key",
      "data-inline-activity-type",
      // Cartao-poster de video incorporavel (URL isolada de YouTube/Vimeo/
      // Dailymotion). O `<iframe>` NAO entra aqui de proposito: quem carrega o
      // player e' o viewer no clique (SlideVideoEmbed), entao o HTML salvo so'
      // precisa transportar src/thumbnail/link original.
      "data-embed-provider",
      "data-embed-label",
      "data-embed-id",
      "data-embed-src",
      "data-embed-thumbnail",
      "data-embed-url",
    ],
    a: ["href", "target", "rel", "name", "data-figure-number"],
    img: [
      "src",
      "alt",
      "class",
      "loading",
      "width",
      "height",
      "data-reveal-step",
    ],
    figure: ["class", "id", "style", "data-md-tikz", "data-md-mermaid"],
    video: [
      "src",
      "class",
      "controls",
      "preload",
      "playsinline",
      "muted",
      "loop",
      "poster",
    ],
    source: ["src", "type"],
    th: ["colspan", "rowspan", "align", "valign"],
    td: ["colspan", "rowspan", "align", "valign"],
    svg: [
      "width",
      "height",
      "viewBox",
      "viewbox",
      "xmlns",
      "xmlns:xlink",
      "fill",
      "stroke",
      "stroke-width",
    ],
    g: ["fill", "stroke", "stroke-width", "transform"],
    path: ["d", "fill", "stroke", "stroke-width", "transform"],
    rect: [
      "x",
      "y",
      "width",
      "height",
      "fill",
      "stroke",
      "stroke-width",
      "rx",
      "ry",
      "transform",
    ],
    circle: ["cx", "cy", "r", "fill", "stroke", "stroke-width", "transform"],
    ellipse: [
      "cx",
      "cy",
      "rx",
      "ry",
      "fill",
      "stroke",
      "stroke-width",
      "transform",
    ],
    line: ["x1", "y1", "x2", "y2", "stroke", "stroke-width", "transform"],
    polyline: ["points", "fill", "stroke", "stroke-width", "transform"],
    polygon: ["points", "fill", "stroke", "stroke-width", "transform"],
    text: [
      "x",
      "y",
      "dx",
      "dy",
      "fill",
      "font-size",
      "font-family",
      "text-anchor",
      "transform",
    ],
    tspan: [
      "x",
      "y",
      "dx",
      "dy",
      "fill",
      "font-size",
      "font-family",
      "text-anchor",
      "transform",
    ],
    use: ["href", "xlink:href", "x", "y", "width", "height", "transform"],
  },
  allowedSchemes: ["http", "https", "mailto", "data", "localasset"],
  allowedSchemesByTag: {
    a: ["http", "https", "mailto"],
    img: ["http", "https", "data", "localasset"],
    video: ["http", "https", "data", "localasset"],
    source: ["http", "https", "data", "localasset"],
  },
  allowProtocolRelative: false,
  transformTags: {
    svg: (tagName, attribs) => {
      const nextAttribs = { ...attribs };
      if (!nextAttribs.xmlns) {
        nextAttribs.xmlns = "http://www.w3.org/2000/svg";
      }
      if (!nextAttribs["xmlns:xlink"]) {
        nextAttribs["xmlns:xlink"] = "http://www.w3.org/1999/xlink";
      }
      if (nextAttribs.viewbox && !nextAttribs.viewBox) {
        nextAttribs.viewBox = nextAttribs.viewbox;
        delete nextAttribs.viewbox;
      }
      return { tagName, attribs: nextAttribs };
    },
    a: (tagName, attribs) => {
      const nextAttribs = { ...attribs };
      if (Object.prototype.hasOwnProperty.call(nextAttribs, "href")) {
        nextAttribs.href = sanitizeInlineUrl(nextAttribs.href);
      }
      const isExternalLink =
        nextAttribs.href && !nextAttribs.href.startsWith("#");
      if (isExternalLink) {
        nextAttribs.target = "_blank";
        nextAttribs.rel = "noopener noreferrer";
      } else {
        delete nextAttribs.target;
        delete nextAttribs.rel;
      }
      return { tagName, attribs: nextAttribs };
    },
    img: (tagName, attribs) => {
      const nextAttribs = { ...attribs };
      nextAttribs.src = sanitizeInlineImageUrl(nextAttribs.src);
      if (!nextAttribs.alt) nextAttribs.alt = "imagem";
      return { tagName, attribs: nextAttribs };
    },
    video: (tagName, attribs) => {
      const nextAttribs = { ...attribs };
      nextAttribs.src = sanitizeInlineMediaUrl(nextAttribs.src);
      if (nextAttribs.poster) {
        nextAttribs.poster = sanitizeInlineImageUrl(nextAttribs.poster);
      }
      return { tagName, attribs: nextAttribs };
    },
    source: (tagName, attribs) => {
      const nextAttribs = { ...attribs };
      nextAttribs.src = sanitizeInlineMediaUrl(nextAttribs.src);
      return { tagName, attribs: nextAttribs };
    },
    use: (tagName, attribs) => {
      const nextAttribs = { ...attribs };
      const glyphRef = nextAttribs.href || nextAttribs["xlink:href"];
      if (glyphRef) {
        nextAttribs.href = glyphRef;
        nextAttribs["xlink:href"] = glyphRef;
      }
      return { tagName, attribs: nextAttribs };
    },
  },
};

// Mantido como named export para que os testes possam provar a forma do objeto
// sem precisar reimportar tudo via `compileMarkdownToHtml`.
export { isLocalAssetUrl };
