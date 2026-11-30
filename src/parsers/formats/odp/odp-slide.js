// Montagem de um slide ODP: coleta de shapes, notas, mapa de listas e o
// objeto intermediário (markdown + layout). Código movido verbatim.

import {
  asArray,
  localName,
  getChildren,
  getFirstChild,
  getDescendantsByLocalName,
} from "../pptx/xml-utils.js";
import { contentTypeFromExtension } from "../pptx/zip-utils.js";
import { normalizeLayoutBounds } from "../pptx/table-extractor.js";
import { isStandaloneUrlText } from "../shared/url-standalone.js";
import { PPTX_STANDALONE_URL_IMAGE_ROLE } from "../../../contracts/asset-roles.js";
import {
  getAttr,
  flattenOdfText,
  extractTextContainerLines,
} from "./odp-xml.js";
import { buildTableMarkdown } from "./odp-tables.js";
import { buildLayoutFrames } from "./odp-layout.js";
import { extractShapeBlocks } from "./odp-shape-blocks.js";
import {
  buildOdpListStyleMap,
  resolveDrawingPageBackground,
} from "./odp-styles.js";

/**
 * Coleta os shapes de um draw:page em ordem de documento, ignorando notas,
 * anotações e miniaturas. Grupos (`draw:g`) são abertos recursivamente.
 *
 * @param {object} page
 * @returns {object[]}
 */
function collectPageShapes(page) {
  const shapes = [];

  const walk = (container, depth) => {
    if (!container || typeof container !== "object" || depth > 16) return;
    for (const [key, value] of Object.entries(container)) {
      if (String(key).startsWith("@_")) continue;
      const lk = localName(key);

      if (lk === "frame" || lk === "custom-shape" || lk === "connector") {
        for (const item of asArray(value)) {
          if (item && typeof item === "object") shapes.push(item);
        }
        continue;
      }

      if (lk === "g") {
        for (const item of asArray(value)) {
          if (item && typeof item === "object") walk(item, depth + 1);
        }
      }
    }
  };

  walk(page, 0);
  return shapes;
}

/**
 * Extrai as notas do apresentador de um draw:page.
 *
 * Fonte primária: `presentation:notes > draw:frame[presentation:class=notes]
 * > draw:text-box`. Fallback: parágrafos de `office:annotation`.
 *
 * @param {object} page
 * @returns {string}
 */
function extractNotesText(page) {
  const lines = [];

  const notesNode = getFirstChild(page, "notes");
  if (notesNode) {
    const textBoxes = getDescendantsByLocalName(notesNode, "text-box");
    for (const textBox of textBoxes) {
      lines.push(...extractTextContainerLines(textBox));
    }
    return lines.join("\n").trim();
  }

  const annotations = getChildren(page, "annotation");
  for (const annotation of annotations) {
    if (!annotation || typeof annotation !== "object") continue;
    for (const key of Object.keys(annotation)) {
      if (String(key).startsWith("@_")) continue;
      if (localName(key) !== "p") continue;
      for (const para of asArray(annotation[key])) {
        const text = flattenOdfText(para).trim();
        if (text) lines.push(text);
      }
    }
  }

  return lines.join("\n").trim();
}

/**
 * Concatena os mapas de estilo de lista de content.xml e styles.xml
 * (o conteúdo tem precedência).
 *
 * @param {object} contentDoc
 * @param {object} stylesDoc
 * @returns {Map<string, string>}
 */
function buildOdpStyleMap(contentDoc, stylesDoc) {
  const map = new Map();
  if (stylesDoc) {
    for (const [name, marker] of buildOdpListStyleMap(stylesDoc)) {
      map.set(name, marker);
    }
  }
  for (const [name, marker] of buildOdpListStyleMap(contentDoc)) {
    map.set(name, marker);
  }
  return map;
}

/**
 * Extrai um slide completo a partir de um nó draw:page.
 *
 * @param {object} param0
 * @returns {Promise<object>}
 */
async function extractSlide({
  page,
  index,
  styleContext,
  listStyles,
  stylesDoc,
  zip,
  warnings,
  includeAssetData,
  assets,
  seenAssetPaths,
  resolveSize,
  mediaManifest,
}) {
  const pageName = getAttr(page, "draw", "name");
  const masterPageName = getAttr(page, "draw", "master-page-name");
  const drawStyleName = getAttr(page, "draw", "style-name");
  const slideSize = resolveSize(masterPageName);

  const backgroundColor = resolveDrawingPageBackground({
    contentStyles: styleContext.contentStyles,
    stylesStyles: styleContext.stylesStyles,
    stylesDoc,
    drawStyleName,
    masterPageName,
  });

  const ctx = {
    index,
    zip,
    warnings,
    includeAssetData,
    assets,
    seenAssetPaths,
    styleContext,
    listStyles,
    imageCounter: 0,
    mediaManifest,
  };

  const shapes = collectPageShapes(page);
  const blocks = [];
  for (const shape of shapes) {
    const shapeBlocks = await extractShapeBlocks(shape, ctx);
    blocks.push(...shapeBlocks);
  }

  // ── Título ──────────────────────────────────────────────────────────────
  const titleTexts = blocks
    .filter((block) => block.kind === "text" && block.className === "title")
    .map((block) => block.lines.join(" ").trim())
    .filter(Boolean);
  const subtitleTexts = blocks
    .filter((block) => block.kind === "text" && block.className === "subtitle")
    .map((block) => block.lines.join(" ").trim())
    .filter(Boolean);
  const title =
    [...titleTexts, ...subtitleTexts].find(Boolean) ||
    pageName ||
    `Slide ${index + 1}`;

  // ── Corpo (ordem geométrica, espelhando o parser PPTX) ──────────────────
  const bodyBlocks = [];
  for (const block of blocks) {
    if (block.kind === "math") {
      bodyBlocks.push(block);
      continue;
    }
    if (block.kind !== "text") continue;
    if (block.className === "title") continue;
    const joined = block.lines.join("\n").trim();
    if (!joined) continue;
    const isUrlShape = isStandaloneUrlText(joined);
    // Textbox que contém APENAS um URL é promovida a imagem de layout
    // (standalone-url-image). Sem bounds válidos, mantém o URL no corpo.
    if (isUrlShape && block.bounds) continue;
    bodyBlocks.push({ ...block, joined, isUrlShape });
  }

  const SORT_EPSILON = Math.round(slideSize.cy * 0.02);
  bodyBlocks.sort((left, right) => {
    const leftBounds = left?.bounds;
    const rightBounds = right?.bounds;
    if (!leftBounds && !rightBounds) return 0;
    if (!leftBounds) return 1;
    if (!rightBounds) return -1;
    const dy = leftBounds.y - rightBounds.y;
    if (Math.abs(dy) > SORT_EPSILON) return dy;
    return leftBounds.x - rightBounds.x;
  });

  const bodyLines = [];
  bodyBlocks.forEach((block, blockIndex) => {
    if (block.kind === "math") {
      bodyLines.push(`$$${block.latex}$$`);
    } else {
      bodyLines.push(...block.lines);
    }
    if (blockIndex < bodyBlocks.length - 1) bodyLines.push("");
  });

  // ── Layout (elementos posicionados, formato genérico do pipeline) ───────
  const pptxLayoutElements = [];

  const layoutTexts = blocks
    .filter((block) => block.kind === "text")
    .map((block) => ({
      text: block.lines.join("\n").trim(),
      bounds: block.bounds,
      className: block.className,
      fontSizePx: block.fontSizePx,
      backgroundColor: block.backgroundColor,
      isUrlShape: isStandaloneUrlText(block.lines.join("\n").trim()),
    }))
    .filter((item) => item.text)
    .sort((left, right) => {
      const lb = left.bounds
        ? normalizeLayoutBounds(left.bounds, slideSize)
        : null;
      const rb = right.bounds
        ? normalizeLayoutBounds(right.bounds, slideSize)
        : null;
      if (!lb && !rb) return 0;
      if (!lb) return 1;
      if (!rb) return -1;
      const dy = lb.y - rb.y;
      if (Math.abs(dy) > 0.01) return dy;
      return lb.x - rb.x;
    });

  layoutTexts.forEach((item, itemIndex) => {
    const normalizedBounds = item.bounds
      ? normalizeLayoutBounds(item.bounds, slideSize)
      : null;
    if (!normalizedBounds) return;

    const style = {};
    if (
      Number.isFinite(Number(item.fontSizePx)) &&
      Number(item.fontSizePx) > 0
    ) {
      style.fontSizePx = Number(item.fontSizePx);
    }
    if (item.backgroundColor) {
      style.backgroundColor = String(item.backgroundColor);
    }

    if (item.isUrlShape) {
      pptxLayoutElements.push({
        id: `url-${index + 1}-${itemIndex + 1}`,
        type: "image",
        role: PPTX_STANDALONE_URL_IMAGE_ROLE,
        src: item.text,
        alt: item.text,
        bounds: normalizedBounds,
        style,
      });
      return;
    }

    pptxLayoutElements.push({
      id: `t-${index + 1}-${itemIndex + 1}`,
      type: "text",
      role: item.className === "title" ? "title" : "body",
      text: item.text,
      bounds: normalizedBounds,
      style,
    });
  });

  blocks
    .filter((block) => block.kind === "shape")
    .forEach((shapeBlock, shapeIndex) => {
      const normalizedBounds = shapeBlock.bounds
        ? normalizeLayoutBounds(shapeBlock.bounds, slideSize)
        : null;
      if (!normalizedBounds) return;
      pptxLayoutElements.push({
        id: `sh-${index + 1}-${shapeIndex + 1}`,
        type: "shape",
        role: "geometry",
        geometryType: String(shapeBlock.geometryType || "")
          .trim()
          .toLowerCase(),
        bounds: normalizedBounds,
        style: {
          fillColor: String(shapeBlock.fillColor || "").trim(),
          strokeColor: String(shapeBlock.strokeColor || "").trim(),
        },
      });
    });

  blocks
    .filter((block) => block.kind === "image")
    .forEach((picture, pictureIndex) => {
      const normalizedBounds = picture.bounds
        ? normalizeLayoutBounds(picture.bounds, slideSize)
        : null;
      if (!normalizedBounds) return;
      const pathText = String(picture.path || "").trim();
      if (!pathText) return;
      pptxLayoutElements.push({
        id: `i-${index + 1}-${pictureIndex + 1}`,
        type: "image",
        role: "picture",
        src: pathText,
        alt: `Imagem ${pictureIndex + 1}`,
        bounds: normalizedBounds,
      });
    });

  blocks
    .filter((block) => block.kind === "table")
    .forEach((tableBlock, tableIndex) => {
      const normalizedBounds = tableBlock.bounds
        ? normalizeLayoutBounds(tableBlock.bounds, slideSize)
        : null;
      if (!normalizedBounds) return;
      const rows = Array.isArray(tableBlock.rows) ? tableBlock.rows : [];
      if (!rows.length) return;
      pptxLayoutElements.push({
        id: `tbl-${index + 1}-${tableIndex + 1}`,
        type: "table",
        role: "table",
        rows,
        // o contrato exige array (não null) quando presente
        columnAlignments: rows[0] ? rows[0].map(() => null) : [],
        bounds: normalizedBounds,
      });
    });

  // ── Markdown final do slide ─────────────────────────────────────────────
  const imageRefs = blocks
    .filter((block) => block.kind === "image")
    .map((block, imageIndex) => ({
      relId: `odp-img-${index + 1}-${imageIndex + 1}`,
      path: block.path,
      isBackground: false,
      contentType: contentTypeFromExtension(block.path),
    }));

  const tableMarkdownBlocks = blocks
    .filter((block) => block.kind === "table")
    .map((block) => buildTableMarkdown(block.rows))
    .filter(Boolean);

  const markdownParts = [];
  if (bodyLines.length) markdownParts.push(bodyLines.join("\n"));
  if (tableMarkdownBlocks.length) {
    markdownParts.push(tableMarkdownBlocks.join("\n\n"));
  }
  imageRefs.forEach((image, imageIdx) => {
    markdownParts.push(
      `![Imagem ${imageIdx + 1} - slide ${index + 1}](${image.path})`,
    );
  });

  return {
    index,
    name: pageName,
    slidePath: `content.xml#${pageName || index + 1}`,
    title,
    backgroundColor,
    notesText: extractNotesText(page),
    pptxLayout: {
      layoutName: masterPageName || "",
      slideSize: { cx: slideSize.cx, cy: slideSize.cy },
      elements: pptxLayoutElements,
    },
    bodyLines,
    tableMarkdownBlocks,
    imageRefs,
    // Frames ricos para o motor de layout (geometria + negrito + classes)
    frames: buildLayoutFrames(blocks),
    widthPx: slideSize.cx,
    heightPx: slideSize.cy,
    markdown: markdownParts.join("\n\n").trim(),
  };
}

export { collectPageShapes, extractNotesText, buildOdpStyleMap, extractSlide };
