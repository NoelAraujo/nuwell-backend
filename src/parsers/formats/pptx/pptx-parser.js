import path from "path";
import JSZip from "jszip";
import { XMLParser } from "fast-xml-parser";

import {
  getChildren,
  getFirstChild,
  getDescendantsByLocalName,
  findNodeByLocalName,
} from "./xml-utils.js";
import {
  postProcessLatex,
  parseOmmlOrdered,
  extractOmmlFromSlideXml,
  extractOmmlParagraphInfo,
} from "./omml-parser.js";
import {
  isTitleShape,
  extractShapeText,
  extractShapeTextBlocksWithOmml,
  extractShapeFontSizePx,
} from "./shape-extractor.js";
import { isStandaloneUrlText } from "../shared/url-standalone.js";
import {
  readMediaManifest,
  withManifestFallback,
} from "../shared/media-manifest.js";
import {
  toFiniteNumber,
  extractNodeBounds,
  extractShapeSolidFillColor,
  extractShapeTextHighlightColor,
  extractShapeGeometryType,
  extractShapeLineColor,
  extractShapeLineWidthPx,
  extractShapeStyleRefColor,
  resolveInheritedSlideBackgroundColor,
} from "./color-resolver.js";
import {
  extractTableMarkdown,
  extractTableRowsWithAlignment,
} from "./table-extractor.js";
import {
  normalizeZipPath,
  joinRelTarget,
  parseXmlFromZip,
  parseRelationships,
} from "./zip-utils.js";

let pptxParserLibrary = null;
let pptxParserLibraryLoadError = "";
try {
  if (typeof global.window === "undefined") {
    global.window = global;
  }
  let loaded;
  try {
    loaded = await import("pptx-parser");
  } catch {
    // pptx-parser e' opcional; segue sem ele se nao carregar.
  }
  pptxParserLibrary = (loaded && (loaded.default || loaded)) || null;
} catch (error) {
  pptxParserLibraryLoadError =
    error && error.message
      ? String(error.message)
      : "Erro desconhecido ao carregar pptx-parser";
}

const XML_OPTIONS = {
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  trimValues: false,
  parseTagValue: false,
  parseAttributeValue: false,
};

async function resolveSlideLayoutName({ zip, parser, slidePath, slideRels }) {
  const layoutRel = Array.from(slideRels.values()).find((entry) =>
    String(entry?.type || "").includes("/slideLayout"),
  );
  if (!layoutRel) return "";

  const layoutPath = joinRelTarget(slidePath, layoutRel.target);
  const layoutDoc = await parseXmlFromZip(zip, layoutPath, parser);
  const layoutNode = layoutDoc
    ? findNodeByLocalName(layoutDoc, "sldLayout")
    : null;
  if (!layoutNode) return "";

  const matchingName = String(layoutNode?.["@_matchingName"] || "").trim();
  if (matchingName) return matchingName;

  const commonSlide = getFirstChild(layoutNode, "cSld");
  const commonSlideName = String(commonSlide?.["@_name"] || "").trim();
  if (commonSlideName) return commonSlideName;

  return String(layoutNode?.["@_type"] || "").trim();
}

import { buildPptxFrames, emuToPx } from "./pptx-frame-builder.js";
import { buildPptxLayoutElements } from "./pptx-layout-elements.js";
import { collectPptxImageAssets } from "./pptx-image-assets.js";
async function parsePptx(buffer, options = {}) {
  const includeAssetData = !!options.includeAssetData;
  const includeNotes = options.includeNotes !== false;
  const parser = new XMLParser(XML_OPTIONS);
  const warnings = [];

  if (typeof pptxParserLibrary === "function") {
    try {
      await pptxParserLibrary(buffer);
      warnings.push(
        "pptx-parser executado no modo de compatibilidade. Parser OOXML interno aplicado para extração estruturada no backend.",
      );
    } catch (error) {
      warnings.push(
        `pptx-parser indisponível para parse completo no backend (${error.message || "erro desconhecido"}). Fallback OOXML aplicado.`,
      );
    }
  } else if (pptxParserLibraryLoadError) {
    warnings.push(
      `pptx-parser não carregado (${pptxParserLibraryLoadError}). Fallback OOXML aplicado.`,
    );
  }

  const zip = await JSZip.loadAsync(buffer);
  const mediaManifest = await readMediaManifest(zip);
  const presentationDoc = await parseXmlFromZip(
    zip,
    "ppt/presentation.xml",
    parser,
  );
  if (!presentationDoc) {
    throw new Error(
      "PPTX inválido: arquivo ppt/presentation.xml não encontrado.",
    );
  }

  const presentationNode = findNodeByLocalName(presentationDoc, "presentation");
  if (!presentationNode) {
    throw new Error("PPTX inválido: nó presentation não encontrado.");
  }

  const presentationRels = await parseRelationships(
    zip,
    "ppt/_rels/presentation.xml.rels",
    parser,
  );
  const slideIdList = getFirstChild(presentationNode, "sldIdLst");
  const slideIds = slideIdList ? getChildren(slideIdList, "sldId") : [];
  const slideSizeNode = getFirstChild(presentationNode, "sldSz");
  const presentationSlideSize = {
    cx: toFiniteNumber(slideSizeNode?.["@_cx"]) || 9144000,
    cy: toFiniteNumber(slideSizeNode?.["@_cy"]) || 6858000,
  };

  const slides = [];
  const assets = [];
  for (let index = 0; index < slideIds.length; index += 1) {
    const sldId = slideIds[index];
    const relId = String(sldId?.["@_r:id"] || "").trim();
    const rel = presentationRels.get(relId);
    if (!rel) {
      warnings.push(
        `Slide com r:id ${relId} sem relacionamento em presentation.xml.rels`,
      );
      continue;
    }

    const slidePath = joinRelTarget("ppt/presentation.xml", rel.target);
    const slideFile = zip.file(normalizeZipPath(slidePath));
    if (!slideFile) {
      warnings.push(`Arquivo de slide não encontrado: ${slidePath}`);
      continue;
    }
    const rawSlideXml = await slideFile.async("string");
    const slideDoc = parser.parse(rawSlideXml);

    // Extract OMML equations using ordered parser to preserve document order.
    const slideOmmlParagraphs = extractOmmlParagraphInfo(rawSlideXml);
    const slideOmmlQueue = slideOmmlParagraphs
      .filter((item) => String(item?.latex || "").trim())
      .map((item) => ({
        latex: String(item.latex).trim(),
        isBullet: !!item.isBullet,
        level: item.level || 0,
      }));

    const slideNode = findNodeByLocalName(slideDoc, "sld");
    const cSld = slideNode ? getFirstChild(slideNode, "cSld") : null;
    const spTree = cSld ? getFirstChild(cSld, "spTree") : null;

    const shapeNodes = spTree ? getDescendantsByLocalName(spTree, "sp") : [];
    const pictureNodes = spTree ? getDescendantsByLocalName(spTree, "pic") : [];
    const graphicFrames = spTree
      ? getDescendantsByLocalName(spTree, "graphicFrame")
      : [];

    const titleCandidates = [];
    const bodyLines = [];
    const allTextBlocks = [];
    const contentShapeBlocks = [];
    const tableBlocks = [];
    const geometricShapeBlocks = [];

    shapeNodes.forEach((shape) => {
      // blocos ricos primeiro (o motor precisa de negrito/nível); `lines`
      // reproduz exatamente o formato markdown anterior
      const richBlocks = extractShapeTextBlocksWithOmml(shape, slideOmmlQueue);
      const lines = richBlocks.map((block) =>
        block.isBullet
          ? `${"  ".repeat(block.level)}- ${block.text}`
          : block.text,
      );
      if (!lines.length) {
        const bounds = extractNodeBounds(shape);
        const geometryType = extractShapeGeometryType(shape);
        if (!bounds || !geometryType) return;

        const fillColor =
          extractShapeSolidFillColor(shape) ||
          extractShapeStyleRefColor(shape, "fillRef");
        const strokeColor =
          extractShapeLineColor(shape) ||
          extractShapeStyleRefColor(shape, "lnRef");
        const strokeWidthPx = extractShapeLineWidthPx(shape);
        if (!fillColor && !strokeColor) return;

        geometricShapeBlocks.push({
          bounds,
          geometryType,
          style: {
            fillColor,
            strokeColor,
            strokeWidthPx,
          },
        });
        return;
      }

      const joinedText = lines.join("\n").trim();
      const bounds = extractNodeBounds(shape);
      const fontSizePx = extractShapeFontSizePx(shape);
      const fillColor =
        extractShapeSolidFillColor(shape) ||
        extractShapeTextHighlightColor(shape);

      const isTitle = isTitleShape(shape);
      // Shape cujo conteudo e' APENAS um URL http(s) e nao e' titulo: ele e'
      // promovido a standalone-url-image element mais abaixo e portanto NAO
      // deve entrar em contentShapeBlocks (senao o URL duplicaria no body
      // markdown). MAS precisa entrar em allTextBlocks para que o loop de
      // layoutTextBlocks consiga promove-lo a image element.
      const isUrlShape =
        !isTitle && joinedText && isStandaloneUrlText(joinedText);

      if (joinedText) {
        allTextBlocks.push({
          lines,
          richBlocks,
          text: joinedText,
          bounds,
          isTitle,
          isUrlShape,
          style: {
            fontSizePx,
            fillColor,
          },
        });
      }

      if (isTitle) {
        if (lines.length) titleCandidates.push(lines.join(" ").trim());
      } else if (joinedText && !isUrlShape) {
        contentShapeBlocks.push({
          lines,
          text: joinedText,
          bounds,
        });
      }
    });

    if (slideOmmlQueue.length && allTextBlocks.length) {
      const layoutTarget =
        allTextBlocks
          .slice()
          .reverse()
          .find((block) => !block?.isTitle) ||
        allTextBlocks[allTextBlocks.length - 1];

      if (layoutTarget) {
        const eqLines = slideOmmlQueue
          .filter((item) => String(item?.latex || "").trim())
          .map((item) => {
            const latex = String(item.latex).trim();
            const eq = `$$${latex}$$`;
            if (item.isBullet) {
              const indent = "  ".repeat(Math.max(0, item.level || 0));
              return `${indent}- ${eq}`;
            }
            return eq;
          });

        if (eqLines.length) {
          const mergedLines = Array.isArray(layoutTarget.lines)
            ? layoutTarget.lines.slice()
            : [];
          if (
            mergedLines.length &&
            mergedLines[mergedLines.length - 1] !== ""
          ) {
            mergedLines.push("");
          }
          mergedLines.push(...eqLines);
          layoutTarget.lines = mergedLines;
          layoutTarget.text = mergedLines.join("\n").trim();
        }
      }
    }

    // Prefer geometric reading order to better match original PPTX layout.
    contentShapeBlocks
      .sort((left, right) => {
        const leftBounds = left?.bounds;
        const rightBounds = right?.bounds;
        if (!leftBounds && !rightBounds) return 0;
        if (!leftBounds) return 1;
        if (!rightBounds) return -1;
        const dy = leftBounds.y - rightBounds.y;
        if (Math.abs(dy) > 60000) return dy;
        return leftBounds.x - rightBounds.x;
      })
      .forEach((block, blockIndex) => {
        bodyLines.push(...block.lines);
        // Keep text box boundaries so independent shapes don't collapse into a single paragraph.
        if (blockIndex < contentShapeBlocks.length - 1) {
          bodyLines.push("");
        }
      });

    // If any OMML paragraph is not attached to a shape text body, preserve it as tail content.
    slideOmmlQueue.forEach((item) => {
      const latex = String(item?.latex || "").trim();
      if (!latex) return;
      const eq = `$$${latex}$$`;
      if (item.isBullet) {
        const indent = "  ".repeat(Math.max(0, item.level || 0));
        bodyLines.push(`${indent}- ${eq}`);
      } else {
        bodyLines.push(eq);
      }
    });

    const tableMarkdownBlocks = [];
    graphicFrames.forEach((frame) => {
      const graphic = getFirstChild(frame, "graphic");
      const graphicData = graphic
        ? getFirstChild(graphic, "graphicData")
        : null;
      const tableNode = graphicData ? getFirstChild(graphicData, "tbl") : null;
      if (!tableNode) return;
      const markdownTable = extractTableMarkdown(tableNode);
      if (markdownTable) tableMarkdownBlocks.push(markdownTable);

      const { rows, columnAlignments } =
        extractTableRowsWithAlignment(tableNode);
      const bounds = extractNodeBounds(frame);
      if (rows.length && bounds) {
        tableBlocks.push({ rows, columnAlignments, bounds });
      }
    });

    const slideRelsPath = joinRelTarget(
      slidePath,
      `_rels/${path.posix.basename(slidePath)}.rels`,
    );
    const slideRels = await parseRelationships(zip, slideRelsPath, parser);
    const layoutName = await resolveSlideLayoutName({
      zip,
      parser,
      slidePath,
      slideRels,
    });
    const backgroundColor = await resolveInheritedSlideBackgroundColor({
      zip,
      parser,
      slidePath,
      slideDoc,
      slideRels,
      warnings,
    });

    const { imageRefs, pictureBlocks } = await collectPptxImageAssets({
      zip,
      slidePath,
      slideRels,
      cSld,
      pictureNodes,
      spTree,
      mediaManifest,
      includeAssetData,
      assets,
    });

    let notesText = "";
    if (includeNotes) {
      const notesRel = Array.from(slideRels.values()).find((relEntry) =>
        String(relEntry.type || "").includes("/notesSlide"),
      );
      if (notesRel) {
        const notesPath = joinRelTarget(slidePath, notesRel.target);
        const notesDoc = await parseXmlFromZip(zip, notesPath, parser);
        if (notesDoc) {
          const notesNode = findNodeByLocalName(notesDoc, "notes");
          const notesCSld = notesNode ? getFirstChild(notesNode, "cSld") : null;
          const notesSpTree = notesCSld
            ? getFirstChild(notesCSld, "spTree")
            : null;
          const noteShapes = notesSpTree ? getChildren(notesSpTree, "sp") : [];
          const noteLines = [];
          noteShapes.forEach((shape) => {
            noteLines.push(...extractShapeText(shape));
          });
          notesText = noteLines.join("\n").trim();
        }
      }
    }

    const title = titleCandidates.find(Boolean) || `Slide ${index + 1}`;

    const pptxLayoutElements = buildPptxLayoutElements({
      allTextBlocks,
      geometricShapeBlocks,
      pictureBlocks,
      tableBlocks,
      imageRefs,
      presentationSlideSize,
      index,
    });

    const markdownParts = [];
    if (bodyLines.length) markdownParts.push(bodyLines.join("\n"));
    if (tableMarkdownBlocks.length)
      markdownParts.push(tableMarkdownBlocks.join("\n\n"));
    imageRefs.forEach((image, imageIdx) => {
      if (image && image.isBackground) return;
      markdownParts.push(
        `![Imagem ${imageIdx + 1} - slide ${index + 1}](${image.path})`,
      );
    });

    slides.push({
      index,
      slidePath,
      title,
      backgroundColor,
      pptxLayout: {
        layoutName,
        slideSize: {
          cx: presentationSlideSize.cx,
          cy: presentationSlideSize.cy,
        },
        elements: pptxLayoutElements,
      },
      bodyLines,
      tableMarkdownBlocks,
      imageRefs,
      notesText,
      // Frames ricos para o motor de layout (geometria + negrito + título)
      frames: buildPptxFrames({
        allTextBlocks,
        pictureBlocks,
        tableBlocks,
      }),
      widthPx: emuToPx(presentationSlideSize.cx),
      heightPx: emuToPx(presentationSlideSize.cy),
      markdown: markdownParts.join("\n\n").trim(),
    });
  }

  const uniqueAssets = [];
  const seenAssets = new Set();
  assets.forEach((asset) => {
    if (!asset || !asset.path) return;
    if (seenAssets.has(asset.path)) return;
    seenAssets.add(asset.path);
    // Sem bytes no pacote (mídia ficou no navegador): o manifesto diz qual
    // referência `localasset://<uuid>` o frontend já tem em mãos. Quando o
    // arquivo traz os bytes, o manifesto é irrelevante e não é consultado.
    uniqueAssets.push(withManifestFallback(asset, mediaManifest));
  });

  return {
    metadata: {
      slideCount: slides.length,
      assetCount: uniqueAssets.length,
    },
    slides,
    assets: uniqueAssets,
    warnings,
  };
}

export {
  parsePptx,
  // Exported for unit normalizeMathText as testing,
  postProcessLatex,
  parseOmmlOrdered,
  extractOmmlFromSlideXml,
  extractOmmlParagraphInfo,
};
