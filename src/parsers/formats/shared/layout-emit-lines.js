// Emissão de linhas/células/corpo: converte frames em markdown, agrupa itens
// de lista e delega imagens/tabelas aos módulos de texto e de imagens.

import { PX_PER_CM } from "./frame-utils.js";
import {
  escapeCell,
  inlineText,
  inlineHtml,
  tableMarkdown,
  tableHtml,
  labelPairs,
  unitLine,
  itemPrefix,
} from "./layout-emit-text.js";
import { imageMaskStyle, overlayBlockHtml } from "./layout-emit-images.js";

function blockLine(block, inTable, role) {
  if (block.kind === "overlay") {
    return overlayBlockHtml(block.frames || []);
  }
  if (block.kind === "image") {
    const name = String(block.text || "")
      .split("/")
      .pop();
    const w = Number(block.widthPx) || 0;
    const h = Number(block.heightPx) || 0;
    const maskStyle = imageMaskStyle(block.mask);
    const extraStyle = maskStyle ? ` ${maskStyle}` : "";
    // Rotação (graus) vinda do parser (ODP `draw:transform`, PPTX `a:xfrm/@rot`).
    // Aplicada no próprio <img>: mantém a imagem na célula da grade, apenas
    // inclinada, que é o que dá para representar no markdown.
    const rotation = Number(block.rotation) || 0;
    const rotationStyle = rotation
      ? ` transform:rotate(${Number(rotation.toFixed(2))}deg);`
      : "";
    const styleExtras = `${extraStyle}${rotationStyle}`;

    if (w > 0) {
      const widthPx = Math.round(w);
      const heightPx = h > 0 ? Math.round(h) : 0;
      const heightAttr = heightPx > 0 ? ` height="${heightPx}"` : "";
      const baseDataAttrs = ` data-slide-media-base-width="${widthPx}"${heightPx > 0 ? ` data-slide-media-base-height="${heightPx}"` : ""}`;
      const zoomWidthStyle = `width:${widthPx}px; width:calc(${widthPx}px * var(--slides-zoom, 1));`;

      if (w <= 120 || role === "icon") {
        return `<img src="${block.text}" alt="${escapeCell(name)}" width="${widthPx}"${heightAttr} style="display:inline-block; vertical-align:middle; margin:0 6px 0 0; ${zoomWidthStyle} max-width:${widthPx}px; height:auto;${styleExtras}"${baseDataAttrs} />`;
      }
      return `<img src="${block.text}" alt="${escapeCell(name)}" width="${widthPx}"${heightAttr} style="${zoomWidthStyle} max-width:100%; height:auto;${styleExtras}"${baseDataAttrs} />`;
    }
    if (maskStyle || rotationStyle) {
      return `<img src="${block.text}" alt="${escapeCell(name)}" style="max-width:100%; height:auto; ${maskStyle}${rotationStyle}" />`;
    }
    return `![${name}](${block.text})`;
  }
  if (block.kind === "math") return `$$${block.latex}$$`;
  if (block.kind === "table") {
    const flat = (block.rows || []).flat().filter(Boolean).join(" / ");
    return escapeCell(flat);
  }
  if (inTable) return inlineText(block);
  if (role === "title") return `## ${inlineText(block)}`;
  if (role === "subtitle") return `### ${inlineText(block)}`;
  return inlineText(block);
}

function cellLines(frames, roleOf) {
  const out = [];
  const flatFrames = Array.isArray(frames) ? frames.flat(Infinity) : [frames];
  // Itens consecutivos viram UM `<ul>`: o widget de tabela lê só `textContent`,
  // então `- item<br>- item` aparecia colado ("- Item 1- Item 2- ...").
  const itemBuffer = [];
  const flushItems = () => {
    if (!itemBuffer.length) return;
    out.push(
      `<ul>${itemBuffer.map((text) => `<li>${text}</li>`).join("")}</ul>`,
    );
    itemBuffer.length = 0;
  };
  const pushLine = (value) => {
    flushItems();
    out.push(value);
  };

  for (const frame of flatFrames) {
    if (!frame || typeof frame !== "object") continue;
    const role = roleOf ? roleOf(frame) : "";
    const frameW =
      Number(frame.widthPx) ||
      (Number(frame.w) ? Math.round(frame.w * PX_PER_CM) : 0);
    const frameH =
      Number(frame.heightPx) ||
      (Number(frame.h) ? Math.round(frame.h * PX_PER_CM) : 0);
    for (const [label, description] of labelPairs(frame.blocks || [])) {
      if (label && label.kind === "image") {
        if (!label.widthPx && frameW) label.widthPx = frameW;
        if (!label.heightPx && frameH) label.heightPx = frameH;
      }
      if (description && description.kind === "image") {
        if (!description.widthPx && frameW) description.widthPx = frameW;
        if (!description.heightPx && frameH) description.heightPx = frameH;
      }
      if (label.kind === "table") {
        pushLine(tableHtml(label.rows, label.columnAlignments));
        continue;
      }
      if (description && !role) {
        pushLine(unitLine(label, description));
        continue;
      }
      if (label.kind === "item") {
        itemBuffer.push(inlineHtml(label));
        if (description) itemBuffer.push(inlineHtml(description));
        continue;
      }
      pushLine(blockLine(label, true, role));
      if (description) pushLine(blockLine(description, true, role));
    }
  }
  flushItems();
  return out;
}

function flowLines(frames, roleOf) {
  const out = [];
  const counters = new Map();
  const flatFrames = Array.isArray(frames) ? frames.flat(Infinity) : [frames];
  for (const frame of flatFrames) {
    if (!frame || typeof frame !== "object") continue;
    const role = roleOf ? roleOf(frame) : "";
    const frameW =
      Number(frame.widthPx) ||
      (Number(frame.w) ? Math.round(frame.w * PX_PER_CM) : 0);
    const frameH =
      Number(frame.heightPx) ||
      (Number(frame.h) ? Math.round(frame.h * PX_PER_CM) : 0);
    for (const [label, description] of labelPairs(frame.blocks || [])) {
      if (label && label.kind === "image") {
        if (!label.widthPx && frameW) label.widthPx = frameW;
        if (!label.heightPx && frameH) label.heightPx = frameH;
      }
      if (description && description.kind === "image") {
        if (!description.widthPx && frameW) description.widthPx = frameW;
        if (!description.heightPx && frameH) description.heightPx = frameH;
      }
      if (label.kind === "table") {
        // Linha em branco OBRIGATÓRIA depois de uma tabela: duas tabelas
        // empilhadas sem separador viram UMA só no compilador (ele continua
        // lendo linhas enquanto elas tiverem `|`), e a segunda entrava como
        // linhas extras da primeira — colunas erradas, dados embaralhados.
        out.push(...tableMarkdown(label.rows), "");
        continue;
      }
      if (description && !role) {
        out.push(unitLine(label, description));
        continue;
      }
      if (label.kind === "item") {
        out.push(itemPrefix(label, counters) + inlineText(label));
        if (description)
          out.push(itemPrefix(description, counters) + inlineText(description));
        continue;
      }
      out.push(blockLine(label, false, role));
      if (description) out.push(blockLine(description, false, role));
    }
  }
  return out;
}

export { blockLine, cellLines, flowLines };
