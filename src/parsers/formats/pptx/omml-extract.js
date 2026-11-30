// Document-level OMML extraction from slide XML: locate math entries and
// produce the LaTeX lists / paragraph info consumed by the PPTX parser.

import { XMLParser } from "fast-xml-parser";
import { postProcessLatex } from "./omml-text.js";
import {
  parseOmmlOrdered,
  findOmathEntries,
  oLocalName,
  oChildren,
  oAttr,
  oGetChildren,
} from "./omml-ordered.js";

const XML_OPTIONS_ORDERED = {
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  trimValues: false,
  parseTagValue: false,
  parseAttributeValue: false,
  preserveOrder: true,
};

function extractOmmlFromSlideXml(rawXml, options = {}) {
  const ctx =
    options && options.diagnostics && typeof options.diagnostics === "object"
      ? options.diagnostics
      : null;
  const orderedParser = new XMLParser(XML_OPTIONS_ORDERED);
  const doc = orderedParser.parse(rawXml);
  const oMathEntries = [];
  findOmathEntries(doc, oMathEntries);

  const latexList = [];
  const seen = new Set();
  for (const entry of oMathEntries) {
    const raw = parseOmmlOrdered(entry, ctx);
    const latex = postProcessLatex(raw);
    if (!latex || seen.has(latex)) continue;
    seen.add(latex);
    latexList.push(latex);
  }
  return latexList;
}

function extractOmmlParagraphInfo(rawXml, options = {}) {
  const ctx =
    options && options.diagnostics && typeof options.diagnostics === "object"
      ? options.diagnostics
      : null;
  const orderedParser = new XMLParser(XML_OPTIONS_ORDERED);
  const doc = orderedParser.parse(rawXml);
  const results = [];

  function isBodyPlaceholder(spEntry) {
    const nvSpPr = oGetChildren(spEntry, "nvSpPr")[0];
    if (!nvSpPr) return false;
    const nvPr = oGetChildren(nvSpPr, "nvPr")[0];
    if (!nvPr) return false;
    const ph = oGetChildren(nvPr, "ph")[0];
    if (!ph) return false;
    const phType = oAttr(ph, "type");
    if (phType === "title" || phType === "ctrTitle") return false;
    return true;
  }

  function traverse(entries, shapeIsBody) {
    if (!Array.isArray(entries)) return;
    for (const entry of entries) {
      const ln = oLocalName(entry);
      if (ln === "sp") {
        traverse(oChildren(entry), isBodyPlaceholder(entry));
        continue;
      }
      if (ln === "p") {
        processParagraph(entry, shapeIsBody);
        continue;
      }
      traverse(oChildren(entry), shapeIsBody);
    }
  }

  function processParagraph(pEntry, shapeIsBody) {
    const children = oChildren(pEntry);
    const mathEntries = [];
    findOmathEntries(children, mathEntries);
    if (mathEntries.length === 0) return;

    const pPr = children.find((c) => oLocalName(c) === "pPr");
    let level = 0;
    let hasExplicitBullet = false;
    let hasExplicitBuNone = false;
    if (pPr) {
      const pPrChildren = oChildren(pPr);
      hasExplicitBullet = pPrChildren.some(
        (c) => oLocalName(c) === "buChar" || oLocalName(c) === "buAutoNum",
      );
      hasExplicitBuNone = pPrChildren.some((c) => oLocalName(c) === "buNone");
      const lvlAttr = oAttr(pPr, "lvl");
      if (lvlAttr !== undefined) {
        const n = Number(lvlAttr);
        level = Number.isFinite(n) && n >= 0 ? n : 0;
      }
    }

    const isBullet = hasExplicitBullet || (shapeIsBody && !hasExplicitBuNone);

    const latexParts = [];
    for (const entry of mathEntries) {
      const raw = parseOmmlOrdered(entry, ctx);
      const latex = postProcessLatex(raw);
      if (latex) latexParts.push(latex);
    }
    if (latexParts.length === 0) return;

    results.push({ latex: latexParts.join(" "), isBullet, level });
  }

  traverse(doc, false);
  return results;
}

export { extractOmmlFromSlideXml, extractOmmlParagraphInfo };
