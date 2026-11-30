// Utilitários puros de frame: nada de heurística de classificação nem de
// renderização — só geometria e predicados sobre blocos. Esses helpers são a
// base usada por preparação (`layout-prepare.js`), segmentação/classificação
// (`layout-engine.js`) e emissão (`layout-emit.js`), então ficam isolados para
// evitar ciclos entre os módulos.
//
// `PX_PER_CM` (96dpi → cm) mora aqui porque a conversão de bounds para cm é
// parte do contrato de frame utilities; o resto do motor continua convertendo
// para cm no mesmo ponto (invariante do cartão BE-03).

const PX_PER_CM = 96 / 2.54;

/** Borda direita do frame em cm (= `f.x + f.w`). */
function frameRight(f) {
  return f.x + f.w;
}

/** Borda inferior do frame em cm (= `f.y + f.h`). */
function frameBottom(f) {
  return f.y + f.h;
}

/** Concatenação do texto (para/itens) de um frame, sem imagens. */
function frameText(frame) {
  return (frame.blocks || [])
    .filter((b) => b.kind !== "image")
    .map((b) => b.text || "")
    .join(" ")
    .trim();
}

/** Maior `sizePx` dos blocos não-imagem do frame (0 quando vazio). */
function frameSize(frame) {
  const sizes = (frame.blocks || [])
    .filter((b) => b.kind !== "image" && Number(b.sizePx) > 0)
    .map((b) => Number(b.sizePx));
  return sizes.length ? Math.max(...sizes) : 0;
}

function words(text) {
  return String(text || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

/** Sobreposição horizontal > 50% da menor largura (mesma coluna). */
function sameColumn(a, b) {
  const overlap = Math.min(frameRight(a), frameRight(b)) - Math.max(a.x, b.x);
  return overlap > 0.5 * Math.min(a.w, b.w);
}

function median(values) {
  if (!values.length) return 0;
  const ordered = [...values].sort((a, b) => a - b);
  const mid = Math.floor(ordered.length / 2);
  return ordered.length % 2
    ? ordered[mid]
    : (ordered[mid - 1] + ordered[mid]) / 2;
}

/** Mediana das alturas dos frames (cm). */
function medianHeight(frames) {
  return median(frames.map((f) => f.h));
}

/** Tamanho de fonte mais comum (arredondado) entre os frames. */
function dominantSize(frames) {
  const counts = new Map();
  for (const frame of frames) {
    const size = Math.round(frameSize(frame));
    if (size <= 0) continue;
    counts.set(size, (counts.get(size) || 0) + 1);
  }
  let best = 0;
  let bestCount = -1;
  for (const [size, count] of [...counts.entries()].sort(
    (a, b) => a[0] - b[0],
  )) {
    if (count > bestCount) {
      best = size;
      bestCount = count;
    }
  }
  return best;
}

/** Verdadeiro para frames compostos SÓ por blocos de imagem. */
function isImageFrame(frame) {
  const blocks = frame?.blocks || [];
  return blocks.length > 0 && blocks.every((block) => block.kind === "image");
}

/**
 * Fração do menor frame coberta pela interseção dos dois (0 = não se cruzam).
 * Só conta sobreposição "de verdade": encostar 1px não é colagem.
 */
function overlapRatio(a, b) {
  const ix = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const iy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (ix <= 0 || iy <= 0) return 0;
  const smaller = Math.min(a.w * a.h, b.w * b.h);
  return smaller > 0 ? (ix * iy) / smaller : 0;
}

/** Rótulo é uma linha curta em negrito (multilinha é conteúdo, não par). */
function isLabelBlock(block) {
  if (block.kind !== "para" || !block.bold) return false;
  if (/\r?\n/.test(String(block.text || ""))) return false;
  const count = words(block.text).length;
  return count > 0 && count <= 6;
}

/** Descrição é uma linha sem negrito com >= 3 palavras. */
function isDescriptionBlock(block) {
  if (block.kind !== "para" || block.bold) return false;
  if (/\r?\n/.test(String(block.text || ""))) return false;
  return words(block.text).length >= 3;
}

/** Frame com 1 bloco que é rótulo em negrito curto. */
function frameIsBoldLabel(frame) {
  const blocks = (frame.blocks || []).filter((b) => b.kind !== "image");
  if (blocks.length !== 1) return false;
  return isLabelBlock(blocks[0]);
}

/** Frame com 1 bloco que é descrição (parágrafo sem negrito). */
function frameIsDescription(frame) {
  const blocks = (frame.blocks || []).filter((b) => b.kind !== "image");
  if (blocks.length !== 1) return false;
  return isDescriptionBlock(blocks[0]);
}

/**
 * Frames folha contidos em um nó do layout (recursivo).
 */
function nodeFrames(node) {
  if (node.kind === "leaf") return [...(node.frames || [])];
  if (node.kind === "grid") {
    return (node.bands || []).flatMap((band) => band.flatMap((cell) => cell));
  }
  return (node.children || []).flatMap(nodeFrames);
}

export {
  PX_PER_CM,
  frameRight,
  frameBottom,
  frameText,
  frameSize,
  frameIsBoldLabel,
  frameIsDescription,
  words,
  sameColumn,
  median,
  medianHeight,
  dominantSize,
  isImageFrame,
  overlapRatio,
  isLabelBlock,
  isDescriptionBlock,
  nodeFrames,
};
