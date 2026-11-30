// Emissão HTML/Markdown a partir do layout segmentado.
//
// Recebe o `slide` (frames já filtrados por `prepareSlides`) e devolve o
// markdown final. Separa:
//   - `escapeCell` / `inlineText` / `inlineHtml`: utilitários de escape;
//   - `tableMarkdown` / `tableHtml`: tabela em MD ou HTML aninhado;
//   - `labelPairs` / `unitLine` / `itemPrefix` / `consumeListMarkers`: formação
//     de listas e pares rótulo+descrição;
//   - `imageMaskStyle` / `imageRotationStyle`: estilo de imagem;
//   - `overlappingImageGroups` / `overlayBlockHtml` / `overlayFrame`: blocos de
//     colagem sobreposta (exceção ao layout de tabela);
//   - `blockLine` / `cellLines` / `flowLines`: emissão de linha/célula/corpo;
//   - `promotable` / `renderCols` / `trimEmptyColumns` / `renderGrid` /
//     `renderNode`: formas geométricas do layout;
//   - `renderSlideMarkdown` / `renderDeckMarkdown`: API pública.
//
// Conversão px→cm acontece no mesmo ponto (em `renderSlideMarkdown`) que
// antes — invariante do cartão BE-03. A classificação e segmentação ficam em
// `layout-engine.js`; ES modules resolvem o ciclo por binding vivo, então as
// funções estão definidas quando `renderSlideMarkdown` é chamada.

import { PX_PER_CM, frameText, nodeFrames } from "./frame-utils.js";
import {
  classifyTitles,
  orderTitleFrames,
  segment,
  normalizeLayout,
} from "./layout-engine.js";
import {
  escapeCell,
  inlineText,
  inlineHtml,
  tableMarkdown,
  tableHtml,
  labelPairs,
  unitLine,
  itemPrefix,
  listMarkerInfo,
  consumeListMarkers,
} from "./layout-emit-text.js";
import {
  imageMaskStyle,
  imageRotationStyle,
  overlappingImageGroups,
  groupBounds,
  overlayBlockHtml,
  overlayFrame,
} from "./layout-emit-images.js";
import { blockLine, cellLines, flowLines } from "./layout-emit-lines.js";

const HEADER_MAX_CHARS = 42;
const PAIR_LINE = /^- \*\*(.+?)\*\* — (.*)$/;

function promotable(line) {
  if (
    !line ||
    line.startsWith("![") ||
    line.startsWith("<img") ||
    line.includes("<img")
  )
    return false;
  return line.length <= HEADER_MAX_CHARS;
}

function renderCols(node, roleOf) {
  const columns = node.children.map((child) =>
    cellLines(nodeFrames(child), roleOf),
  );
  // Calcula larguras proporcionais quando há disparidade geométrica significativa entre colunas
  const colWidths = (node.children || []).map((child) => {
    const frames = nodeFrames(child);
    if (!frames.length) return 0;
    return Math.max(
      ...frames.map(
        (f) =>
          Number(f.widthPx) || (Number(f.w) ? Math.round(f.w * PX_PER_CM) : 0),
      ),
      1,
    );
  });
  const totalW = colWidths.reduce((sum, w) => sum + w, 0);

  const headers = [];
  const bodies = [];
  for (let i = 0; i < columns.length; i++) {
    const column = columns[i];
    let head = "";
    let body = column;
    if (column.length && promotable(column[0]) && column.length > 1) {
      head = column[0];
      body = column.slice(1);
    }
    if (colWidths.length > 1 && totalW > 0) {
      const pct = Math.round((colWidths[i] / totalW) * 100);
      const widthSpan = `<span style="width:${pct}%"></span>`;
      head = head ? `${widthSpan} ${head}` : widthSpan;
    }
    headers.push(head);
    bodies.push(body.join("<br>"));
  }
  const lines = [
    `| ${headers.join(" | ")} |`,
    `| ${headers.map(() => "---").join(" | ")} |`,
  ];
  if (bodies.some(Boolean)) lines.push(`| ${bodies.join(" | ")} |`);
  return lines;
}

function trimEmptyColumns(bands) {
  if (!bands.length) return bands;
  const width = Math.max(...bands.map((band) => band.length));
  const keep = [];
  for (let col = 0; col < width; col += 1) {
    if (
      bands.some((band) => {
        const cell = band[col];
        if (!cell) return false;
        const flat = Array.isArray(cell) ? cell.flat(Infinity) : [cell];
        return flat.length > 0;
      })
    ) {
      keep.push(col);
    }
  }
  return bands.map((band) => keep.map((col) => band[col] || []));
}

function renderGrid(node, roleOf) {
  const bands = trimEmptyColumns(node.bands || []);
  const ncols = bands.reduce((max, band) => Math.max(max, band.length), 0);
  if (!ncols) return [];

  const firstLines = bands[0].map((cell) => cellLines(cell, roleOf));
  const headerOk = (cell) => {
    if (
      !cell.length ||
      cell[0].startsWith("![") ||
      cell[0].startsWith("<img") ||
      cell[0].includes("<img")
    )
      return true;
    if (PAIR_LINE.test(cell[0])) return true;
    return promotable(cell[0]);
  };
  const useHeader =
    firstLines.every(headerOk) && firstLines.some((cell) => cell.length > 1);

  const rows = [];
  let header;
  if (useHeader) {
    header = [];
    const remainder = [];
    for (const cell of firstLines) {
      if (!cell.length) {
        header.push("");
        remainder.push("");
        continue;
      }
      if (
        cell[0].startsWith("![") ||
        cell[0].startsWith("<img") ||
        cell[0].includes("<img")
      ) {
        header.push("");
        remainder.push(cell.join("<br>"));
        continue;
      }
      const pair = PAIR_LINE.exec(cell[0]);
      if (pair) {
        header.push(pair[1]);
        remainder.push([pair[2], ...cell.slice(1)].join("<br>"));
        continue;
      }
      header.push(cell[0]);
      remainder.push(cell.slice(1).join("<br>"));
    }
    if (remainder.some(Boolean)) rows.push(remainder);
    for (const band of bands.slice(1)) {
      rows.push(band.map((cell) => cellLines(cell, roleOf).join("<br>")));
    }
  } else {
    header = Array.from({ length: ncols }, () => "");
    for (const band of bands) {
      rows.push(band.map((cell) => cellLines(cell, roleOf).join("<br>")));
    }
  }

  const lines = [
    `| ${header.join(" | ")} |`,
    `| ${header.map(() => "---").join(" | ")} |`,
  ];
  for (const row of rows) lines.push(`| ${row.join(" | ")} |`);
  return lines;
}

function renderNode(node, roleOf) {
  if (node.kind === "leaf") return flowLines(node.frames || [], roleOf);
  if (node.kind === "grid") return renderGrid(node, roleOf);
  if (node.kind === "cols" && node.children.length >= 2) {
    return renderCols(node, roleOf);
  }
  return (node.children || []).flatMap((child) => renderNode(child, roleOf));
}

/**
 * Markdown de UM slide a partir dos frames (bounds em px).
 *
 * @param {object} slide { frames: [{x,y,w,h,klass,blocks}], widthPx, heightPx }
 * @returns {string}
 */
function renderSlideMarkdown(slide) {
  const widthCm = (slide.widthPx || 0) / PX_PER_CM || 25.4;
  const heightCm = (slide.heightPx || 0) / PX_PER_CM || 19.05;
  const frames = (slide.frames || []).map((frame) => ({
    ...frame,
    x: frame.x / PX_PER_CM,
    y: frame.y / PX_PER_CM,
    w: frame.w / PX_PER_CM,
    h: frame.h / PX_PER_CM,
    widthPx: Number(frame.widthPx) || Math.round(frame.w),
    heightPx: Number(frame.heightPx) || Math.round(frame.h),
  }));

  const dims = { widthCm, heightCm };
  const roles = classifyTitles({ ...slide, frames }, dims);
  const titleSet = new Set(roles.titles);
  const subtitleSet = new Set(roles.subtitles);
  const subheadingSet = new Set(roles.subheadings);
  const headerFrames = [
    ...roles.titles,
    ...roles.subtitles,
    ...roles.subheadings,
  ];

  // Identifica ícones/badges adjacentes a títulos ou subtítulos (ex: shape 132 ao lado do autor)
  const pairedIcons = new Map(); // headerFrame -> { before: [], after: [] }
  const pairedIconFrames = new Set();

  for (const hf of headerFrames) {
    for (const frame of frames) {
      if (headerFrames.includes(frame) || pairedIconFrames.has(frame)) continue;
      const isImageOnly =
        (frame.blocks || []).length > 0 &&
        (frame.blocks || []).every((b) => b.kind === "image");
      if (!isImageOnly) continue;
      // Ícone pequeno (<= 80px / ~2.2cm)
      if (frame.w > 2.5 || frame.h > 2.5) continue;

      const vertOverlap =
        Math.min(frame.y + frame.h, hf.y + hf.h) - Math.max(frame.y, hf.y);
      const yDiff = Math.abs(frame.y - hf.y);
      if (vertOverlap <= 0 && yDiff > 0.8) continue;

      const distBefore = hf.x - (frame.x + frame.w);
      const distAfter = frame.x - (hf.x + hf.w);

      if (distBefore >= -0.3 && distBefore <= 1.5) {
        if (!pairedIcons.has(hf))
          pairedIcons.set(hf, { before: [], after: [] });
        pairedIcons.get(hf).before.push(frame);
        pairedIconFrames.add(frame);
      } else if (distAfter >= -0.3 && distAfter <= 1.5) {
        if (!pairedIcons.has(hf))
          pairedIcons.set(hf, { before: [], after: [] });
        pairedIcons.get(hf).after.push(frame);
        pairedIconFrames.add(frame);
      }
    }
  }

  const renderHeaderFrameWithIcons = (frame, prefix) => {
    const text = escapeCell(frameText(frame));
    const pair = pairedIcons.get(frame);
    if (!pair) return text ? `${prefix} ${text}`.trim() : "";
    const beforeIcons = pair.before
      .flatMap((f) => f.blocks || [])
      .map((b) => blockLine(b, false, "icon"));
    const afterIcons = pair.after
      .flatMap((f) => f.blocks || [])
      .map((b) => blockLine(b, false, "icon"));
    const parts = [...beforeIcons, text, ...afterIcons].filter(Boolean);
    return parts.length ? `${prefix} ${parts.join(" ")}`.trim() : "";
  };

  const roleOf = (frame) => {
    if (titleSet.has(frame)) return "title";
    if (subtitleSet.has(frame)) return "subtitle";
    return "";
  };

  const lines = [];
  const spillover = [];
  if (roles.titles.length) {
    // Um frame de título pode trazer corpo junto (subtítulo/parágrafo na mesma
    // caixa). Só a 1ª linha vira heading; o resto volta para o corpo.
    const headingParts = [];
    for (const frame of orderTitleFrames(roles.titles)) {
      const textBlocks = (frame.blocks || []).filter((b) => b.kind !== "image");
      headingParts.push(String(textBlocks[0]?.text || ""));
      if (textBlocks.length > 1) {
        spillover.push({
          ...frame,
          source: "title-spillover",
          klass: "",
          blocks: textBlocks.slice(1),
        });
      }
    }
    const heading = headingParts.join(" ");
    const top = [...roles.titles].sort((a, b) => a.y - b.y)[0];
    const subs = [...roles.subtitles].sort((a, b) => a.y - b.y);
    for (const sub of subs.filter((s) => s.y + s.h / 2 < top.y + top.h / 2)) {
      const line = renderHeaderFrameWithIcons(sub, "###");
      if (line) lines.push(line);
    }
    if (heading) {
      const titlePair = pairedIcons.get(top);
      if (titlePair) {
        const beforeIcons = titlePair.before
          .flatMap((f) => f.blocks || [])
          .map((b) => blockLine(b, false, "icon"));
        const afterIcons = titlePair.after
          .flatMap((f) => f.blocks || [])
          .map((b) => blockLine(b, false, "icon"));
        const parts = [
          ...beforeIcons,
          escapeCell(heading.replace(/\s+/g, " ").trim()),
          ...afterIcons,
        ].filter(Boolean);
        lines.push(`## ${parts.join(" ")}`);
      } else {
        lines.push(`## ${escapeCell(heading.replace(/\s+/g, " ").trim())}`);
      }
    }
    for (const sub of subs.filter((s) => s.y + s.h / 2 >= top.y + top.h / 2)) {
      const line = renderHeaderFrameWithIcons(sub, "###");
      if (line) lines.push(line);
    }
  }
  for (const frame of [...subheadingSet].sort(
    (a, b) => a.y - b.y || a.x - b.x,
  )) {
    const line = renderHeaderFrameWithIcons(frame, "###");
    if (line) lines.push(line);
  }

  const body = consumeListMarkers([
    ...frames.filter(
      (frame) =>
        !titleSet.has(frame) &&
        !subtitleSet.has(frame) &&
        !subheadingSet.has(frame) &&
        !pairedIconFrames.has(frame),
    ),
    ...spillover,
  ]);

  // EXCEÇÃO ao layout de tabela: imagens que se cruzam (colagem) viram UM frame
  // sintético com posicionamento absoluto + z-index dentro dele. A grade segue
  // valendo para o resto do slide — a colagem ocupa a coluna esquerda e o texto
  // fica na direita, em vez de o texto ser empurrado para baixo do bloco.
  const overlayGroups = overlappingImageGroups(body);
  let renderBody = body;
  if (overlayGroups.length) {
    const grouped = new Set(overlayGroups.flat());
    renderBody = [
      ...body.filter((frame) => !grouped.has(frame)),
      ...overlayGroups.map((group) => overlayFrame(group)),
    ];
  }

  const bodyLines = renderNode(normalizeLayout(segment(renderBody)), roleOf);
  lines.push(...bodyLines);
  return lines.join("\n").trim();
}

/**
 * Markdown da apresentação inteira, com os filtros de template aplicados.
 *
 * @param {object[]} slides slides já preparados (ver `prepareSlides`)
 * @returns {string[]} markdown por slide (mesma ordem)
 */
function renderDeckMarkdown(slides) {
  return slides.map((slide) => renderSlideMarkdown(slide));
}

export {
  escapeCell,
  inlineText,
  inlineHtml,
  tableMarkdown,
  tableHtml,
  labelPairs,
  unitLine,
  itemPrefix,
  listMarkerInfo,
  consumeListMarkers,
  imageMaskStyle,
  imageRotationStyle,
  overlappingImageGroups,
  groupBounds,
  overlayBlockHtml,
  overlayFrame,
  blockLine,
  cellLines,
  flowLines,
  promotable,
  renderCols,
  trimEmptyColumns,
  renderGrid,
  renderNode,
  renderSlideMarkdown,
  renderDeckMarkdown,
};
