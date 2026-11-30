// Construção dos frames de slide do PPTX (px a 96dpi): texto, imagem e tabela,
// na ordem de desenho do documento. Funções puras, sem leitura do zip.

const EMU_PER_PX = 914400 / 96; // 9525 EMUs per CSS pixel at 96 DPI

function emuToPx(val) {
  if (val == null) return 0;
  return Math.round(Number(val) / EMU_PER_PX);
}

/**
 * Constrói os frames do slide para o motor de layout (px, 96dpi).
 *
 * Um frame por shape: texto (blocos ricos com negrito/nível), imagem, tabela.
 * Shapes cujo conteúdo é APENAS um URL ficam de fora — são promovidos a
 * `standalone-url-image` pelos elementos de layout e pelo adaptador.
 *
 * @param {{ allTextBlocks: object[], pictureBlocks: object[], tableBlocks: object[] }} input
 * @returns {object[]}
 */
function buildPptxFrames({ allTextBlocks, pictureBlocks, tableBlocks }) {
  const frames = [];

  for (const block of allTextBlocks || []) {
    if (!block?.bounds || block.isUrlShape) continue;
    const rich =
      Array.isArray(block.richBlocks) && block.richBlocks.length
        ? block.richBlocks
        : (block.lines || []).map((text) => ({
            text,
            isBullet: false,
            level: 0,
            bold: false,
          }));
    const blocks = rich
      .filter((item) => String(item.text || "").trim())
      .map((item) => ({
        kind: item.isBullet ? "item" : "para",
        text: item.text,
        level: Number(item.level) || 0,
        bold: !!item.bold,
        ...(item.richText ? { richText: item.richText } : {}),
        numbered: false,
        sizePx: Number(block?.style?.fontSizePx) || 0,
      }));
    if (!blocks.length) continue;

    frames.push({
      x: emuToPx(block.bounds.x),
      y: emuToPx(block.bounds.y),
      w: emuToPx(block.bounds.cx),
      h: emuToPx(block.bounds.cy),
      widthPx: emuToPx(block.bounds.cx),
      heightPx: emuToPx(block.bounds.cy),
      klass: block.isTitle ? "title" : "",
      source: "pptx-sp",
      blocks,
    });
  }

  for (const picture of pictureBlocks || []) {
    if (!picture?.bounds || !picture.path) continue;
    frames.push({
      x: emuToPx(picture.bounds.x),
      y: emuToPx(picture.bounds.y),
      w: emuToPx(picture.bounds.cx),
      h: emuToPx(picture.bounds.cy),
      widthPx: emuToPx(picture.bounds.cx),
      heightPx: emuToPx(picture.bounds.cy),
      klass: "",
      source: "pptx-pic",
      blocks: [
        {
          kind: "image",
          text: String(picture.path),
          widthPx: emuToPx(picture.bounds.cx),
          heightPx: emuToPx(picture.bounds.cy),
          aspectRatio:
            picture.bounds.cx && picture.bounds.cy
              ? picture.bounds.cx / picture.bounds.cy
              : undefined,
          crop: picture.crop,
          mask: picture.mask,
          rotation: Number(picture.bounds.rotation) || 0,
        },
      ],
    });
  }

  for (const table of tableBlocks || []) {
    if (!table?.bounds || !Array.isArray(table.rows) || !table.rows.length)
      continue;
    frames.push({
      x: emuToPx(table.bounds.x),
      y: emuToPx(table.bounds.y),
      w: emuToPx(table.bounds.cx),
      h: emuToPx(table.bounds.cy),
      widthPx: emuToPx(table.bounds.cx),
      heightPx: emuToPx(table.bounds.cy),
      klass: "",
      source: "pptx-tbl",
      blocks: [
        {
          kind: "table",
          rows: table.rows,
          // Alinhamento por coluna: sinal de FORMATAÇÃO para o classificador de
          // tabela de dados (`shared/table-classifier.js`).
          columnAlignments: table.columnAlignments,
        },
      ],
    });
  }

  // Ordem de desenho (documento): maior = por cima. Usada pelo bloco de
  // sobreposição (z-index) quando as imagens se cruzam.
  frames.forEach((frame, index) => {
    frame.order = index;
  });

  return frames;
}

export { emuToPx, buildPptxFrames };
