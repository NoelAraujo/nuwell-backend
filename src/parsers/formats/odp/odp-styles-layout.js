// Tamanho de página, fundo e propriedades gráficas dos estilos ODF do parser ODP.
// Código movido verbatim de odp-styles.js.

import { getFirstChild, getDescendantsByLocalName } from "../pptx/xml-utils.js";
import { getAttr } from "./odp-xml.js";
import { cropRatiosFromOdpClip } from "../shared/crop-dialects.js";
import {
  parseMeasurementToCm,
  cmToPx,
  normalizeOdpColor,
  parseFoClip,
} from "./odp-styles-values.js";
import { buildStyleChain } from "./odp-styles-chain.js";

const DEFAULT_SLIDE_SIZE_CM = { widthCm: 28, heightCm: 21 };

/**
 * Resolve o tamanho da página (slide) em pixels a partir do
 * `style:page-layout` do styles.xml, casando primeiro com a master page do
 * slide (`style:master-page` → `style:page-layout-name`).
 *
 * @param {{ stylesDoc: object, masterPageName: string }} param0
 * @returns {{ cx: number, cy: number }}
 */
function resolveSlideSizePx({ stylesDoc, masterPageName }) {
  const pageLayouts = stylesDoc
    ? getDescendantsByLocalName(stylesDoc, "page-layout")
    : [];

  const readSize = (pageLayout) => {
    const props = pageLayout
      ? getFirstChild(pageLayout, "page-layout-properties")
      : null;
    if (!props) return null;
    const widthCm = parseMeasurementToCm(getAttr(props, "fo", "page-width"));
    const heightCm = parseMeasurementToCm(getAttr(props, "fo", "page-height"));
    if (widthCm == null || heightCm == null) return null;
    return {
      cx: Math.round(cmToPx(widthCm)),
      cy: Math.round(cmToPx(heightCm)),
    };
  };

  // 1) Master page exata do slide.
  const masterName = String(masterPageName || "").trim();
  if (masterName && stylesDoc) {
    const masters = getDescendantsByLocalName(stylesDoc, "master-page");
    const master = masters.find(
      (mp) => getAttr(mp, "style", "name") === masterName,
    );
    if (master) {
      const layoutName = getAttr(master, "style", "page-layout-name");
      const matched = pageLayouts.find(
        (pl) => getAttr(pl, "style", "name") === layoutName,
      );
      if (matched) {
        const size = readSize(matched);
        if (size) return size;
      }
    }
  }

  // 2) Primeiro page-layout com dimensões declaradas.
  for (const pageLayout of pageLayouts) {
    const size = readSize(pageLayout);
    if (size) return size;
  }

  return {
    cx: Math.round(cmToPx(DEFAULT_SLIDE_SIZE_CM.widthCm)),
    cy: Math.round(cmToPx(DEFAULT_SLIDE_SIZE_CM.heightCm)),
  };
}

/**
 * Resolve a cor de fundo do slide seguindo a precedência ODF:
 * 1. estilo drawing-page do próprio slide (content.xml automatic-styles)
 * 2. estilo drawing-page da master page (styles.xml, via `draw:style-name`)
 *
 * Suporta `fo:background-color` e `draw:fill="solid"` + `draw:fill-color`.
 *
 * @param {object} param0
 * @param {Map<string, object>} param0.contentStyles
 * @param {Map<string, object>} param0.stylesStyles
 * @param {object} [param0.stylesDoc] Documento styles.xml (para master pages)
 * @param {string} [param0.drawStyleName] style:name drawing-page do slide
 * @param {string} [param0.masterPageName] Nome da master page do slide
 * @returns {string} Hex (#rrggbb) ou string vazia
 */
function resolveDrawingPageBackground({
  contentStyles,
  stylesStyles,
  stylesDoc,
  drawStyleName,
  masterPageName,
}) {
  const maps = [contentStyles, stylesStyles];

  const readBackground = (drawingStyleName) => {
    const chain = buildStyleChain(drawingStyleName, maps, "drawing-page");
    for (const entry of chain) {
      const props = getFirstChild(entry.node, "drawing-page-properties");
      if (!props) continue;
      const foBg = normalizeOdpColor(getAttr(props, "fo", "background-color"));
      if (foBg) return foBg;
      const fill = String(getAttr(props, "draw", "fill") || "").toLowerCase();
      if (fill === "solid" || fill === "color") {
        const fillColor = normalizeOdpColor(
          getAttr(props, "draw", "fill-color"),
        );
        if (fillColor) return fillColor;
      }
    }
    return "";
  };

  const fromSlide = readBackground(drawStyleName);
  if (fromSlide) return fromSlide;

  const masterName = String(masterPageName || "").trim();
  if (masterName && stylesDoc) {
    const masters = getDescendantsByLocalName(stylesDoc, "master-page");
    const master = masters.find(
      (mp) => getAttr(mp, "style", "name") === masterName,
    );
    if (master) {
      const masterDrawStyle = getAttr(master, "draw", "style-name");
      const fromMaster = readBackground(masterDrawStyle);
      if (fromMaster) return fromMaster;
    }
  }

  return "";
}

/**
 * Resolve cores de preenchimento/contorno de uma forma (família "graphic"):
 * `draw:fill-color` (com `draw:fill` conhecido) e `svg:stroke-color`.
 *
 * @param {string} styleName
 * @param {Map<string, object>[]} maps
 * @returns {{ fillColor: string, strokeColor: string }}
 */
function resolveGraphicColors(styleName, maps) {
  const chain = buildStyleChain(styleName, maps, "graphic");
  let fillColor = "";
  let strokeColor = "";

  for (const entry of chain) {
    const props = getFirstChild(entry.node, "graphic-properties");
    if (!props) continue;

    if (!fillColor) {
      const fill = String(getAttr(props, "draw", "fill") || "").toLowerCase();
      if (fill === "solid" || fill === "color" || fill === "gradient") {
        fillColor = normalizeOdpColor(getAttr(props, "draw", "fill-color"));
      } else {
        fillColor = normalizeOdpColor(getAttr(props, "fo", "background-color"));
      }
    }

    if (!strokeColor) {
      strokeColor = normalizeOdpColor(getAttr(props, "svg", "stroke-color"));
    }

    if (fillColor && strokeColor) break;
  }

  return { fillColor, strokeColor };
}

/**
 * Resolve o atributo `fo:clip` de uma forma (família "graphic") na cadeia de estilos.
 *
 * @param {string} styleName
 * @param {Map<string, object>[]} maps
 * @returns {{ topCm: number, rightCm: number, bottomCm: number, leftCm: number } | null}
 */
function resolveGraphicClip(styleName, maps) {
  const chain = buildStyleChain(styleName, maps, "graphic");
  for (const entry of chain) {
    const props = getFirstChild(entry.node, "graphic-properties");
    if (!props) continue;
    const clipAttr = getAttr(props, "fo", "clip");
    if (clipAttr) {
      const parsed = parseFoClip(clipAttr);
      if (parsed) return parsed;
    }
  }
  return null;
}

/**
 * Calcula os ratios de corte para a imagem a partir do fo:clip e dimensões reais da imagem.
 * Valores negativos (preenchimento) são preservados; ver `normalizeCropRatios`.
 * No ODF/LibreOffice, as medidas de fo:clip em cm correspondem a pixels na resolução de 96 DPI.
 *
 * @param {object} params
 * @param {{ topCm: number, rightCm: number, bottomCm: number, leftCm: number }} params.clip
 * @param {number} params.rawWidthPx Largura em pixels do buffer da imagem
 * @param {number} params.rawHeightPx Altura em pixels do buffer da imagem
 * @returns {{ leftRatio: number, topRatio: number, rightRatio: number, bottomRatio: number } | null}
 */
function calculateOdpCropRatios({ clip, rawWidthPx, rawHeightPx }) {
  // A aritmética do dialeto (cm → px, sinal, clamps) vive em
  // `crop-dialects.js` — esta função fica apenas como façade para o nome
  // exportado por compatibilidade.
  return cropRatiosFromOdpClip({ clip, rawWidthPx, rawHeightPx });
}

export {
  resolveSlideSizePx,
  resolveDrawingPageBackground,
  resolveGraphicColors,
  resolveGraphicClip,
  calculateOdpCropRatios,
};
