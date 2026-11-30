// Classificação de títulos/subtítulos/subtítulos de corpo por fonte e geometria.
//
// Extraído de `layout-engine.js` verbatim, com as mesmas constantes heurísticas.

import {
  frameBottom,
  frameRight,
  frameSize,
  frameText,
  median,
  words,
} from "./frame-utils.js";

const SAME_LEVEL = 0.8;
const ADJACENT_MIN = 0.35;
const BODY_FLOOR = 1.3;
const TITLE_RATIO = 1.35;
const SUBTITLE_RATIO = 0.75;

// ───────────────────────────────────────────────────────────── classificação

function isMarker(text) {
  const stripped = String(text || "").trim();
  return /^\s*[\dIVXivx]+[.)\]]?\s*$/.test(stripped) || stripped.length <= 2;
}

function sameVisualLine(a, b, ratio = 0.6) {
  const gap = Math.max(a.y, b.y) - Math.min(frameBottom(a), frameBottom(b));
  return gap < Math.max(1.0, ratio * Math.max(a.h, b.h));
}

function adjacent(a, b) {
  const xOverlap = Math.min(frameRight(a), frameRight(b)) - Math.max(a.x, b.x);
  if (xOverlap <= 0) return false;
  const gap = Math.max(a.y, b.y) - Math.min(frameBottom(a), frameBottom(b));
  return gap < Math.max(1.5, 0.6 * Math.max(a.h, b.h));
}

function titleGroup(candidates, primary, bodyMedian) {
  const primarySize = frameSize(primary);
  const group = [primary];
  for (const frame of candidates) {
    if (frameSize(frame) >= primarySize * SAME_LEVEL && !group.includes(frame))
      group.push(frame);
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (const frame of candidates) {
      if (group.includes(frame)) continue;
      const size = frameSize(frame);
      if (size < primarySize * ADJACENT_MIN) continue;
      if (bodyMedian > 0 && size < bodyMedian * BODY_FLOOR) continue;
      if (group.some((other) => adjacent(frame, other))) {
        group.push(frame);
        changed = true;
      }
    }
  }
  return group;
}

export function orderTitleFrames(frames) {
  const lines = [];
  for (const frame of [...frames].sort(
    (a, b) => a.y + a.h / 2 - (b.y + b.h / 2),
  )) {
    const line = lines.find((ln) =>
      ln.some((other) => sameVisualLine(frame, other)),
    );
    if (line) line.push(frame);
    else lines.push([frame]);
  }
  return lines
    .sort(
      (a, b) =>
        Math.min(...a.map((f) => f.y + f.h / 2)) -
        Math.min(...b.map((f) => f.y + f.h / 2)),
    )
    .flatMap((line) => line.sort((a, b) => a.x - b.x));
}

function bodySubheadings(candidates, taken, bodySize) {
  if (bodySize <= 0) return new Set();
  const threshold = Math.max(bodySize * TITLE_RATIO, bodySize + 4);
  const bySize = new Map();
  for (const frame of candidates) {
    if (taken.has(frame)) continue;
    const text = frameText(frame);
    if (!text || words(text).length > 8) continue;
    const size = frameSize(frame);
    if (size < threshold) continue;
    const key = Math.round(size);
    bySize.set(key, [...(bySize.get(key) || []), frame]);
  }
  const out = new Set();
  for (const frames of bySize.values()) {
    if (frames.length >= 2) continue; // padrão repetido = rótulo de grade
    out.add(frames[0]);
  }
  return out;
}

function dominantSizeLocal(frames) {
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

/**
 * Título/subtítulo/subtítulos de corpo.
 * `presentation:class` (ODP) tem prioridade; senão heurística por fonte.
 */
export function classifyTitles(slide, dims) {
  const frames = slide.frames || [];
  const declaredTitles = frames.filter((f) => f.klass === "title");
  const declaredSubs = frames.filter((f) => f.klass === "subtitle");
  if (declaredTitles.length) {
    // Mesmo com classes explícitas, o corpo pode ter subtítulos próprios
    // (ex.: "Controlling the Condition" 22pt abaixo do título).
    const remaining = frames.filter(
      (f) => !declaredTitles.includes(f) && !declaredSubs.includes(f),
    );
    const paragraphs = remaining.filter(
      (f) => words(frameText(f)).length >= 4 && frameSize(f) > 0,
    );
    const bodySize =
      dominantSizeLocal(paragraphs) || median(paragraphs.map(frameSize));
    return {
      titles: declaredTitles,
      subtitles: declaredSubs,
      subheadings: [...bodySubheadings(remaining, new Set(), bodySize)],
    };
  }

  const texts = frames.filter((f) =>
    (f.blocks || []).some(
      (b) => b.kind !== "image" && String(b.text || "").trim(),
    ),
  );
  if (!texts.length) return { titles: [], subtitles: [], subheadings: [] };

  // uma caixa só com itens de lista não é título (título precisa de parágrafo)
  const hasParagraph = (f) =>
    (f.blocks || []).some(
      (b) => b.kind === "para" && String(b.text || "").trim(),
    );
  const candidates = texts.filter(
    (f) => hasParagraph(f) && !isMarker(frameText(f)),
  );
  if (!candidates.length) return { titles: [], subtitles: [], subheadings: [] };

  const paragraphs = candidates.filter(
    (f) => words(frameText(f)).length >= 4 && frameSize(f) > 0,
  );
  const bodyMedian = median(paragraphs.map(frameSize));
  const bodySize = dominantSizeLocal(paragraphs) || bodyMedian;

  const sized = [...candidates].sort(
    (a, b) => frameSize(b) - frameSize(a) || a.y - b.y,
  );
  const primary = sized[0];
  const primarySize = frameSize(primary);
  if (primarySize <= 0) return { titles: [], subtitles: [], subheadings: [] };

  const secondSize = sized.length > 1 ? frameSize(sized[1]) : 0;
  const threshold = bodyMedian
    ? Math.max(bodyMedian * TITLE_RATIO, bodyMedian + 4)
    : 0;
  // Sem parágrafos de referência (só rótulos/itens), o maior texto só é
  // título se for claramente maior que o segundo — senão duas colunas de
  // mesmo tamanho virariam heading.
  const isTitle =
    sized.length === 1 ||
    (bodyMedian > 0 && primarySize >= threshold) ||
    (secondSize > 0 && primarySize >= secondSize * 1.6);

  if (!isTitle) return { titles: [], subtitles: [], subheadings: [] };

  const group = titleGroup(candidates, primary, bodyMedian);
  const groupSet = new Set(group);

  const rowMates = (frame) =>
    texts.some(
      (other) =>
        other !== frame &&
        Math.min(frameBottom(frame), frameBottom(other)) -
          Math.max(frame.y, other.y) >
          0.35 * Math.min(frame.h, other.h),
    );

  const repeatedSize = (frame) => {
    const size = frameSize(frame);
    if (size <= 0) return false;
    return (
      texts.filter(
        (other) =>
          other !== frame && Math.abs(frameSize(other) - size) <= 0.1 * size,
      ).length >= 2
    );
  };

  const subtitleCandidates = [];
  for (const frame of sized.slice(1)) {
    if (groupSet.has(frame)) continue;
    if (
      words(frameText(frame)).length > 8 ||
      rowMates(frame) ||
      repeatedSize(frame)
    )
      continue;
    if (frameSize(frame) >= primarySize * SUBTITLE_RATIO) continue;
    const distance = Math.min(
      Math.abs(frame.y + frame.h / 2 - (primary.y + primary.h / 2)),
      Math.abs(frame.y - frameBottom(primary)),
      Math.abs(frameBottom(frame) - primary.y),
    );
    const limit = Math.max(1.5, (dims?.heightCm || 0) * 0.12);
    if (distance < limit) subtitleCandidates.push([distance, frame]);
  }
  subtitleCandidates.sort((a, b) => a[0] - b[0]);
  const subtitles = subtitleCandidates.slice(0, 2).map(([, frame]) => frame);

  const taken = new Set([...groupSet, ...subtitles]);
  const subheadings = [...bodySubheadings(candidates, taken, bodySize)];

  return { titles: group, subtitles, subheadings };
}
