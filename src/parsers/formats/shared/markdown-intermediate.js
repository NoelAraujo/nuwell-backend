import ParserValidationService from "../../shared/parser-validation.js";
import { markdownAdapter } from "../markdown/markdown-adapter.js";

function getMarkdownIntermediateContent(sourceSlide) {
  return String(
    sourceSlide?.content || sourceSlide?.markdown || sourceSlide?.html || "",
  ).trim();
}

function buildDelegatedFile(file, sourceSlide, sourceIndex) {
  const sourceTitle = String(sourceSlide?.title || "").trim();
  const baseName =
    sourceTitle || file?.originalName || `slide-${sourceIndex + 1}`;

  return {
    ...file,
    originalName: `${baseName}.md`,
    extension: "md",
    mimeType: "text/markdown",
  };
}

function buildFallbackSlide({ sourceSlide, sourceIndex, parserType }) {
  return ParserValidationService.normalizeSlide(
    {
      type: "markdown",
      title:
        String(sourceSlide?.title || "").trim() || `Slide ${sourceIndex + 1}`,
      content: getMarkdownIntermediateContent(sourceSlide),
      isSubtopic: Boolean(sourceSlide?.isSubtopic),
      order: sourceIndex,
    },
    sourceIndex,
    parserType,
  );
}

function resolveDelegatedSlideTitle(slide, sourceSlide, sourceIndex) {
  const sourceTitle = String(sourceSlide?.title || "").trim();
  const delegatedTitle = String(slide?.title || "").trim();
  const clockTitle = String(slide?.clock?.title || "").trim();

  if (slide?.type === "clock" && clockTitle) return clockTitle;
  if (slide?.type === "markdown" && sourceTitle) return sourceTitle;
  if (delegatedTitle) return delegatedTitle;
  if (sourceTitle) return sourceTitle;
  return `Slide ${sourceIndex + 1}`;
}

export function dedupeAssetDescriptors(assets = []) {
  const seen = new Set();
  const deduped = [];

  for (const asset of Array.isArray(assets) ? assets : []) {
    const key = [
      String(asset?.assetId || "").trim(),
      String(asset?.name || "").trim(),
      String(asset?.resolvedUrl || "").trim(),
      String(asset?.mimeType || "").trim(),
    ].join("::");

    if (!key || seen.has(key)) continue;
    seen.add(key);
    deduped.push(asset);
  }

  return deduped;
}

export async function normalizeMarkdownIntermediateSlides({
  sourceSlides = [],
  file,
  parserType,
  tikzRenderer,
  parseSettings,
  decorateSlide,
} = {}) {
  const normalizedSlides = [];

  for (
    let sourceIndex = 0;
    sourceIndex < sourceSlides.length;
    sourceIndex += 1
  ) {
    const sourceSlide = sourceSlides[sourceIndex];
    const rawContent = getMarkdownIntermediateContent(sourceSlide);

    let delegatedSlides = [];
    if (rawContent) {
      const parsed = await markdownAdapter.parse({
        ingestion: { rawContent },
      });
      const delegated = await markdownAdapter.normalize({
        parsed,
        file: buildDelegatedFile(file, sourceSlide, sourceIndex),
        tikzRenderer,
        parseSettings,
      });
      delegatedSlides = Array.isArray(delegated?.slides)
        ? delegated.slides
        : [];
    }

    const effectiveSlides = delegatedSlides.length
      ? delegatedSlides
      : [buildFallbackSlide({ sourceSlide, sourceIndex, parserType })];

    for (
      let delegatedIndex = 0;
      delegatedIndex < effectiveSlides.length;
      delegatedIndex += 1
    ) {
      const delegatedSlide = effectiveSlides[delegatedIndex];
      const extra =
        typeof decorateSlide === "function"
          ? decorateSlide({
              slide: delegatedSlide,
              sourceSlide,
              sourceIndex,
              delegatedIndex,
            }) || {}
          : {};

      normalizedSlides.push(
        ParserValidationService.normalizeSlide(
          {
            ...delegatedSlide,
            ...extra,
            title: resolveDelegatedSlideTitle(
              delegatedSlide,
              sourceSlide,
              sourceIndex,
            ),
            isSubtopic: Boolean(
              sourceSlide?.isSubtopic || delegatedSlide?.isSubtopic,
            ),
            order: normalizedSlides.length,
          },
          normalizedSlides.length,
          parserType,
        ),
      );
    }
  }

  return normalizedSlides;
}

export async function collectMarkdownIntermediateAssets({
  sourceSlides = [],
} = {}) {
  const collectedAssets = [];

  for (const sourceSlide of Array.isArray(sourceSlides) ? sourceSlides : []) {
    const rawContent = getMarkdownIntermediateContent(sourceSlide);
    if (!rawContent) continue;

    const parsed = await markdownAdapter.parse({
      ingestion: { rawContent },
    });
    collectedAssets.push(...(await markdownAdapter.collectAssets({ parsed })));
  }

  return dedupeAssetDescriptors(collectedAssets);
}
