import { defineParserAdapter } from "../../parser-adapter.js";
import { parseStructuredBlocks } from "../../structured-blocks.js";
import ParserValidationService from "../../shared/parser-validation.js";
import {
  splitMarkdownSlides,
  transformStandaloneUrlLines,
} from "./markdown-document.js";
import { replaceFigureReferences } from "./markdown-blocks.js";
import {
  collectDirectiveSourceRefs,
  collectPartAssetNames,
  normalizeMarkdownPartToSlides,
} from "./markdown-parts.js";

/**
 * Maps the raw `:::header` payload (title/name/institution/email) onto the
 * canonical cover-metadata shape the presentation wrapper understands. Empty
 * fields are dropped so they never overwrite a professor's own cover data.
 *
 * @param {{title?: string, name?: string, institution?: string, email?: string}|null|undefined} headerData
 * @returns {{title?: string, professorName?: string, institutionName?: string, professorEmail?: string}|null}
 */
function toCoverMetadata(headerData) {
  if (!headerData || typeof headerData !== "object") return null;

  const metadata = {};
  const title = String(headerData.title || "").trim();
  const professorName = String(headerData.name || "").trim();
  const institutionName = String(headerData.institution || "").trim();
  const professorEmail = String(headerData.email || "").trim();

  if (title) metadata.title = title;
  if (professorName) metadata.professorName = professorName;
  if (institutionName) metadata.institutionName = institutionName;
  if (professorEmail) metadata.professorEmail = professorEmail;

  return Object.keys(metadata).length > 0 ? metadata : null;
}

/**
 * Markdown parser adapter that preserves slide splitting, structured directives and inline assets.
 */
export const markdownAdapter = defineParserAdapter({
  parserType: "markdown",

  async probe({ file }) {
    return (
      file.extension === "md" ||
      file.extension === "markdown" ||
      file.mimeType === "text/markdown"
    );
  },

  async ingest({ buffer }) {
    return {
      rawContent: Buffer.from(buffer || Buffer.alloc(0)).toString("utf8"),
    };
  },

  async parse({ ingestion }) {
    return {
      parts: splitMarkdownSlides(ingestion.rawContent).map((part) => {
        // Aplica a transformacao antes do parser estruturado para que blocos
        // "figure" standalone de URL sejam detectados aqui tambem.
        const transformedContent = transformStandaloneUrlLines(
          part.content || "",
        );
        return {
          ...part,
          content: transformedContent,
          blocks: parseStructuredBlocks(transformedContent),
        };
      }),
    };
  },

  async normalize({ parsed, file, tikzRenderer, parseSettings }) {
    const slides = [];
    let title = file.originalName;
    let coverMetadata = null;
    const figureCounterRef = { value: 0 };
    const figureRefs = new Map();

    for (let index = 0; index < parsed.parts.length; index += 1) {
      const part = parsed.parts[index];
      if (!String(part.content || "").trim()) continue;

      const normalizedPart = await normalizeMarkdownPartToSlides({
        part,
        file,
        partIndex: index,
        tikzRenderer,
        parseSettings: {
          ...parseSettings,
          figureCounterRef,
          figureRefs,
        },
      });
      if (normalizedPart.headerData?.title)
        title = normalizedPart.headerData.title;
      // O primeiro `:::header` do documento define a capa (mesma precedência do
      // `extractPresentationHeader` do caminho de lição).
      if (!coverMetadata) {
        const partCoverMetadata = toCoverMetadata(normalizedPart.headerData);
        if (partCoverMetadata) coverMetadata = partCoverMetadata;
      }
      slides.push(...normalizedPart.slides);
    }

    const slidesWithFigureRefs = slides.map((slide) => {
      if (slide.type !== "markdown") return slide;
      return {
        ...slide,
        content: replaceFigureReferences(
          slide.content,
          figureRefs,
          parseSettings?.language || "",
        ),
      };
    });

    const output = {
      title,
      slides: slidesWithFigureRefs,
      ...(coverMetadata ? { coverMetadata } : {}),
    };

    // Validate against unified contract before returning
    const validation = ParserValidationService.validateNormalizedOutput(
      output,
      "markdown",
    );
    if (!validation.success) {
      throw new Error(
        `Markdown adapter output validation failed: ${validation.error.message}`,
      );
    }

    return validation.data;
  },

  async collectAssets({ parsed }) {
    const assets = [];
    for (const part of parsed.parts) {
      for (const assetName of collectPartAssetNames(part)) {
        assets.push({ name: assetName });
      }
      for (const assetName of collectDirectiveSourceRefs(part?.content || "")) {
        assets.push({ name: assetName });
      }
    }
    return assets;
  },

  async emitDiagnostics() {
    return [];
  },
});

export { normalizeMarkdownPartToSlides };
