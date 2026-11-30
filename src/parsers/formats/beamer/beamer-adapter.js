import { defineParserAdapter } from "../../parser-adapter.js";
import { parseBeamerToSlides } from "./beamer-server-parser.js";
import {
  buildBeamerBatchFileLookup,
  collectBeamerSupportFiles,
  extractBeamerBibliographyTargets,
  findBeamerBatchFile,
} from "./batch-support.js";
import ParserValidationService from "../../shared/parser-validation.js";

const BEAMER_CITATION_COMMAND_RE =
  /\\[a-zA-Z]*cite[a-zA-Z*]*(?:\[[^\]]*\]){0,2}\{([^}]+)\}/;

function sourceHasBeamerCitations(sourceText) {
  return BEAMER_CITATION_COMMAND_RE.test(String(sourceText || ""));
}

function collectReferencedBibliographyTargets(sourceTexts = []) {
  const targets = new Set();

  for (const sourceText of Array.isArray(sourceTexts) ? sourceTexts : []) {
    for (const target of extractBeamerBibliographyTargets(sourceText)) {
      const normalizedTarget = String(target || "").trim();
      if (normalizedTarget) targets.add(normalizedTarget);
    }
  }

  return [...targets];
}

export const beamerAdapter = defineParserAdapter({
  parserType: "beamer",
  async probe({ file }) {
    return file.extension === "tex";
  },
  async ingest({ buffer }) {
    return {
      rawContent: Buffer.from(buffer || Buffer.alloc(0)).toString("utf8"),
    };
  },
  async parse({
    ingestion,
    file,
    batch,
    parseSettings,
    readBatchFileTextById,
    beamerSupport,
    beamerFileLookup,
    beamerTextCache,
  }) {
    const parserOptions = {
      filename: file?.originalName,
      uiLanguage: parseSettings?.language,
    };
    const bibliographyScanSources = [String(ingestion.rawContent || "")];
    let referencedBibliographyFiles = [];
    let resolvedBibliographyFiles = [];

    if (
      typeof readBatchFileTextById === "function" &&
      Array.isArray(batch?.files) &&
      batch.files.length > 0
    ) {
      const lookup =
        beamerFileLookup || buildBeamerBatchFileLookup(batch.files);
      const support =
        beamerSupport ||
        (await collectBeamerSupportFiles({
          sourceText: ingestion.rawContent,
          lookup,
          readTextByFileId: readBatchFileTextById,
          textCache: beamerTextCache,
        }));

      const inputContentsByFileId = new Map();
      for (const entry of support.inputFiles) {
        const text =
          support.textCache?.get(entry.fileId) ??
          (await readBatchFileTextById(entry.fileId));
        const normalizedText = String(text || "");
        inputContentsByFileId.set(entry.fileId, normalizedText);
        bibliographyScanSources.push(normalizedText);
      }

      const bibChunks = [];
      referencedBibliographyFiles = support.bibliographyFiles
        .map((entry) => String(entry.originalName || "").trim())
        .filter(Boolean);
      for (const entry of support.bibliographyFiles) {
        const text =
          support.textCache?.get(entry.fileId) ??
          (await readBatchFileTextById(entry.fileId));
        if (text) {
          bibChunks.push(String(text));
          resolvedBibliographyFiles.push(
            String(entry.originalName || "").trim() ||
              String(entry.fileId || "").trim(),
          );
        }
      }

      if (inputContentsByFileId.size > 0) {
        parserOptions.inputResolver = (requestedName) => {
          const matchedFile = findBeamerBatchFile(
            lookup,
            requestedName,
            ".tex",
          );
          if (!matchedFile?.fileId) return null;
          return inputContentsByFileId.get(matchedFile.fileId) || null;
        };
      }

      if (bibChunks.length > 0) {
        parserOptions.bibContent = bibChunks.join("\n\n");
      }
    }

    const bibliographyTargets = collectReferencedBibliographyTargets(
      bibliographyScanSources,
    );
    const hasCitationCommands = bibliographyScanSources.some(
      sourceHasBeamerCitations,
    );
    const missingBibliographyContent =
      !parserOptions.bibContent &&
      (hasCitationCommands || bibliographyTargets.length > 0);

    return {
      slides: parseBeamerToSlides(ingestion.rawContent, {
        ...parserOptions,
        returnDiagnostics: true,
      }).slides,
      bibliographyDiagnostics: {
        hasCitationCommands,
        bibliographyTargets,
        referencedBibliographyFiles,
        resolvedBibliographyFiles,
        missingBibliographyContent,
      },
    };
  },
  async normalize({ parsed, file }) {
    const slides = await Promise.all(
      parsed.slides.map(async (s, idx) => {
        // Safety net: strip any unreplaced @@ token markers that the parser
        // pipeline should have resolved (e.g. @@MATH_0@@, @@TIKZ_1@@).
        const safeContent = (s.content || "").replace(
          /@@[A-Z][A-Z0-9_]*_\d+@@/g,
          "",
        );

        return ParserValidationService.normalizeSlide(
          {
            type: s.type || "markdown",
            title: s.title || "",
            content: safeContent,
            isSubtopic: false,
            beamerMeta: {
              // TOC navigation context
              section: s.beamerTocSectionSlug
                ? s.beamerTocSectionSlug.replace(/-/g, " ") || undefined
                : undefined,
              subsection: s.beamerTocSubsectionSlug
                ? s.beamerTocSubsectionSlug.replace(/-/g, " ") || undefined
                : undefined,
              tocSectionSlug: s.beamerTocSectionSlug || undefined,
              tocSubsectionSlug: s.beamerTocSubsectionSlug || undefined,
              // Presentation-level frontmatter fields
              presentationTitle:
                (s.beamerMeta && s.beamerMeta.title) || undefined,
              author: (s.beamerMeta && s.beamerMeta.author) || undefined,
              institute: (s.beamerMeta && s.beamerMeta.institute) || undefined,
              date: (s.beamerMeta && s.beamerMeta.date) || undefined,
            },
            order: idx,
          },
          idx,
          "beamer",
        );
      }),
    );

    const normalized = {
      title: file.originalName,
      slides,
    };

    // Validate against unified contract before returning
    const validation = ParserValidationService.validateNormalizedOutput(
      normalized,
      "beamer",
    );
    if (!validation.success) {
      throw new Error(
        `Beamer adapter output validation failed: ${validation.error.message}`,
      );
    }

    return validation.data;
  },
  // Beamer image paths are external files not bundled in the .tex upload.
  // There are no bytes to register as assets at parse time; path rewrites must
  // be handled by the routes layer once the image files are available.
  async collectAssets() {
    return [];
  },

  async emitDiagnostics({ parsed }) {
    const diagnostics = [];

    // Collect every \includegraphics path referenced in the parsed slides so
    // the caller knows which external image files this presentation depends on.
    const imagePaths = new Set();
    for (const slide of parsed.slides || []) {
      const content = slide.content || "";
      for (const match of content.matchAll(
        /\\includegraphics(?:\[[^\]]*\])?\{([^}]+)\}/g,
      )) {
        imagePaths.add(match[1].trim());
      }
      // Also scan already-converted <img src="..."> so paths surfaced after
      // token restore are captured regardless of render order.
      for (const match of content.matchAll(/<img\s[^>]*src="([^"]+)"/g)) {
        imagePaths.add(match[1].trim());
      }
    }

    if (imagePaths.size > 0) {
      diagnostics.push({
        level: "info",
        code: "BEAMER_EXTERNAL_IMAGES",
        message: `Presentation references ${imagePaths.size} external image path(s). These must be resolved by the upload layer before serving.`,
        data: { paths: [...imagePaths] },
      });
    }

    const bibliographyDiagnostics = parsed?.bibliographyDiagnostics || null;
    if (bibliographyDiagnostics?.missingBibliographyContent) {
      const targets = Array.isArray(bibliographyDiagnostics.bibliographyTargets)
        ? bibliographyDiagnostics.bibliographyTargets.filter(Boolean)
        : [];
      const referencedFiles = Array.isArray(
        bibliographyDiagnostics.referencedBibliographyFiles,
      )
        ? bibliographyDiagnostics.referencedBibliographyFiles.filter(Boolean)
        : [];

      const expectedResources = targets.length
        ? targets.join(", ")
        : referencedFiles.length
          ? referencedFiles.join(", ")
          : ".bib";

      diagnostics.push({
        level: "warning",
        code: "BEAMER_MISSING_BIB_CONTENT",
        message: `Beamer source uses citations/bibliography commands, but no bibliography content was loaded. Upload the referenced .bib file (${expectedResources}) to resolve figure sources and per-slide references.`,
        data: {
          hasCitationCommands: Boolean(
            bibliographyDiagnostics.hasCitationCommands,
          ),
          bibliographyTargets: targets,
          referencedBibliographyFiles: referencedFiles,
          resolvedBibliographyFiles: Array.isArray(
            bibliographyDiagnostics.resolvedBibliographyFiles,
          )
            ? bibliographyDiagnostics.resolvedBibliographyFiles.filter(Boolean)
            : [],
        },
      });
    }

    return diagnostics;
  },
});
