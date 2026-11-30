import { defineParserAdapter } from "../../parser-adapter.js";
import {
  compileOrgToMarkdown,
  extractOrgDocumentTitle,
  splitOrgSlides,
} from "./org-parser.js";
import ParserValidationService from "../../shared/parser-validation.js";
import {
  collectMarkdownIntermediateAssets,
  normalizeMarkdownIntermediateSlides,
} from "../shared/markdown-intermediate.js";

function toIntermediateOrgSlide(slide) {
  return {
    title: slide.title || "",
    content: compileOrgToMarkdown(slide.content || ""),
    isSubtopic: false,
    orgMeta: {
      level: Number.isInteger(slide.level) ? slide.level : 1,
      tags: Array.isArray(slide.tags) ? slide.tags : [],
      todoKeyword: slide.todoKeyword || undefined,
      priority: slide.priority || undefined,
    },
  };
}

export const orgAdapter = defineParserAdapter({
  parserType: "org",
  async probe({ file }) {
    return file.extension === "org";
  },
  async ingest({ buffer }) {
    return {
      rawContent: Buffer.from(buffer || Buffer.alloc(0)).toString("utf8"),
    };
  },
  async parse({ ingestion }) {
    return {
      documentTitle: extractOrgDocumentTitle(ingestion.rawContent),
      slides: splitOrgSlides(ingestion.rawContent),
    };
  },
  async normalize({ parsed, file, tikzRenderer, parseSettings }) {
    const slides = await normalizeMarkdownIntermediateSlides({
      sourceSlides: parsed.slides.map(toIntermediateOrgSlide),
      file,
      parserType: "org",
      tikzRenderer,
      parseSettings,
      decorateSlide: ({ sourceSlide }) => ({
        orgMeta: sourceSlide.orgMeta,
      }),
    });

    const normalized = {
      title: parsed.documentTitle || file.originalName,
      slides,
    };

    const validation = ParserValidationService.validateNormalizedOutput(
      normalized,
      "org",
    );
    if (!validation.success) {
      throw new Error(
        `Org adapter output validation failed: ${validation.error.message}`,
      );
    }

    return validation.data;
  },
  async collectAssets({ parsed }) {
    return collectMarkdownIntermediateAssets({
      sourceSlides: parsed.slides.map(toIntermediateOrgSlide),
    });
  },
  async emitDiagnostics() {
    return [];
  },
});
