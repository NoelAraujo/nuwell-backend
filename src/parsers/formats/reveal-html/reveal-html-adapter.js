import { defineParserAdapter } from "../../parser-adapter.js";
import { parseRevealHtmlToSlides } from "./reveal-html-parser.js";
import ParserValidationService from "../../shared/parser-validation.js";
import {
  collectMarkdownIntermediateAssets,
  normalizeMarkdownIntermediateSlides,
} from "../shared/markdown-intermediate.js";

function toIntermediateRevealSlide(slide) {
  return {
    title: slide.title || "",
    content: slide.content || "",
    isSubtopic: Boolean(slide.isSubtopic),
    revealMeta: {
      slideClass: slide.slideClass,
      dataAttributes: slide.dataAttributes,
    },
  };
}

export const revealHtmlAdapter = defineParserAdapter({
  parserType: "reveal-html",
  async probe({ file, buffer, ingestion }) {
    if (file.extension !== "html") return false;
    const content =
      ingestion?.rawContent ||
      Buffer.from(buffer || Buffer.alloc(0)).toString("utf8");
    return /<section/i.test(content) || /reveal/i.test(content);
  },
  async ingest({ buffer }) {
    return {
      rawContent: Buffer.from(buffer || Buffer.alloc(0)).toString("utf8"),
    };
  },
  async parse({ ingestion }) {
    return { slides: parseRevealHtmlToSlides(ingestion.rawContent) };
  },
  async normalize({ parsed, file, tikzRenderer, parseSettings }) {
    const slides = await normalizeMarkdownIntermediateSlides({
      sourceSlides: parsed.slides.map(toIntermediateRevealSlide),
      file,
      parserType: "reveal-html",
      tikzRenderer,
      parseSettings,
      decorateSlide: ({ sourceSlide }) => ({
        revealMeta: sourceSlide.revealMeta,
      }),
    });

    const normalized = {
      title: file.originalName,
      slides,
    };

    const validation = ParserValidationService.validateNormalizedOutput(
      normalized,
      "reveal-html",
    );
    if (!validation.success) {
      throw new Error(
        `Reveal HTML adapter output validation failed: ${validation.error.message}`,
      );
    }

    return validation.data;
  },
  async collectAssets({ parsed }) {
    return collectMarkdownIntermediateAssets({
      sourceSlides: parsed.slides.map(toIntermediateRevealSlide),
    });
  },
  async emitDiagnostics() {
    return [];
  },
});
