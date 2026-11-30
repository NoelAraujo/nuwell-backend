// Font-size, listas, negrito e alinhamento de texto dos estilos ODF do parser ODP.
// Código movido verbatim de odp-styles.js.

import { getFirstChild, getDescendantsByLocalName } from "../pptx/xml-utils.js";
import { getAttr } from "./odp-xml.js";
import { parseFontSizeValue } from "./odp-styles-values.js";
import { findStyleEntry, buildStyleChain } from "./odp-styles-chain.js";

/**
 * Resolve o font-size (em pt) de um nome de estilo de texto/parágrafo,
 * seguindo a cadeia de herança e multiplicando percentuais encadeados.
 *
 * @param {string} styleName
 * @param {Map<string, object>[]} maps
 * @returns {number | null} Pontos (pt) ou null quando não resolvível
 */
function resolveFontSizePt(styleName, maps) {
  let scale = 1;
  let current = String(styleName || "").trim();
  const seen = new Set();

  for (let depth = 0; depth < 8 && current && !seen.has(current); depth += 1) {
    seen.add(current);
    const entry = findStyleEntry(current, maps);
    if (!entry) break;

    for (const blockName of ["text-properties", "paragraph-properties"]) {
      const block = getFirstChild(entry.node, blockName);
      if (!block) continue;
      const parsed = parseFontSizeValue(getAttr(block, "fo", "font-size"));
      if (!parsed) continue;
      if ("percent" in parsed) {
        scale *= parsed.percent / 100;
        break;
      }
      const pt = parsed.pt * scale;
      return pt > 0 && Number.isFinite(pt) ? pt : null;
    }

    current = getAttr(entry.node, "style", "parent-style-name");
  }

  return null;
}

/**
 * Estima o font-size em px de um bloco de texto ODF a partir dos estilos de
 * span/parágrafo declarados (e do estilo de texto do próprio frame), usando o
 * maior valor resolvível. Espelha `extractShapeFontSizePx` do parser PPTX.
 *
 * @param {object} param0
 * @returns {number | null}
 */
function resolveTextFontSizePx({
  styleContext,
  spanStyleNames = [],
  paragraphStyleNames = [],
  frameTextStyleName = "",
}) {
  const maps = [styleContext.contentStyles, styleContext.stylesStyles];
  const candidates = [
    ...spanStyleNames,
    ...paragraphStyleNames,
    frameTextStyleName,
  ];
  let maxPt = 0;

  for (const candidate of candidates) {
    const pt = resolveFontSizePt(candidate, maps);
    if (pt != null && pt > maxPt) maxPt = pt;
  }

  if (maxPt <= 0) return null;
  const px = Math.round(maxPt * (96 / 72));
  return Number.isFinite(px) && px > 0 ? px : null;
}

/**
 * Mapa dos `text:list-style` do documento: nome -> marcador do nível 1.
 *
 * O PowerPoint exporta listas com `style:num-format=""` (sem marcador visível)
 * e `text:bullet-char=""` — nesses casos o texto é parágrafo comum.
 *
 * @param {object} doc Documento raiz parseado
 * @returns {Map<string, "number" | "bullet" | "none">}
 */
function buildOdpListStyleMap(doc) {
  const map = new Map();
  if (!doc || typeof doc !== "object") return map;

  for (const style of getDescendantsByLocalName(doc, "list-style")) {
    if (!style || typeof style !== "object") continue;
    const name = getAttr(style, "style", "name");
    if (!name) continue;

    let marker = "none";
    const number = getFirstChild(style, "list-level-style-number");
    if (number && String(getAttr(number, "style", "num-format") || "").trim()) {
      marker = "number";
    }
    const bullet = getFirstChild(style, "list-level-style-bullet");
    if (bullet && String(getAttr(bullet, "text", "bullet-char") || "").trim()) {
      marker = "bullet";
    }
    map.set(name, marker);
  }
  return map;
}

/**
 * Resolve se um texto (parágrafo/spans) está em negrito, seguindo a cadeia de
 * `style:parent-style-name`.
 *
 * @param {{ styleContext: object, styleNames: string[] }} param0
 * @returns {boolean}
 */
function resolveTextBold({ styleContext, styleNames = [] }) {
  const maps = [styleContext.contentStyles, styleContext.stylesStyles];
  for (const name of styleNames) {
    for (const entry of buildStyleChain(name, maps)) {
      for (const blockName of ["text-properties", "paragraph-properties"]) {
        const block = getFirstChild(entry.node, blockName);
        if (!block) continue;
        const weight = String(getAttr(block, "fo", "font-weight") || "")
          .trim()
          .toLowerCase();
        if (!weight) continue;
        // O peso declarado mais próximo vence: um span "normal" dentro de
        // parágrafo negrito não é negrito.
        return (
          weight === "bold" ||
          weight === "700" ||
          weight === "800" ||
          weight === "900"
        );
      }
    }
  }
  return false;
}

/** `fo:text-align` do ODF → alinhamento canônico (LTR). */
const ALIGN_MAP = {
  start: "left",
  end: "right",
  left: "left",
  right: "right",
  center: "center",
  justify: "justify",
};

/**
 * Resolve o alinhamento horizontal (`fo:text-align`) de um parágrafo, seguindo
 * a cadeia de `style:parent-style-name`.
 *
 * É o sinal de FORMATAÇÃO usado pelo classificador de tabela de dados
 * (`shared/table-classifier.js`): coluna de medida costuma vir à direita/centro.
 *
 * @param {{ styleContext: object, styleNames?: string[] }} param0
 * @returns {"left"|"right"|"center"|"justify"|null}
 */
function resolveTextAlign({ styleContext, styleNames = [] }) {
  if (!styleContext) return null;
  const maps = [styleContext.contentStyles, styleContext.stylesStyles];
  for (const name of styleNames) {
    for (const entry of buildStyleChain(name, maps)) {
      for (const blockName of ["paragraph-properties", "text-properties"]) {
        const block = getFirstChild(entry.node, blockName);
        if (!block) continue;
        const raw = String(getAttr(block, "fo", "text-align") || "")
          .trim()
          .toLowerCase();
        if (!raw) continue;
        // O alinhamento declarado mais próximo vence.
        return ALIGN_MAP[raw] || null;
      }
    }
  }
  return null;
}

export {
  resolveFontSizePt,
  resolveTextFontSizePx,
  buildOdpListStyleMap,
  resolveTextBold,
  resolveTextAlign,
};
