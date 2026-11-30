// Extração de blocos de conteúdo de um shape ODP: texto, fórmulas, imagens,
// tabelas e formas. Código movido verbatim de odp-parser.js.

import path from "node:path";

import {
  asArray,
  localName,
  getFirstChild,
  getDescendantsByLocalName,
} from "../pptx/xml-utils.js";
import {
  normalizeZipPath,
  contentTypeFromExtension,
} from "../pptx/zip-utils.js";
import {
  findManifestEntry,
  buildCroppedLocalRef,
  croppedPixelDimensions,
  cropKeyOf,
  mediaDebug,
} from "../shared/media-manifest.js";
import { cropImageBuffer } from "../../../utils/image-crop.js";
import { readImageDimensions } from "../../../utils/image-dimensions.js";
import {
  getAttr,
  extractTextContainerLines,
  extractTextContainerBlocks,
  hasDirectTextContent,
} from "./odp-xml.js";
import { latexFromMathMlXml } from "./odp-math.js";
import { extractFrameBoundsPx, extractOdpShapeMask } from "./odp-layout.js";
import {
  extractOdpTableRows,
  extractOdpTableColumnAlignments,
} from "./odp-tables.js";
import {
  resolveTextBold,
  resolveTextFontSizePx,
  resolveGraphicColors,
  resolveGraphicClip,
  calculateOdpCropRatios,
  buildStyleChain,
  normalizeOdpColor,
} from "./odp-styles.js";

function localNameOf(node) {
  if (!node || typeof node !== "object") return "";
  const keys = Object.keys(node).filter(
    (key) => !String(key).startsWith("@_") && !String(key).startsWith("#"),
  );
  if (!keys.length) return "";
  return localName(keys[0]);
}

/**
 * Coleta os nomes de estilos de texto (span/parágrafo) presentes em um
 * contêiner, usados para resolver font-size e cor de fundo do texto.
 *
 * @param {object} container
 * @returns {{ spanStyleNames: string[], paragraphStyleNames: string[] }}
 */
function collectTextStyleNames(container) {
  const spanStyleNames = [];
  const paragraphStyleNames = [];

  const walk = (node, insideParagraph = false) => {
    if (!node || typeof node !== "object") return;
    for (const [key, value] of Object.entries(node)) {
      if (String(key).startsWith("@_")) continue;
      const lk = localName(key);

      if (lk === "span") {
        for (const span of asArray(value)) {
          const name =
            span && typeof span === "object"
              ? getAttr(span, "text", "style-name")
              : "";
          if (name) spanStyleNames.push(name);
          if (span && typeof span === "object") walk(span, true);
        }
        continue;
      }

      if (lk === "p" || lk === "h") {
        for (const para of asArray(value)) {
          const name =
            para && typeof para === "object"
              ? getAttr(para, "text", "style-name")
              : "";
          if (name) paragraphStyleNames.push(name);
          // Spans vivem dentro dos parágrafos — mergulha para coletá-los.
          if (para && typeof para === "object") walk(para, true);
        }
        // Não avança para outros nós dentro do parágrafo duas vezes.
        if (insideParagraph) return;
      }
    }
  };

  walk(container);
  return { spanStyleNames, paragraphStyleNames };
}

/**
 * Resolve a cor de fundo de destaque do texto (fo:background-color) a partir
 * da cadeia de estilos de span/parágrafo.
 *
 * @param {object} param0
 * @returns {string} Hex ou string vazia
 */
function resolveTextBackgroundColor({
  styleContext,
  spanStyleNames,
  paragraphStyleNames,
}) {
  const maps = [styleContext.contentStyles, styleContext.stylesStyles];
  const candidates = [...spanStyleNames, ...paragraphStyleNames];

  for (const name of candidates) {
    const chain = buildStyleChain(name, maps);
    for (const entry of chain) {
      for (const blockName of ["text-properties", "paragraph-properties"]) {
        const block = getFirstChild(entry.node, blockName);
        if (!block) continue;
        const color = normalizeOdpColor(
          getAttr(block, "fo", "background-color"),
        );
        if (color) return color;
      }
    }
  }

  return "";
}

/**
 * Lê o LaTeX de um objeto de fórmula embutido (`draw:object xlink:href`).
 *
 * @param {object} param0
 * @returns {Promise<string>} LaTeX (sem $$) ou string vazia
 */
async function extractMathLatexFromZip({ zip, href, warnings }) {
  const objectPath = normalizeZipPath(
    `${String(href || "").trim()}/content.xml`,
  );
  if (!objectPath.endsWith("content.xml")) return "";
  const file = zip.file(objectPath);
  if (!file) {
    warnings.push(`Objeto de fórmula ODP não encontrado: ${objectPath}`);
    return "";
  }

  const xmlText = await file.async("string");
  return latexFromMathMlXml(xmlText);
}

/**
 * Extrai os blocos de conteúdo de um shape (frame/custom-shape) de um slide.
 *
 * @param {object} shape
 * @param {object} ctx Contexto compartilhado de extração
 * @returns {Promise<object[]>}
 */
async function extractShapeBlocks(shape, ctx) {
  const blocks = [];
  const bounds = extractFrameBoundsPx(shape);
  const className = getAttr(shape, "presentation", "class");
  const frameTextStyleName = getAttr(shape, "draw", "text-style-name");

  // ── Texto (draw:text-box ou conteúdo direto em custom-shape) ────────────
  const textBox = getFirstChild(shape, "text-box");
  const directText = !textBox && hasDirectTextContent(shape);
  if (textBox || directText) {
    const container = textBox || shape;
    const lines = extractTextContainerLines(container);
    if (lines.length) {
      const { spanStyleNames, paragraphStyleNames } =
        collectTextStyleNames(container);
      const fontSizePx = resolveTextFontSizePx({
        styleContext: ctx.styleContext,
        spanStyleNames,
        paragraphStyleNames,
        frameTextStyleName,
      });
      const backgroundColor = resolveTextBackgroundColor({
        styleContext: ctx.styleContext,
        spanStyleNames,
        paragraphStyleNames,
      });
      // Blocos ricos por linha (com negrito e nível de lista) para o motor
      // de layout; `lines` continua sendo a forma simples usada no markdown
      // linear de fallback.
      const textBlocks = extractTextContainerBlocks(container, {
        resolveBold: (styleNames) =>
          resolveTextBold({
            styleContext: ctx.styleContext,
            styleNames,
          }),
        resolveListMarker: (styleName) =>
          (ctx.listStyles && ctx.listStyles.get(styleName)) || "bullet",
      });

      blocks.push({
        kind: "text",
        lines,
        textBlocks,
        bounds,
        className,
        fontSizePx,
        backgroundColor,
      });
    }
  }

  // ── Fórmulas (draw:object) → LaTeX ──────────────────────────────────────
  const objects = getDescendantsByLocalName(shape, "object");
  if (objects.length) {
    for (const obj of objects) {
      const href = getAttr(obj, "xlink", "href");
      if (!href) continue;
      const latex = await extractMathLatexFromZip({
        zip: ctx.zip,
        href,
        warnings: ctx.warnings,
      });
      if (latex) blocks.push({ kind: "math", latex, bounds });
    }
    // Frames de fórmula carregam uma imagem de preview (ObjectReplacements)
    // que duplicaria a fórmula no slide — ignora o resto do frame.
    return blocks;
  }

  // ── Imagens (draw:image) ────────────────────────────────────────────────
  const imageNodes = getDescendantsByLocalName(shape, "image");
  for (const imageNode of imageNodes) {
    const href = getAttr(imageNode, "xlink", "href");
    const assetPath = normalizeZipPath(String(href || "").trim());
    if (!assetPath) {
      if (getFirstChild(imageNode, "binary-data")) {
        ctx.warnings.push(
          "draw:image com office:binary-data embutido não suportado; ignorado.",
        );
      }
      continue;
    }

    const styleName = getAttr(shape, "draw", "style-name");
    const clip = resolveGraphicClip(styleName, [
      ctx.styleContext.contentStyles,
      ctx.styleContext.stylesStyles,
    ]);

    let finalAssetPath = assetPath;
    let finalBase64 = undefined;
    let crop = null;

    const contentType = contentTypeFromExtension(assetPath);
    const assetFile = ctx.zip.file(assetPath);
    let rawBuffer = null;
    if (assetFile && (ctx.includeAssetData || clip)) {
      rawBuffer = await assetFile.async("nodebuffer");
    }

    const manifestEntry = findManifestEntry(ctx.mediaManifest, assetPath);
    // Sem bytes (ficaram no navegador), as dimensões vêm do manifesto — é o que
    // permite calcular o recorte mesmo sem a imagem no servidor.
    const rawDims = rawBuffer
      ? readImageDimensions(rawBuffer)
      : manifestEntry?.width && manifestEntry?.height
        ? { width: manifestEntry.width, height: manifestEntry.height }
        : null;

    if (clip && rawDims) {
      crop = calculateOdpCropRatios({
        clip,
        rawWidthPx: rawDims.width,
        rawHeightPx: rawDims.height,
      });
    }

    let cropAsset = null;

    if (crop && rawBuffer) {
      const croppedRes = cropImageBuffer({
        buffer: rawBuffer,
        contentType,
        filePath: assetPath,
        crop,
      });
      if (croppedRes.cropped) {
        const sourceExt = path.posix.extname(assetPath);
        const base = assetPath.slice(0, -sourceExt.length);
        // O corte pode trocar a extensão: recorte com preenchimento
        // vira PNG para preservar a área transparente.
        const ext = croppedRes.extension || sourceExt;
        finalAssetPath = `${base}_crop_${cropKeyOf(crop)}${ext}`;
        if (ctx.includeAssetData) {
          finalBase64 = croppedRes.buffer.toString("base64");
        }
        cropAsset = {
          path: finalAssetPath,
          contentType: croppedRes.contentType || contentType,
          base64: finalBase64,
          width: croppedRes.width,
          height: croppedRes.height,
        };
      }
    } else if (crop && manifestEntry?.ref) {
      // Sem bytes: o backend NÃO consegue cortar. Mantém o nome do recorte (para
      // o markdown casar com o asset) e entrega ao frontend a referência com os
      // ratios — ele lê o blob do IndexedDB e corta antes de renderizar.
      const sourceExt = path.posix.extname(assetPath);
      const base = assetPath.slice(0, -sourceExt.length);
      finalAssetPath = `${base}_crop_${cropKeyOf(crop)}${sourceExt}`;
      const dims = croppedPixelDimensions(rawDims, crop);
      cropAsset = {
        path: finalAssetPath,
        contentType,
        localRef: buildCroppedLocalRef(manifestEntry.ref, crop),
        localOnly: true,
        width: dims.width,
        height: dims.height,
      };
      mediaDebug("odp", "recorte calculado sem bytes → frontend recorta", {
        path: finalAssetPath,
        ref: cropAsset.localRef,
        crop,
      });
    }

    if (!finalBase64 && ctx.includeAssetData && rawBuffer && !cropAsset) {
      finalBase64 = rawBuffer.toString("base64");
    }

    if (cropAsset) {
      if (!ctx.seenAssetPaths.has(cropAsset.path)) {
        ctx.seenAssetPaths.add(cropAsset.path);
        ctx.assets.push(cropAsset);
      }
    } else if (!ctx.seenAssetPaths.has(finalAssetPath)) {
      ctx.seenAssetPaths.add(finalAssetPath);
      ctx.assets.push({
        path: finalAssetPath,
        contentType,
        base64: finalBase64,
      });
    }

    const mask = extractOdpShapeMask(shape);

    blocks.push({
      kind: "image",
      path: finalAssetPath,
      originalPath: assetPath,
      bounds,
      crop,
      mask,
      widthPx: bounds?.cx,
      heightPx: bounds?.cy,
      name: getAttr(shape, "draw", "name"),
    });
    ctx.imageCounter += 1;
  }

  // ── Tabela (draw:frame > table:table) ───────────────────────────────────
  const tableNode = getFirstChild(shape, "table");
  if (tableNode) {
    const rows = extractOdpTableRows(tableNode);
    if (rows.length) {
      blocks.push({
        kind: "table",
        rows,
        bounds,
        // Sinal de formatação (alinhamento por coluna) para o classificador de
        // tabela de dados — o ODP guarda `fo:text-align` no estilo do parágrafo.
        columnAlignments: extractOdpTableColumnAlignments(
          tableNode,
          ctx.styleContext,
        ),
      });
    }
  }

  // ── Formas geométricas (sem texto) ──────────────────────────────────────
  const shapeKind = localNameOf(shape);
  if (
    shapeKind === "custom-shape" &&
    !getFirstChild(shape, "text-box") &&
    !hasDirectTextContent(shape)
  ) {
    const enhanced = getFirstChild(shape, "enhanced-geometry");
    if (enhanced) {
      const geometryType =
        String(getAttr(enhanced, "draw", "type") || "")
          .trim()
          .toLowerCase() || "rectangle";
      const colors = resolveGraphicColors(
        getAttr(shape, "draw", "style-name"),
        [ctx.styleContext.contentStyles, ctx.styleContext.stylesStyles],
      );
      blocks.push({
        kind: "shape",
        bounds,
        geometryType,
        fillColor: colors.fillColor,
        strokeColor: colors.strokeColor,
      });
    }
  } else if (
    ["rect", "ellipse", "circle", "line", "polygon", "polyline"].includes(
      shapeKind,
    ) &&
    bounds
  ) {
    blocks.push({ kind: "shape", bounds, geometryType: shapeKind });
  }

  return blocks;
}

export { extractShapeBlocks };
