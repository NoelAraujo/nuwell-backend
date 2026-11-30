import {
  getChildren,
  getFirstChild,
  getDescendantsByLocalName,
  findNodeByLocalName,
  flattenText,
} from "./xml-utils.js";
import { buildInlineBoldText } from "../shared/inline-bold.js";

/**
 * Extracts visible text from one PPTX paragraph node.
 *
 * Input: a single `a:p` paragraph-like OOXML node.
 * Output: concatenated run text with surrounding whitespace trimmed, or an
 * empty string when the paragraph contains OMML math that must be resolved by
 * the caller using the separate OMML queue.
 *
 * @param {object} paragraphNode
 * @returns {string}
 */
function paragraphToText(paragraphNode) {
  const hasOmml =
    getDescendantsByLocalName(paragraphNode, "oMath").length > 0 ||
    getDescendantsByLocalName(paragraphNode, "oMathPara").length > 0;
  if (hasOmml) {
    return "";
  }

  const chunks = [];
  const runs = [
    ...getChildren(paragraphNode, "r"),
    ...getChildren(paragraphNode, "fld"),
  ];

  if (!runs.length) {
    return flattenText(paragraphNode).trim();
  }

  runs.forEach((run) => {
    const text = flattenText(run);
    if (text) chunks.push(text);
  });

  return chunks.join("").trim();
}

/**
 * Reads the paragraph nesting level used for bullet indentation.
 *
 * Input: a single `a:p` paragraph node.
 * Output: a non-negative integer level, defaulting to `0` when the paragraph
 * does not declare a valid `lvl` attribute.
 *
 * @param {object} paragraphNode
 * @returns {number}
 */
function paragraphLevel(paragraphNode) {
  const pPr = getFirstChild(paragraphNode, "pPr");
  if (!pPr || typeof pPr !== "object") return 0;
  const raw = pPr["@_lvl"];
  const lvl = Number(raw);
  return Number.isFinite(lvl) && lvl >= 0 ? lvl : 0;
}

/**
 * Detects whether a paragraph should render as a bullet/list item.
 *
 * Input: a single `a:p` paragraph node.
 * Output: `true` when the paragraph declares bullet-character or auto-numbering
 * metadata, otherwise `false`.
 *
 * @param {object} paragraphNode
 * @returns {boolean}
 */
function paragraphLooksLikeBullet(paragraphNode) {
  const pPr = getFirstChild(paragraphNode, "pPr");
  if (!pPr || typeof pPr !== "object") return false;
  const hasBulletChar = !!findNodeByLocalName(pPr, "buChar");
  const hasAutoNum = !!findNodeByLocalName(pPr, "buAutoNum");
  return hasBulletChar || hasAutoNum;
}

/**
 * Converts a text body into markdown-like text lines.
 *
 * Input: one `a:txBody` node and an optional OMML latex queue aligned with the
 * paragraph order.
 * Output: an array of text lines where bullets are rendered with markdown list
 * indentation and OMML-only paragraphs become `$$...$$` blocks when queue data exists.
 *
 * @param {object} txBodyNode
 * @param {Array<string | { latex?: string, isBullet?: boolean }> | null} [ommlLatexQueue]
 * @returns {string[]}
 */
function extractTextFromTxBody(txBodyNode, ommlLatexQueue = null) {
  return extractTextBlocksFromTxBody(txBodyNode, ommlLatexQueue).map((block) =>
    block.isBullet ? `${"  ".repeat(block.level)}- ${block.text}` : block.text,
  );
}

/**
 * Detecta negrito num parágrafo (maioria dos runs em negrito).
 *
 * @param {object} paragraphNode
 * @returns {boolean}
 */
function paragraphIsBold(paragraphNode) {
  const runs = getChildren(paragraphNode, "r");
  if (!runs.length) {
    const pPr = getFirstChild(paragraphNode, "pPr");
    const defRPr = pPr ? getFirstChild(pPr, "defRPr") : null;
    return String(defRPr?.["@_b"] || "") === "1";
  }
  let boldRuns = 0;
  let runsWithText = 0;
  runs.forEach((run) => {
    const text = flattenText(run).trim();
    if (!text) return;
    runsWithText += 1;
    const rPr = getFirstChild(run, "rPr");
    const value = String(rPr?.["@_b"] || "");
    if (value === "1" || value === "true") boldRuns += 1;
  });
  return runsWithText > 0 && boldRuns === runsWithText;
}

/**
 * Texto do parágrafo com `**…**` nos runs em negrito, quando só parte dele é
 * negrito (ver `buildInlineBoldText`); "" caso contrário.
 *
 * @param {object} paragraphNode
 * @returns {string}
 */
function paragraphInlineBoldText(paragraphNode) {
  const runs = getChildren(paragraphNode, "r").map((run) => {
    const rPr = getFirstChild(run, "rPr");
    const value = String(rPr?.["@_b"] || "");
    return { text: flattenText(run), bold: value === "1" || value === "true" };
  });
  return buildInlineBoldText(runs);
}

/**
 * Como `extractTextFromTxBody`, mas devolve blocos ricos por linha:
 * `{ text, isBullet, level, bold }` (o motor de layout usa negrito/nível).
 *
 * @param {object} txBodyNode
 * @param {Array<string | { latex?: string, isBullet?: boolean }> | null} [ommlLatexQueue]
 * @returns {Array<{ text: string, isBullet: boolean, level: number, bold: boolean }>}
 */
function extractTextBlocksFromTxBody(txBodyNode, ommlLatexQueue = null) {
  const paragraphs = getChildren(txBodyNode, "p");
  const blocks = [];

  paragraphs.forEach((paragraph) => {
    let text = paragraphToText(paragraph);
    let ommlItem = null;
    if (!text && Array.isArray(ommlLatexQueue)) {
      const hasOmml =
        getDescendantsByLocalName(paragraph, "oMath").length > 0 ||
        getDescendantsByLocalName(paragraph, "oMathPara").length > 0;
      if (hasOmml) {
        ommlItem = ommlLatexQueue.shift() || null;
        const latex =
          typeof ommlItem === "object" && ommlItem !== null
            ? String(ommlItem.latex || "").trim()
            : String(ommlItem || "").trim();
        if (latex) text = `$$${latex}$$`;
      }
    }
    if (!text) return;

    const lvl = paragraphLevel(paragraph);
    const isBullet =
      paragraphLooksLikeBullet(paragraph) ||
      (ommlItem && typeof ommlItem === "object" && !!ommlItem.isBullet);

    const block = {
      text,
      isBullet,
      level: Math.max(0, lvl),
      bold: paragraphIsBold(paragraph),
    };
    const richText = ommlItem ? "" : paragraphInlineBoldText(paragraph);
    if (richText) block.richText = richText;
    blocks.push(block);
  });

  return blocks;
}

/**
 * Detecta se um shape do PPTX carrega texto (para o motor de layout).
 *
 * @param {object} shapeNode
 * @param {Array<string | { latex?: string, isBullet?: boolean }> | null} [ommlLatexQueue]
 * @returns {Array<object>}
 */
function extractShapeTextBlocksWithOmml(shapeNode, ommlLatexQueue = null) {
  const txBody = getFirstChild(shapeNode, "txBody");
  if (!txBody) return [];
  return extractTextBlocksFromTxBody(txBody, ommlLatexQueue);
}

/**
 * Detects whether a PPTX shape is a title placeholder.
 *
 * Input: one shape node from the slide shape tree.
 * Output: `true` for `title` and `ctrtitle` placeholders, otherwise `false`.
 *
 * @param {object} shapeNode
 * @returns {boolean}
 */
function isTitleShape(shapeNode) {
  const nvSpPr = getFirstChild(shapeNode, "nvSpPr");
  const nvPr = nvSpPr ? getFirstChild(nvSpPr, "nvPr") : null;
  const ph = nvPr ? getFirstChild(nvPr, "ph") : null;
  if (!ph || typeof ph !== "object") return false;
  const phType = String(ph["@_type"] || "").toLowerCase();
  return phType === "title" || phType === "ctrtitle";
}

/**
 * Extracts plain text lines from a shape text body.
 *
 * Input: one shape node.
 * Output: the same line array produced by `extractTextFromTxBody`, or an empty
 * array when the shape has no `txBody`.
 *
 * @param {object} shapeNode
 * @returns {string[]}
 */
function extractShapeText(shapeNode) {
  const txBody = getFirstChild(shapeNode, "txBody");
  if (!txBody) return [];
  return extractTextFromTxBody(txBody);
}

/**
 * Extracts shape text while resolving OMML-only paragraphs via a latex queue.
 *
 * Input: one shape node and an OMML queue aligned with the shape paragraphs.
 * Output: the same line array produced by `extractTextFromTxBody`, with math
 * paragraphs upgraded to `$$...$$` blocks when queue entries are available.
 *
 * @param {object} shapeNode
 * @param {Array<string | { latex?: string, isBullet?: boolean }> | null} [ommlLatexQueue]
 * @returns {string[]}
 */
function extractShapeTextWithOmml(shapeNode, ommlLatexQueue = null) {
  const txBody = getFirstChild(shapeNode, "txBody");
  if (!txBody) return [];
  return extractTextFromTxBody(txBody, ommlLatexQueue);
}

/**
 * Estimates the largest run font size in CSS pixels for one shape.
 *
 * Input: one shape node containing DrawingML run properties.
 * Output: the maximum `rPr/@sz` value converted from centipoints to CSS pixels,
 * or `null` when the shape has no valid run size information.
 *
 * @param {object} shapeNode
 * @returns {number | null}
 */
function extractShapeFontSizePx(shapeNode) {
  if (!shapeNode || typeof shapeNode !== "object") return null;
  const runProps = getDescendantsByLocalName(shapeNode, "rPr");
  const sizes = runProps
    .map((node) => Number(node?.["@_sz"]))
    .filter((value) => Number.isFinite(value) && value > 0);
  if (!sizes.length) return null;

  const sizePt = Math.max(...sizes) / 100;
  const sizePx = Math.round(sizePt * (96 / 72));
  return Number.isFinite(sizePx) && sizePx > 0 ? sizePx : null;
}

export {
  paragraphToText,
  paragraphIsBold,
  extractTextBlocksFromTxBody,
  extractShapeTextBlocksWithOmml,
  paragraphLevel,
  paragraphLooksLikeBullet,
  extractTextFromTxBody,
  isTitleShape,
  extractShapeText,
  extractShapeTextWithOmml,
  extractShapeFontSizePx,
};
