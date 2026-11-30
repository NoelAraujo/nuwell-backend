// Parser ODP (OpenDocument Presentation — LibreOffice Impress).
//
// O ODP é um zip com `content.xml` (slides), `styles.xml` (estilos e master
// pages), `Pictures/` (imagens embutidas) e `Object N/` (fórmulas MathML).
// Este parser extrai, por slide:
//   - texto de `draw:frame > draw:text-box` (`text:p`, `text:list`)
//   - fórmulas de `draw:object` → LaTeX (MathML)
//   - imagens de `draw:image` (assets embutidos)
//   - tabelas de `table:table`
//   - notas do apresentador (`presentation:notes`) e cor de fundo do slide
//
// A saída segue o mesmo formato intermediário do parser PPTX: slides com
// `markdown` canônico + `pptxLayout.elements` posicionados (o layout genérico
// do pipeline de apresentação), que depois é convertido em markdown
// intermediário via markdown-intermediate.js.
import JSZip from "jszip";
import { XMLParser } from "fast-xml-parser";

import { getChildren, findNodeByLocalName } from "../pptx/xml-utils.js";
import { normalizeZipPath } from "../pptx/zip-utils.js";
import {
  readMediaManifest,
  withManifestFallback,
} from "../shared/media-manifest.js";
import { attachDocumentOrder } from "./odp-xml.js";
import { extractOdpTableRows, buildTableMarkdown } from "./odp-tables.js";
import { extractFrameBoundsPx } from "./odp-layout.js";
import {
  collectPageShapes,
  extractNotesText,
  buildOdpStyleMap,
  extractSlide,
} from "./odp-slide.js";
import { buildOdpStyleContext, resolveSlideSizePx } from "./odp-styles.js";

const XML_OPTIONS = {
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  trimValues: false,
  parseTagValue: false,
  parseAttributeValue: false,
  processEntities: true,
  htmlEntities: true,
};

// Mesmo XML em ordem de documento — ver `attachDocumentOrder` (odp-xml.js).
const ORDERED_XML_OPTIONS = { ...XML_OPTIONS, preserveOrder: true };

async function parseXmlFromZip(zip, filePath, parser, orderedParser = null) {
  const file = zip.file(normalizeZipPath(filePath));
  if (!file) return null;
  const xmlText = await file.async("string");
  const doc = parser.parse(xmlText);
  if (orderedParser && doc) {
    attachDocumentOrder(doc, orderedParser.parse(xmlText));
  }
  return doc;
}

/**
 * Parser principal: recebe o buffer do arquivo .odp e devolve slides +
 * assets, no mesmo formato intermediário de parsePptx.
 *
 * @param {Buffer} buffer
 * @param {{ includeAssetData?: boolean }} [options] Quando true, os assets
 * carregam o conteúdo em base64 (necessário para o collectAssets do adaptador)
 * @returns {Promise<{ metadata: object, slides: object[], assets: object[], warnings: string[] }>}
 */
async function parseOdp(buffer, options = {}) {
  const includeAssetData = !!options.includeAssetData;
  const parser = new XMLParser(XML_OPTIONS);
  const orderedParser = new XMLParser(ORDERED_XML_OPTIONS);
  const warnings = [];

  const zip = await JSZip.loadAsync(buffer);
  const mediaManifest = await readMediaManifest(zip);
  const contentDoc = await parseXmlFromZip(
    zip,
    "content.xml",
    parser,
    orderedParser,
  );
  if (!contentDoc) {
    throw new Error("ODP inválido: arquivo content.xml não encontrado.");
  }

  const stylesDoc = await parseXmlFromZip(zip, "styles.xml", parser);
  const styleContext = buildOdpStyleContext({ contentDoc, stylesDoc });

  // Marcador de lista por estilo (bullet / numerada / sem marcador) — o
  // PowerPoint exporta listas sem marcador visível (num-format vazio).
  const listStyles = buildOdpStyleMap(contentDoc, stylesDoc);

  const documentContent =
    findNodeByLocalName(contentDoc, "document-content") || contentDoc;
  const bodyNode = documentContent
    ? findNodeByLocalName(documentContent, "body")
    : null;
  const presentationNode = bodyNode
    ? findNodeByLocalName(bodyNode, "presentation")
    : null;
  if (!presentationNode) {
    throw new Error("ODP inválido: nó office:presentation não encontrado.");
  }

  const pageNodes = getChildren(presentationNode, "page");
  const slides = [];
  const assets = [];
  const seenAssetPaths = new Set();

  // O tamanho do slide depende da master page; cacheia por master.
  const sizeCache = new Map();
  const resolveSize = (masterPageName) => {
    const key = String(masterPageName || "").trim() || "__default__";
    if (!sizeCache.has(key)) {
      sizeCache.set(key, resolveSlideSizePx({ stylesDoc, masterPageName }));
    }
    return sizeCache.get(key);
  };

  for (let index = 0; index < pageNodes.length; index += 1) {
    const page = pageNodes[index];
    if (!page || typeof page !== "object") continue;
    const slide = await extractSlide({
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
    });
    slides.push(slide);
  }

  return {
    metadata: {
      slideCount: slides.length,
      assetCount: assets.length,
    },
    slides,
    // Sem bytes no pacote (mídia ficou no navegador): o manifesto aponta a
    // referência `localasset://<uuid>` que o frontend já guardou.
    assets: assets.map((asset) => withManifestFallback(asset, mediaManifest)),
    warnings,
  };
}

export {
  parseOdp,
  // Exportados para testes unitários
  collectPageShapes,
  extractOdpTableRows,
  buildTableMarkdown,
  extractFrameBoundsPx,
  extractNotesText,
};
