import { defineParserAdapter } from "../../parser-adapter.js";

const SUPPORTED_VIDEO_EXTENSIONS = new Set([
  "mp4",
  "webm",
  "mov",
  "m4v",
  "ogg",
  "ogv",
  "avi",
  "mkv",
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
 * Parser adapter that materializes standalone video uploads as one markdown slide.
 */
export const videoAdapter = defineParserAdapter({
  parserType: "video",

  async probe({ file }) {
    const mimeType = String(file.mimeType || "").toLowerCase();
    const extension = normalizeExtension(file.extension);
    return (
      mimeType.startsWith("video/") || SUPPORTED_VIDEO_EXTENSIONS.has(extension)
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
    const htmlContent = `<section class="video-slide"><video controls preload="metadata" src="${src}" style="width:100%;max-height:70vh"></video><p>${file.originalName}</p></section>`;

    return {
      title: `Video: ${file.originalName}`,
      slides: [
        {
          type: "markdown",
          title: `Video: ${file.originalName}`,
          content: htmlContent,
          htmlContent,
          isSubtopic: false,
          order: 0,
        },
      ],
      diagnostics:
        parsed.sizeBytes === 0
          ? [
              {
                severity: "warning",
                code: "W_EMPTY_VIDEO",
                message: `Video file ${file.originalName} is empty.`,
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
