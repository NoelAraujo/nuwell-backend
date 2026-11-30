// Geometria do ODP: bounds de frame, rotação, máscara de shape e frames do
// motor de layout. Código movido verbatim de odp-parser.js.

import { getFirstChild } from "../pptx/xml-utils.js";
import { getAttr } from "./odp-xml.js";
import { parseMeasurementToCm, cmToPx } from "./odp-styles.js";

/**
 * Calcula a bounding box resultante (x, y, w, h em cm) de draw:transform="rotate(...) translate(...)".
 */
function parseOdpTransformBounds(transformStr, widthCm = 0, heightCm = 0) {
  if (!transformStr) return null;
  let tx = 0;
  let ty = 0;
  let rot = 0;

  const transMatch = transformStr.match(
    /translate\s*\(\s*([^,\s)]+)(?:[\s,]+([^,\s)]+))?\s*\)/,
  );
  if (transMatch) {
    tx = parseMeasurementToCm(transMatch[1]) || 0;
    ty = parseMeasurementToCm(transMatch[2]) || 0;
  }

  const rotMatch = transformStr.match(/rotate\s*\(\s*([^)]+)\s*\)/);
  if (rotMatch) {
    rot = parseFloat(rotMatch[1]) || 0;
  }

  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const w = Number(widthCm) || 0;
  const h = Number(heightCm) || 0;
  const corners = [
    [0, 0],
    [w, 0],
    [w, h],
    [0, h],
  ];
  const transformed = corners.map(([px, py]) => {
    // Espaço SVG com Y apontando para baixo (rotação horária cartesianamente invertida)
    const xRot = px * cos + py * sin;
    const yRot = -px * sin + py * cos;
    return [xRot + tx, yRot + ty];
  });
  const xs = transformed.map((p) => p[0]);
  const ys = transformed.map((p) => p[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);

  // `draw:transform` grava o ângulo em RADIANOS; convertemos para GRAUS para o
  // motor de layout escrever `transform: rotate(Ndeg)`.
  const rotationDeg = (rot * 180) / Math.PI;

  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
    rotation: rotationDeg,
  };
}

/**
 * Lê os atributos SVG de posição/tamanho de um shape e converte para pixels.
 * Suporta atributos svg:x/y e transformações draw:transform="rotate(...) translate(...)".
 *
 * @param {object} node
 * @returns {{ x: number, y: number, cx: number, cy: number, centerX: number, centerY: number, right: number, bottom: number, rotation?: number } | null}
 */
function extractFrameBoundsPx(node) {
  let x = parseMeasurementToCm(getAttr(node, "svg", "x"));
  let y = parseMeasurementToCm(getAttr(node, "svg", "y"));
  let width = parseMeasurementToCm(getAttr(node, "svg", "width"));
  let height = parseMeasurementToCm(getAttr(node, "svg", "height"));
  let rotation = 0;

  const transform = getAttr(node, "draw", "transform");
  if (transform && (x == null || y == null)) {
    const tBounds = parseOdpTransformBounds(transform, width, height);
    if (tBounds) {
      x = tBounds.x;
      y = tBounds.y;
      if (width == null || width === 0) width = tBounds.width;
      if (height == null || height === 0) height = tBounds.height;
      rotation = tBounds.rotation || 0;
    }
  }

  if ([x, y, width, height].some((value) => value == null)) return null;

  return {
    x: Math.round(cmToPx(x)),
    y: Math.round(cmToPx(y)),
    cx: Math.round(cmToPx(width)),
    cy: Math.round(cmToPx(height)),
    centerX: Math.round(cmToPx(x + width / 2)),
    centerY: Math.round(cmToPx(y + height / 2)),
    right: Math.round(cmToPx(x + width)),
    bottom: Math.round(cmToPx(y + height)),
    rotation,
  };
}

/**
 * Identifica se uma forma ODP representa uma máscara (círculo/elipse ou cantos arredondados).
 *
 * @param {object} shape
 * @returns {"circle" | "rounded" | null}
 */
function extractOdpShapeMask(shape) {
  if (!shape || typeof shape !== "object") return null;
  const tag = String(shape["#name"] || shape.name || "")
    .replace(/^.*:/, "")
    .toLowerCase();
  if (tag === "circle" || tag === "ellipse") return "circle";
  const geom = getFirstChild(shape, "enhanced-geometry");
  if (geom) {
    const type = String(
      geom["@_draw:type"] || geom["@_type"] || "",
    ).toLowerCase();
    if (type === "ellipse" || type === "circle") return "circle";
    if (type.includes("round")) return "rounded";
  }
  return null;
}

/**
 * Constrói os frames do slide para o motor de layout (unidades em px, 96dpi).
 *
 * @param {object[]} blocks Blocos extraídos dos shapes
 * @returns {object[]}
 */
function buildLayoutFrames(blocks) {
  const frames = [];
  for (const block of blocks) {
    if (!block.bounds) continue;
    const { x, y, cx, cy } = block.bounds;
    const base = {
      x,
      y,
      w: cx,
      h: cy,
      klass: block.className || "",
      source: block.kind,
      blocks: [],
    };

    if (block.kind === "text") {
      const rich =
        Array.isArray(block.textBlocks) && block.textBlocks.length
          ? block.textBlocks
          : (block.lines || []).map((text) => ({
              kind: "para",
              text,
              level: 0,
              bold: false,
              numbered: false,
            }));
      if (!rich.length) continue;
      base.blocks = rich
        .filter((item) => String(item.text || "").trim())
        .map((item) => ({
          kind: item.kind === "item" ? "item" : "para",
          text: item.text,
          level: Number(item.level) || 0,
          bold: !!item.bold,
          ...(item.richText ? { richText: item.richText } : {}),
          numbered: !!item.numbered,
          sizePx: Number(block.fontSizePx) || 0,
        }));
      if (!base.blocks.length) continue;
    } else if (block.kind === "math") {
      base.blocks = [{ kind: "math", latex: block.latex }];
    } else if (block.kind === "image") {
      base.blocks = [
        {
          kind: "image",
          text: block.path,
          widthPx: block.bounds?.cx,
          heightPx: block.bounds?.cy,
          aspectRatio:
            block.bounds?.cx && block.bounds?.cy
              ? block.bounds.cx / block.bounds.cy
              : undefined,
          crop: block.crop,
          mask: block.mask,
          rotation: Number(block.bounds?.rotation) || 0,
        },
      ];
    } else if (block.kind === "table") {
      base.blocks = [
        {
          kind: "table",
          rows: block.rows || [],
          // Preserva o alinhamento por coluna (sinal de formatação do
          // classificador de tabela de dados) ao normalizar o frame.
          columnAlignments: block.columnAlignments,
        },
      ];
    } else {
      continue; // formas geométricas não têm conteúdo textual
    }

    frames.push(base);
  }

  // Ordem de desenho (documento): maior = por cima. Usada pelo bloco de
  // sobreposição (z-index) quando as imagens se cruzam.
  frames.forEach((frame, index) => {
    frame.order = index;
  });

  return frames;
}

export { extractFrameBoundsPx, extractOdpShapeMask, buildLayoutFrames };
