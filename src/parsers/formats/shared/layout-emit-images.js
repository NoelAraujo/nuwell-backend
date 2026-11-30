// Emissão de imagens: estilo de máscara/rotação, agrupamento de imagens que
// se sobrepõem e bloco HTML da colagem com posicionamento absoluto + z-index.

import { PX_PER_CM, isImageFrame, overlapRatio } from "./frame-utils.js";
import { escapeCell } from "./layout-emit-text.js";

/**
 * Acima disto consideramos que os frames formam uma colagem sobreposta.
 * Baixo de propósito: numa colagem real as caixas se cruzam pouco (2-8%), mas
 * o suficiente para nenhuma grade representar o original. O frame de fundo
 * (slide inteiro) já foi removido por `prepareSlides`, então não há risco de
 * ele "colar" tudo.
 */
const OVERLAP_MIN_RATIO = 0.02;

function imageMaskStyle(mask) {
  if (mask === "circle") {
    return "border-radius:50%; aspect-ratio:1/1; object-fit:cover;";
  }
  if (mask === "rounded") {
    return "border-radius:12px; object-fit:cover;";
  }
  if (
    typeof mask === "string" &&
    (mask.startsWith("polygon(") || mask.startsWith("path("))
  ) {
    return `-webkit-clip-path:${mask}; clip-path:${mask}; object-fit:cover;`;
  }
  return "";
}

/** Rotação em graus de um bloco de imagem, ou "" quando não há. */
function imageRotationStyle(block) {
  const rotation = Number(block?.rotation) || 0;
  return rotation
    ? ` transform:rotate(${Number(rotation.toFixed(2))}deg);`
    : "";
}

/**
 * Agrupa frames de imagem que se sobrepõem (direta ou transitivamente).
 *
 * É a EXCEÇÃO ao layout de tabela: quando as imagens se cruzam, grade nenhuma
 * representa o original — a única saída é posicionar cada uma de forma absoluta,
 * com z-index pela ordem do documento.
 */
function overlappingImageGroups(frames) {
  const images = (frames || []).filter(isImageFrame);
  const parent = images.map((_, index) => index);
  const find = (index) => {
    let root = index;
    while (parent[root] !== root) root = parent[root];
    return root;
  };
  const union = (a, b) => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) parent[rootB] = rootA;
  };

  for (let i = 0; i < images.length; i += 1) {
    for (let j = i + 1; j < images.length; j += 1) {
      if (overlapRatio(images[i], images[j]) >= OVERLAP_MIN_RATIO) {
        union(i, j);
      }
    }
  }

  const buckets = new Map();
  images.forEach((frame, index) => {
    const root = find(index);
    if (!buckets.has(root)) buckets.set(root, []);
    buckets.get(root).push(frame);
  });

  return [...buckets.values()].filter((group) => group.length >= 2);
}

/**
 * Caixa que envolve um grupo de frames (união dos retângulos).
 */
function groupBounds(group) {
  const minX = Math.min(...group.map((frame) => frame.x));
  const minY = Math.min(...group.map((frame) => frame.y));
  const maxX = Math.max(...group.map((frame) => frame.x + frame.w));
  const maxY = Math.max(...group.map((frame) => frame.y + frame.h));
  return {
    x: minX,
    y: minY,
    w: Math.max(maxX - minX, 0.001),
    h: Math.max(maxY - minY, 0.001),
  };
}

/**
 * HTML com posicionamento absoluto + z-index para um grupo que se sobrepõe.
 *
 * Os percentuais são relativos à CAIXA DO GRUPO (união), não ao slide: assim o
 * bloco pode ser tratado como um frame normal na grade — a colagem fica na
 * coluna esquerda e o texto na direita, em vez de o texto ser empurrado para
 * baixo. z-index pela ordem do documento.
 */
function overlayBlockHtml(group) {
  const frames = Array.isArray(group) ? group : [];
  if (!frames.length) return "";

  const box = groupBounds(frames);
  const pct = (value, total) => Number(((value / total) * 100).toFixed(3));

  const sorted = [...frames].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const children = sorted
    .map((frame, index) => {
      const block = (frame.blocks || [])[0];
      if (!block?.text) return "";
      const name = String(block.text).split("/").pop();
      const mask = imageMaskStyle(block.mask);
      const rotation = imageRotationStyle(block);
      // A caixa é SEMPRE o frame (width% e height%): é isso que mantém o
      // círculo quadrado (a máscara tem `aspect-ratio:1/1`). Sem a altura
      // explícita, a razão intrínseca da imagem deformava o círculo, e o
      // `max-height` global do `.slide-surface img` ainda podia cortar a caixa.
      return (
        `<img src="${block.text}" alt="${escapeCell(name)}"` +
        ` style="position:absolute; left:${pct(frame.x - box.x, box.w)}%; top:${pct(frame.y - box.y, box.h)}%;` +
        ` width:${pct(frame.w, box.w)}%; height:${pct(frame.h, box.h)}%; max-height:none; object-fit:cover;` +
        ` z-index:${index + 1};${mask}${rotation}" />`
      );
    })
    .join("");

  if (!children) return "";

  // Largura = tamanho natural da colagem (px do slide) escalado pelo zoom do
  // viewer, limitada à largura da célula. Assim a colagem ENCOLHE junto com o
  // zoom (como as outras mídias), sem invadir a coluna do texto.
  const boxWidthPx = Math.max(1, Math.round(box.w * PX_PER_CM));
  //
  // `no-zoom` desliga o controlador de zoom do viewer: as crianças são
  // posicionadas em % do bloco, então o runtime não pode reescrever o `width`
  // delas. O `aspect-ratio` da união preserva a composição.
  return (
    `<div class="md-overlay no-zoom" style="position:relative;` +
    ` width:min(calc(${boxWidthPx}px * var(--slides-zoom, 1)), 100%); max-width:100%;` +
    ` aspect-ratio:${Number(box.w.toFixed(4))} / ${Number(box.h.toFixed(4))};">${children}</div>`
  );
}

/** Frame sintético que representa a colagem inteira dentro da grade. */
function overlayFrame(group) {
  const box = groupBounds(group);
  return {
    x: box.x,
    y: box.y,
    w: box.w,
    h: box.h,
    widthPx: Math.round(box.w * PX_PER_CM),
    heightPx: Math.round(box.h * PX_PER_CM),
    klass: "",
    source: "overlay",
    order: Math.min(...group.map((frame) => frame.order ?? 0)),
    blocks: [{ kind: "overlay", frames: group }],
  };
}

export {
  imageMaskStyle,
  imageRotationStyle,
  overlappingImageGroups,
  groupBounds,
  overlayBlockHtml,
  overlayFrame,
};
