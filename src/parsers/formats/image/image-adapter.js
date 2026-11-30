import { defineParserAdapter } from "../../parser-adapter.js";

const SUPPORTED_IMAGE_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "svg",
  "bmp",
  "avif",
]);

function normalizeExtension(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/^[.]+/, "");
}

function buildBatchFileUrl(batchId, fileId) {
  return `/api/presentation-builder/batches/${encodeURIComponent(batchId)}/files/${encodeURIComponent(fileId)}`;
}

/**
 * Parser adapter that materializes standalone image uploads as one figure slide.
 */
export const imageAdapter = defineParserAdapter({
  parserType: "image",

  async probe({ file }) {
    const mimeType = String(file.mimeType || "").toLowerCase();
    const extension = normalizeExtension(file.extension);
    return (
      mimeType.startsWith("image/") || SUPPORTED_IMAGE_EXTENSIONS.has(extension)
    );
  },

  async ingest({ buffer }) {
    return {
      sizeBytes: Buffer.from(buffer || Buffer.alloc(0)).length,
    };
  },

  async parse({ ingestion }) {
    return {
      sizeBytes: ingestion.sizeBytes,
    };
  },

  async normalize({ file, batch, parsed }) {
    const src = buildBatchFileUrl(batch.batchId, file.fileId);

    return {
      title: `Imagem: ${file.originalName}`,
      slides: [
        {
          type: "figure",
          title: `Imagem: ${file.originalName}`,
          content: `![${file.originalName}](${src})`,
          htmlContent: `<figure><img src="${src}" alt="${file.originalName}"></figure>`,
          isSubtopic: false,
          order: 0,
          figure: {
            src,
            alt: file.originalName,
          },
        },
      ],
      diagnostics:
        parsed.sizeBytes === 0
          ? [
              {
                severity: "warning",
                code: "W_EMPTY_IMAGE",
                message: `Image file ${file.originalName} is empty.`,
                fileId: file.fileId,
              },
            ]
          : [],
    };
  },

  async collectAssets({ file, batch }) {
    const resolvedUrl = buildBatchFileUrl(batch.batchId, file.fileId);
    return [
      {
        name: file.originalName,
        origin: "batch-upload",
        status: "resolved",
        sourceFileId: file.fileId,
        resolvedUrl,
        mimeType: file.mimeType,
        sizeBytes: file.sizeBytes,
      },
    ];
  },

  async emitDiagnostics() {
    return [];
  },
});
