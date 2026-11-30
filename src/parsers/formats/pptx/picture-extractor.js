// Extração de imagens usadas como PREENCHIMENTO de forma (`p:sp` >
// `a:spPr` > `a:blipFill` > `a:blip`).
//
// É assim que o Canva exporta as fotos (só `p:pic` não basta) e, muitas vezes,
// a forma está dentro de um `p:grpSp` com transform próprio — as coordenadas do
// shape são relativas ao grupo (`a:chOff`/`a:chExt`) e precisam ser compostas
// com o transform do grupo pai.
//
// Ficam de fora:
//   - blips SVG (`asvg:svgBlip`) — decoração vetorial do template;
//   - blips com `a:alphaModFix` — transparência = marca d'água;
//   - shapes com texto — caixa de texto com preenchimento não é figura.
import {
  localName,
  getFirstChild,
  getChildren,
  getDescendantsByLocalName,
} from "./xml-utils.js";
import { extractNodeBounds } from "./color-resolver.js";
import { cropRatiosFromPptxSrcRect } from "../shared/crop-dialects.js";

const IDENTITY = (rect) => rect;

function groupTransform(grpSp) {
  const grpSpPr = getFirstChild(grpSp, "grpSpPr");
  const xfrm = grpSpPr ? getFirstChild(grpSpPr, "xfrm") : null;
  if (!xfrm) return IDENTITY;

  const off = getFirstChild(xfrm, "off");
  const ext = getFirstChild(xfrm, "ext");
  const chOff = getFirstChild(xfrm, "chOff");
  const chExt = getFirstChild(xfrm, "chExt");
  if (!off || !ext || !chOff || !chExt) return IDENTITY;

  const ox = Number(off["@_x"]);
  const oy = Number(off["@_y"]);
  const cx = Number(ext["@_cx"]);
  const cy = Number(ext["@_cy"]);
  const cox = Number(chOff["@_x"]);
  const coy = Number(chOff["@_y"]);
  const ccx = Number(chExt["@_cx"]);
  const ccy = Number(chExt["@_cy"]);
  if (![ox, oy, cx, cy, cox, coy, ccx, ccy].every(Number.isFinite)) {
    return IDENTITY;
  }
  if (ccx === 0 || ccy === 0) return IDENTITY;

  const sx = cx / ccx;
  const sy = cy / ccy;
  return (rect) => ({
    x: ox + (rect.x - cox) * sx,
    y: oy + (rect.y - coy) * sy,
    w: rect.w * sx,
    h: rect.h * sy,
  });
}

function compose(outer, inner) {
  return (rect) => outer(inner(rect));
}

/**
 * Detecta texto não vazio num shape.
 *
 * O fast-xml-parser colapsa `<a:t>texto</a:t>` sem atributos em string pura,
 * então `getDescendantsByLocalName` (que só devolve objetos) não serve.
 */
function hasText(shape) {
  const txBody = getFirstChild(shape, "txBody");
  if (!txBody) return false;

  const walk = (node) => {
    if (node === undefined || node === null) return false;
    if (typeof node === "string") return node.trim().length > 0;
    if (typeof node !== "object") return false;
    for (const [key, value] of Object.entries(node)) {
      if (String(key).startsWith("@_")) continue;
      if (localName(key) === "t") {
        const text =
          typeof value === "string" ? value : String(value?.["#text"] || "");
        if (text.trim()) return true;
        continue;
      }
      for (const entry of Array.isArray(value) ? value : [value]) {
        if (walk(entry)) return true;
      }
    }
    return false;
  };

  return walk(txBody);
}

function blipIsDecorative(blip) {
  if (!blip) return true;
  if (getDescendantsByLocalName(blip, "svgBlip").length) return true;
  if (getDescendantsByLocalName(blip, "alphaModFix").length) return true;
  return false;
}

function walk(node, transform, out) {
  if (!node || typeof node !== "object") return;

  for (const [key, value] of Object.entries(node)) {
    if (String(key).startsWith("@_")) continue;
    const tag = localName(key);
    const entries = Array.isArray(value) ? value : [value];

    if (tag === "grpSp") {
      for (const group of entries) {
        if (!group || typeof group !== "object") continue;
        walk(group, compose(transform, groupTransform(group)), out);
      }
      continue;
    }

    if (tag === "sp") {
      for (const shape of entries) {
        if (!shape || typeof shape !== "object") continue;
        if (hasText(shape)) continue;

        const spPr = getFirstChild(shape, "spPr");
        const blipFill = spPr ? getFirstChild(spPr, "blipFill") : null;
        const blip = blipFill ? getFirstChild(blipFill, "blip") : null;
        if (!blip || blipIsDecorative(blip)) continue;

        const relId = String(blip["@_r:embed"] || "").trim();
        if (!relId) continue;

        const bounds = extractNodeBounds(shape);
        if (!bounds) continue;
        const rect = transform({
          x: bounds.x,
          y: bounds.y,
          w: bounds.cx,
          h: bounds.cy,
        });
        if (!(rect.w > 0) || !(rect.h > 0)) continue;

        const crop = extractSrcRect(blipFill);
        const mask = extractShapeMask(spPr);
        out.push({
          relId,
          bounds: {
            x: rect.x,
            y: rect.y,
            cx: rect.w,
            cy: rect.h,
            centerX: rect.x + rect.w / 2,
            centerY: rect.y + rect.h / 2,
            right: rect.x + rect.w,
            bottom: rect.y + rect.h,
          },
          crop,
          mask,
        });
      }
      continue;
    }
  }
}

/**
 * Coleta as imagens de preenchimento de forma de um slide, já com a geometria
 * composta pelos transforms dos grupos.
 *
 * @param {object} spTree Nó `p:spTree` do slide
 * @returns {Array<{ relId: string, bounds: object, crop?: object, mask?: string }>}
 */
export function collectShapeFillPictures(spTree) {
  const out = [];
  if (!spTree || typeof spTree !== "object") return out;
  walk(spTree, IDENTITY, out);
  return out;
}

export function extractSrcRect(blipFillNode) {
  if (!blipFillNode) return null;
  const srcRect = getFirstChild(blipFillNode, "srcRect");
  if (!srcRect) return null;
  // A aritmética do dialeto (unidades, sinal, clamps) vive em
  // `crop-dialects.js` — aqui só localizamos o nodo e delegamos.
  return cropRatiosFromPptxSrcRect(srcRect);
}

/**
 * Amostra uma curva de Bézier cúbica entre p0 e p3 em N passos.
 *
 * @param {{x: number, y: number}} p0 Ponto inicial
 * @param {{x: number, y: number}} p1 Ponto de controle 1
 * @param {{x: number, y: number}} p2 Ponto de controle 2
 * @param {{x: number, y: number}} p3 Ponto final
 * @param {number} steps Número de passos
 * @returns {Array<{x: number, y: number}>}
 */
function sampleCubicBezier(p0, p1, p2, p3, steps = 4) {
  const pts = [];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    const x =
      u * u * u * p0.x +
      3 * u * u * t * p1.x +
      3 * u * t * t * p2.x +
      t * t * t * p3.x;
    const y =
      u * u * u * p0.y +
      3 * u * u * t * p1.y +
      3 * u * t * t * p2.y +
      t * t * t * p3.y;
    pts.push({
      x: Math.round(x * 10) / 10,
      y: Math.round(y * 10) / 10,
    });
  }
  return pts;
}

const PRESET_SHAPE_POLYGONS = {
  triangle: "polygon(50% 0%, 0% 100%, 100% 100%)",
  rttriangle: "polygon(0% 0%, 100% 100%, 0% 100%)",
  diamond: "polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)",
  parallelogram: "polygon(25% 0%, 100% 0%, 75% 100%, 0% 100%)",
  trapezoid: "polygon(20% 0%, 80% 0%, 100% 100%, 0% 100%)",
  pentagon: "polygon(50% 0%, 100% 38%, 82% 100%, 18% 100%, 0% 38%)",
  hexagon: "polygon(25% 0%, 75% 0%, 100% 50%, 75% 100%, 25% 100%, 0% 50%)",
  octagon:
    "polygon(30% 0%, 70% 0%, 100% 30%, 100% 70%, 70% 100%, 30% 100%, 0% 70%, 0% 30%)",
  star4:
    "polygon(50% 0%, 65% 35%, 100% 50%, 65% 65%, 50% 100%, 35% 65%, 0% 50%, 35% 35%)",
  star5:
    "polygon(50% 0%, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%)",
  star6:
    "polygon(50% 0%, 65% 25%, 93% 25%, 79% 50%, 93% 75%, 65% 75%, 50% 100%, 35% 75%, 7% 75%, 21% 50%, 7% 25%, 35% 25%)",
};

/**
 * Converte um caminho vetorial livre DrawingML (`a:path`) em coordenadas CSS de recorte.
 * Suporta polígonos de N lados (triângulos, hexágonos, estrelas, etc.) e caminhos com curvas de Bézier.
 *
 * @param {object} pathNode Nó `a:path`
 * @returns {"circle" | string | null} Retorna "circle", "polygon(...)" ou null se for retângulo padrão
 */
export function parsePathToPolygon(pathNode) {
  if (!pathNode || typeof pathNode !== "object") return null;

  const w = Number(pathNode["@_w"]);
  const h = Number(pathNode["@_h"]);
  if (!w || !h || w <= 0 || h <= 0) return null;

  const moveNode = getFirstChild(pathNode, "moveTo");
  const movePt = moveNode ? getFirstChild(moveNode, "pt") : null;
  const startPt = movePt
    ? {
        x: Math.round(((Number(movePt["@_x"]) || 0) / w) * 1000) / 10,
        y: Math.round(((Number(movePt["@_y"]) || 0) / h) * 1000) / 10,
      }
    : null;

  const lnNodes = getChildren(pathNode, "lnTo");
  const cubicNodes = getChildren(pathNode, "cubicBezTo");

  // Círculo ou elipse vetorial aproximado por exatamente 4 curvas de Bézier cúbicas (padrão Canva)
  if (cubicNodes.length === 4 && lnNodes.length === 0) {
    return "circle";
  }

  const vertices = [];
  let currentPt = startPt || { x: 0, y: 0 };
  if (startPt) vertices.push(startPt);

  // Extrai vértices retos de lnTo
  for (const ln of lnNodes) {
    const pt = getFirstChild(ln, "pt");
    if (pt) {
      const v = {
        x: Math.round(((Number(pt["@_x"]) || 0) / w) * 1000) / 10,
        y: Math.round(((Number(pt["@_y"]) || 0) / h) * 1000) / 10,
      };
      vertices.push(v);
      currentPt = v;
    }
  }

  // Extrai vértices curvos de cubicBezTo se existirem
  for (const cb of cubicNodes) {
    const pts = getChildren(cb, "pt");
    if (pts.length >= 3) {
      const p1 = {
        x: ((Number(pts[0]["@_x"]) || 0) / w) * 100,
        y: ((Number(pts[0]["@_y"]) || 0) / h) * 100,
      };
      const p2 = {
        x: ((Number(pts[1]["@_x"]) || 0) / w) * 100,
        y: ((Number(pts[1]["@_y"]) || 0) / h) * 100,
      };
      const p3 = {
        x: ((Number(pts[2]["@_x"]) || 0) / w) * 100,
        y: ((Number(pts[2]["@_y"]) || 0) / h) * 100,
      };
      const sampled = sampleCubicBezier(currentPt, p1, p2, p3, 4);
      vertices.push(...sampled);
      if (sampled.length > 0) {
        currentPt = sampled[sampled.length - 1];
      }
    }
  }

  // Se os pontos formam o retângulo padrão de 4 cantos (0% a 100%), não é uma máscara especial
  if (vertices.length <= 5 && lnNodes.length > 0 && cubicNodes.length === 0) {
    const isFullRect = vertices.every(
      (v) => (v.x === 0 || v.x === 100) && (v.y === 0 || v.y === 100),
    );
    const has00 = vertices.some((v) => v.x === 0 && v.y === 0);
    const has100100 = vertices.some((v) => v.x === 100 && v.y === 100);
    if (isFullRect && has00 && has100100) {
      return null;
    }
  }

  if (vertices.length >= 3) {
    return `polygon(${vertices.map((v) => `${v.x}% ${v.y}%`).join(", ")})`;
  }

  return null;
}

/**
 * Identifica se a forma possui uma geometria de máscara/corte.
 *
 * @param {object} spPr Nó `a:spPr` ou `p:spPr`
 * @returns {"circle" | "rounded" | string | null}
 */
export function extractShapeMask(spPr) {
  if (!spPr || typeof spPr !== "object") return null;

  const prstGeom = getFirstChild(spPr, "prstGeom");
  if (prstGeom) {
    const prst = String(prstGeom["@_prst"] || "")
      .trim()
      .toLowerCase();
    if (prst === "ellipse" || prst === "circle") return "circle";
    if (prst.includes("roundrect") || prst.includes("round")) return "rounded";
    if (PRESET_SHAPE_POLYGONS[prst]) return PRESET_SHAPE_POLYGONS[prst];
  }

  const custGeom = getFirstChild(spPr, "custGeom");
  if (custGeom) {
    const pathLst = getFirstChild(custGeom, "pathLst");
    const pathNode = pathLst ? getFirstChild(pathLst, "path") : null;
    if (pathNode) {
      const polygon = parsePathToPolygon(pathNode);
      if (polygon) return polygon;
    }
  }

  return null;
}

export { groupTransform };
