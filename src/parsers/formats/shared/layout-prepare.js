// Preparação dos slides antes da segmentação geométrica.
//
// Quatro passos, todos puros (não mutam entrada):
//   1. detectar decoração do template (assets repetidos em metade+ dos slides);
//   2. detectar chrome (frases curtas repetidas, globais ou na mesma faixa y);
//   3. extrair imagens de fundo (cobertam >= 88% do slide) — vão para
//      `slide.backgroundImages` e NÃO são renderizadas (decisão de produto);
//   4. descartar imagens que são preview de tabela;
//   5. fundir pares rótulo (negrito curto) + descrição na mesma coluna quando
//      há padrão repetido (>= 2 rótulos do mesmo tamanho no slide).
//
// Heurísticas mantidas sem reescrita: mesma forma, mesmas constantes.

import {
  frameBottom,
  frameIsBoldLabel,
  frameIsDescription,
  frameRight,
  frameSize,
  frameText,
  isImageFrame,
  overlapRatio,
  sameColumn,
  words,
} from "./frame-utils.js";

const MIN_REPEAT_SLIDES = 3;
const CHROME_MAX_WORDS = 5;

/** Assets repetidos em >= metade dos slides = textura/moldura do template. */
function decorationAssets(slides) {
  const freq = new Map();
  for (const slide of slides) {
    const names = new Set();
    for (const frame of slide.frames || []) {
      for (const block of frame.blocks || []) {
        if (block.kind === "image" && block.text) {
          const raw = String(block.text || "");
          const base = raw.replace(/_crop_[0-9_]+(?=\.[a-z0-9]+$)/i, "");
          names.add(raw);
          if (base !== raw) names.add(base);
        }
      }
    }
    for (const name of names) freq.set(name, (freq.get(name) || 0) + 1);
  }
  const limit = Math.max(MIN_REPEAT_SLIDES, Math.ceil(slides.length / 2));
  return new Set(
    [...freq.entries()]
      .filter(([, count]) => count >= limit)
      .map(([name]) => name),
  );
}

/**
 * Chrome do template: frase curta repetida em >= metade dos slides OU repetida
 * na MESMA faixa y em >= 3 slides (rodapé que também é conteúdo em outra
 * posição continua preservado).
 */
function chromeKeys(slides) {
  const byText = new Map();
  const byPlace = new Map();
  for (const slide of slides) {
    const texts = new Set();
    const places = new Set();
    for (const frame of slide.frames || []) {
      const text = frameText(frame);
      if (!text || words(text).length > CHROME_MAX_WORDS) continue;
      texts.add(text);
      places.add(`${text}\u0000${Math.round(frame.y)}`);
    }
    for (const text of texts) byText.set(text, (byText.get(text) || 0) + 1);
    for (const place of places)
      byPlace.set(place, (byPlace.get(place) || 0) + 1);
  }
  const limit = Math.max(MIN_REPEAT_SLIDES, Math.ceil(slides.length / 2));
  return {
    global: new Set(
      [...byText.entries()]
        .filter(([, count]) => count >= limit)
        .map(([text]) => text),
    ),
    placed: new Set(
      [...byPlace.entries()]
        .filter(([, count]) => count >= MIN_REPEAT_SLIDES)
        .map(([place]) => place),
    ),
  };
}

/**
 * Detecta se uma figura cobre quase todo o slide (imagem de fundo/background).
 * Imagens de background cobrem >= 88% da largura e altura a partir da origem.
 */
function isSlideBackgroundImage(frame, slide) {
  if (!frame?.blocks || frame.blocks.length !== 1) return false;
  if (frame.blocks[0].kind !== "image") return false;
  const slideW = Number(slide?.widthPx) || 0;
  const slideH = Number(slide?.heightPx) || 0;
  if (slideW <= 0 || slideH <= 0) return false;

  const fw = Number(frame.widthPx || frame.w) || 0;
  const fh = Number(frame.heightPx || frame.h) || 0;
  const fx = Number(frame.x) || 0;
  const fy = Number(frame.y) || 0;

  return (
    fx <= slideW * 0.06 &&
    fy <= slideH * 0.06 &&
    fw >= slideW * 0.88 &&
    fh >= slideH * 0.88
  );
}

/**
 * Descarta a imagem que é apenas o PREVIEW de uma tabela.
 *
 * Alguns exports (LibreOffice/ODP) gravam a tabela como `table:table` E também
 * uma imagem renderizada dela, no mesmo lugar. O parser extrai as duas, e o
 * slide mostrava a tabela duas vezes: a imagem em cima e a tabela de dados
 * embaixo. A tabela real é a boa; a imagem é ruído.
 */
function dropTablePreviewImages(frames) {
  const list = Array.isArray(frames) ? frames : [];
  const tableFrames = list.filter((frame) =>
    (frame.blocks || []).some((block) => block.kind === "table"),
  );
  if (!tableFrames.length) return list;

  return list.filter((frame) => {
    if (!isImageFrame(frame)) return true;
    // A imagem que cobre (ou é coberta por) a tabela é o preview dela.
    return !tableFrames.some((table) => overlapRatio(frame, table) >= 0.5);
  });
}

function pairCompatible(label, description) {
  const gap = description.y - frameBottom(label);
  if (gap < -0.5 || gap > Math.max(0.8, 0.9 * label.h)) return false;
  const labelSize = frameSize(label);
  const descSize = frameSize(description);
  if (labelSize && descSize && labelSize > 1.25 * descSize) return false;
  const maxW = Math.max(label.w, description.w);
  const minW = Math.max(1e-6, Math.min(label.w, description.w));
  if (maxW / minW > 1.4) return false;
  return true;
}

/**
 * Funde rótulo (negrito curto) + descrição logo abaixo na mesma coluna.
 * Só quando há **padrão repetido** (2+ rótulos do mesmo tamanho no slide):
 * export do Canva marca negrito de formas inconsistentes.
 */
function mergeLabelPairs(slide) {
  const frames = slide.frames || [];
  const sizes = new Map();
  for (const frame of frames) {
    if (!frameIsBoldLabel(frame)) continue;
    const size = Math.round(frameSize(frame));
    sizes.set(size, (sizes.get(size) || 0) + 1);
  }
  const repeated = new Set(
    [...sizes.entries()]
      .filter(([, count]) => count >= 2)
      .map(([size]) => size),
  );

  const used = new Set();
  const merged = [];
  const ordered = [...frames].sort((a, b) => a.y - b.y);
  for (const frame of ordered) {
    if (used.has(frame)) continue;
    const size = Math.round(frameSize(frame));
    if (frameIsBoldLabel(frame) && repeated.has(size)) {
      const below = frames
        .filter(
          (other) =>
            other !== frame &&
            !used.has(other) &&
            other.y >= frame.y &&
            sameColumn(frame, other),
        )
        .sort((a, b) => a.y - b.y);
      const candidate = below[0];
      if (
        candidate &&
        frameIsDescription(candidate) &&
        pairCompatible(frame, candidate)
      ) {
        used.add(frame);
        used.add(candidate);
        const x = Math.min(frame.x, candidate.x);
        const y = Math.min(frame.y, candidate.y);
        const right = Math.max(frameRight(frame), frameRight(candidate));
        const bottom = Math.max(frameBottom(frame), frameBottom(candidate));
        merged.push({
          x,
          y,
          w: right - x,
          h: bottom - y,
          klass: frame.klass || "",
          source: "merged-pair",
          blocks: [...frame.blocks, ...candidate.blocks],
        });
        continue;
      }
    }
    used.add(frame);
    merged.push(frame);
  }
  return { ...slide, frames: merged };
}

/** Remove decoração, background e chrome; funde pares rótulo+descrição. */
function prepareSlides(slides) {
  const decor = decorationAssets(slides);
  const chrome = chromeKeys(slides);
  const filtered = slides.map((slide) => {
    const frames = [];
    const backgroundImages = [...(slide.backgroundImages || [])];
    for (const frame of slide.frames || []) {
      if (isSlideBackgroundImage(frame, slide)) {
        backgroundImages.push(frame.blocks[0].text);
        continue;
      }
      const bucket = Math.round(frame.y);
      const blocks = (frame.blocks || []).filter((block) => {
        if (block.kind === "image") {
          const raw = String(block.text || "");
          const base = raw.replace(/_crop_[0-9_]+(?=\.[a-z0-9]+$)/i, "");
          return !decor.has(raw) && !decor.has(base);
        }
        // tabela/fórmula não têm texto: nunca são chrome
        if (block.kind !== "para" && block.kind !== "item") return true;
        const text = String(block.text || "").trim();
        return (
          text &&
          !chrome.global.has(text) &&
          !chrome.placed.has(`${text}\u0000${bucket}`)
        );
      });
      if (!blocks.length) continue;
      frames.push({ ...frame, blocks });
    }
    return { ...slide, frames, backgroundImages };
  });
  return filtered.map((slide) =>
    mergeLabelPairs({
      ...slide,
      frames: dropTablePreviewImages(slide.frames),
    }),
  );
}

export {
  decorationAssets,
  chromeKeys,
  isSlideBackgroundImage,
  dropTablePreviewImages,
  pairCompatible,
  mergeLabelPairs,
  prepareSlides,
};
