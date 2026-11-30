// Montagem dos elementos de layout de UM slide do PPTX (texto, forma
// geométrica, imagem, tabela e fundo) com bounds normalizados 0..1.

import { normalizeLayoutBounds } from "./table-extractor.js";
import { PPTX_STANDALONE_URL_IMAGE_ROLE } from "../../../contracts/asset-roles.js";

function buildPptxLayoutElements({
  allTextBlocks,
  geometricShapeBlocks,
  pictureBlocks,
  tableBlocks,
  imageRefs,
  presentationSlideSize,
  index,
}) {
  const pptxLayoutElements = [];
  const layoutTextBlocks = [];
  const floatingTextChunks = [];

  allTextBlocks.forEach((block) => {
    if (!block || !String(block.text || "").trim()) return;
    const normalizedBounds = normalizeLayoutBounds(
      block.bounds,
      presentationSlideSize,
    );
    // Shapes cuja unica informacao e' um URL VAO para layoutTextBlocks
    // (serao promovidos a standalone-url-image element mais abaixo) mas NAO
    // para floatingTextChunks. Sem essa exclusao, um shape com bounds
    // invalidos (cairia em floating) duplicaria o URL no body markdown.
    if (!normalizedBounds) {
      if (!block.isUrlShape) {
        floatingTextChunks.push(String(block.text || "").trim());
      }
      return;
    }
    layoutTextBlocks.push({
      ...block,
      normalizedBounds,
    });
  });

  if (floatingTextChunks.length) {
    const floatingMathChunks = floatingTextChunks.filter((chunk) =>
      /\$\$[\s\S]+?\$\$/.test(String(chunk || "")),
    );
    const floatingPlainChunks = floatingTextChunks.filter(
      (chunk) => !/\$\$[\s\S]+?\$\$/.test(String(chunk || "")),
    );

    const floatingPlain = floatingPlainChunks.join("\n\n").trim();
    if (floatingPlain) {
      if (layoutTextBlocks.length) {
        const targetBlock =
          layoutTextBlocks
            .slice()
            .reverse()
            .find((block) => !block?.isTitle) ||
          layoutTextBlocks[layoutTextBlocks.length - 1];
        targetBlock.text = [
          String(targetBlock.text || "").trim(),
          floatingPlain,
        ]
          .filter(Boolean)
          .join("\n\n")
          .trim();
      } else {
        layoutTextBlocks.push({
          text: floatingPlain,
          isTitle: false,
          style: {},
          normalizedBounds: {
            x: 0.08,
            y: 0.14,
            w: 0.84,
            h: 0.72,
          },
        });
      }
    }

    const floatingMath = floatingMathChunks.join("\n").trim();
    if (floatingMath) {
      // Keep math in its own positioned block so it does not collapse into unrelated loose text.
      layoutTextBlocks.push({
        text: floatingMath,
        isTitle: false,
        style: {},
        normalizedBounds: {
          x: 0.1,
          y: 0.24,
          w: 0.62,
          h: 0.34,
        },
      });
    }
  }

  layoutTextBlocks
    .filter((block) => block?.text)
    .sort((left, right) => {
      const leftBounds = left?.normalizedBounds;
      const rightBounds = right?.normalizedBounds;
      if (!leftBounds && !rightBounds) return 0;
      if (!leftBounds) return 1;
      if (!rightBounds) return -1;
      const dy = leftBounds.y - rightBounds.y;
      if (Math.abs(dy) > 0.01) return dy;
      return leftBounds.x - rightBounds.x;
    })
    .forEach((block, blockIndex) => {
      const trimmedText = String(block.text || "").trim();
      const elementStyle = {};
      if (
        Number.isFinite(Number(block?.style?.fontSizePx)) &&
        Number(block.style.fontSizePx) > 0
      ) {
        elementStyle.fontSizePx = Number(block.style.fontSizePx);
      }
      if (block?.style?.fillColor) {
        elementStyle.backgroundColor = String(block.style.fillColor);
      }

      // Promove textbox cujo conteudo e' APENAS um URL a image element.
      // O asset resolver fara o download remoto (com tratamento de SSRF).
      // Marcamos role=PPTX_STANDALONE_URL_IMAGE_ROLE para que o
      // extractSlideAssetRefs saiba que essa ref veio de intencao explicita
      // de imagem do usuario.
      if (block.isUrlShape) {
        pptxLayoutElements.push({
          id: `url-${index + 1}-${blockIndex + 1}`,
          type: "image",
          role: PPTX_STANDALONE_URL_IMAGE_ROLE,
          src: trimmedText,
          alt: trimmedText,
          bounds: block.normalizedBounds,
          style: elementStyle,
        });
        return;
      }

      pptxLayoutElements.push({
        id: `t-${index + 1}-${blockIndex + 1}`,
        type: "text",
        role: block.isTitle ? "title" : "body",
        text: trimmedText,
        bounds: block.normalizedBounds,
        style: elementStyle,
      });
    });

  geometricShapeBlocks.forEach((shapeBlock, shapeIndex) => {
    const normalizedBounds = normalizeLayoutBounds(
      shapeBlock?.bounds,
      presentationSlideSize,
    );
    if (!normalizedBounds) return;
    pptxLayoutElements.push({
      id: `sh-${index + 1}-${shapeIndex + 1}`,
      type: "shape",
      role: "geometry",
      geometryType: String(shapeBlock.geometryType || "")
        .trim()
        .toLowerCase(),
      bounds: normalizedBounds,
      style: {
        fillColor: String(shapeBlock?.style?.fillColor || "").trim(),
        strokeColor: String(shapeBlock?.style?.strokeColor || "").trim(),
        strokeWidthPx: Number(shapeBlock?.style?.strokeWidthPx || 0) || null,
      },
    });
  });

  pictureBlocks.forEach((picture, pictureIndex) => {
    const normalizedBounds = normalizeLayoutBounds(
      picture?.bounds,
      presentationSlideSize,
    );
    if (!normalizedBounds) return;
    const pathText = String(picture?.path || "").trim();
    if (!pathText) return;
    pptxLayoutElements.push({
      id: `i-${index + 1}-${pictureIndex + 1}`,
      type: "image",
      role: "picture",
      src: pathText,
      alt: `Imagem ${pictureIndex + 1}`,
      bounds: normalizedBounds,
    });
  });

  tableBlocks.forEach((tableBlock, tableIndex) => {
    const normalizedBounds = normalizeLayoutBounds(
      tableBlock?.bounds,
      presentationSlideSize,
    );
    if (!normalizedBounds) return;
    const rows = Array.isArray(tableBlock?.rows) ? tableBlock.rows : [];
    if (!rows.length) return;
    const alignments = Array.isArray(tableBlock?.columnAlignments)
      ? tableBlock.columnAlignments
      : [];
    pptxLayoutElements.push({
      id: `tbl-${index + 1}-${tableIndex + 1}`,
      type: "table",
      role: "table",
      rows,
      columnAlignments: alignments,
      bounds: normalizedBounds,
    });
  });

  const bgImageRef = imageRefs.find((item) => item && item.isBackground);
  if (bgImageRef && bgImageRef.path) {
    pptxLayoutElements.unshift({
      id: `bg-${index + 1}`,
      type: "image",
      role: "background",
      src: String(bgImageRef.path || "").trim(),
      alt: `Fundo do slide ${index + 1}`,
      bounds: { x: 0, y: 0, w: 1, h: 1 },
    });
  }
  return pptxLayoutElements;
}

export { buildPptxLayoutElements };
