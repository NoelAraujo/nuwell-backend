// Partes markdown: normalização em slides e coleta de assets referenciados.
// Extraído de markdown-adapter.js (refatoração mecânica, sem mudança de comportamento).

import { parseStructuredBlocks } from "../../structured-blocks.js";
import { transformStandaloneUrlLines } from "./markdown-document.js";
import {
  allocateFigureNumber,
  buildFigureMarkdown,
  buildInlineActivityMount,
  toInlineActivity,
} from "./markdown-blocks.js";

function deriveSlideTitle(markdown) {
  const source = String(markdown || "");
  // Strip fenced code blocks and inline code so comments inside code don't
  // accidentally become slide titles (e.g. "# comentário" in Python).
  const withoutCode = source
    .replace(/```[\s\S]*?```/g, "")
    .replace(/`[^`\n]+`/g, "");
  const lines = withoutCode.split("\n");
  const headingLine = lines.find((line) => /^#{1,6}\s+/.test(line.trim()));
  if (headingLine) return headingLine.replace(/^#{1,6}\s+/, "").trim();
  const firstText = lines.find((line) => {
    const trimmed = line.trim();
    return (
      trimmed &&
      !trimmed.startsWith(":::") &&
      !trimmed.startsWith("---") &&
      !trimmed.startsWith("===")
    );
  });
  if (!firstText) return "";
  return firstText
    .trim()
    .replace(/^[*_~`#>\s]+|[*_~`#>\s]+$/g, "")
    .slice(0, 64);
}

function buildClockSlide({ block, part, order }) {
  const minutes = Number(block.duration || 0);
  return {
    type: "clock",
    title: block.title || deriveSlideTitle(part.content) || "Cronometro",
    content: block.rawContent || "",
    htmlContent: "",
    clock: {
      duration: Math.max(0, Math.round(minutes * 60)),
      title: block.title || "",
      mode: block.mode || "timer",
      note: block.note || undefined,
      kicker: block.kicker || undefined,
      bullets:
        Array.isArray(block.bullets) && block.bullets.length
          ? block.bullets
          : undefined,
    },
    isSubtopic: Boolean(part.isSubtopic),
    order,
  };
}

function buildCodeSlide({ block, part, order }) {
  const code = String(block.tikzCode || "").trim();
  return {
    type: "code",
    title: deriveSlideTitle(part.content),
    content: code,
    htmlContent: "",
    isSubtopic: Boolean(part.isSubtopic),
    order,
  };
}

async function normalizeMarkdownPartToSlides({
  part,
  file,
  partIndex,
  tikzRenderer,
  mermaidRenderer,
  parseSettings,
}) {
  // Promove linhas standalone de URL a sintaxe de imagem ANTES do
  // parseStructuredBlocks para que o resto do pipeline (figure extraction,
  // slide splitting, asset resolver) trate o URL como imagem.
  const transformedContent = transformStandaloneUrlLines(part.content || "");
  const blocks = Array.isArray(part.blocks)
    ? part.blocks
    : parseStructuredBlocks(transformedContent);
  const slides = [];
  const markdownSegments = [];
  let inlineActivities = [];
  let inlineOrdinal = 0;
  let headerData = null;
  const figureCounterRef = parseSettings?.figureCounterRef;
  const figureRefs = parseSettings?.figureRefs;

  async function flushMarkdown() {
    const markdownContent = markdownSegments.join("\n\n").trim();
    if (!markdownContent) {
      markdownSegments.length = 0;
      inlineActivities = [];
      return;
    }

    slides.push({
      type: "markdown",
      title:
        deriveSlideTitle(part.content) ||
        (inlineActivities.length ? "Atividade Interativa" : "Slide"),
      content: markdownContent,
      inlineActivities: inlineActivities.length ? inlineActivities : undefined,
      isSubtopic: Boolean(part.isSubtopic),
      order: partIndex * 1000 + slides.length,
    });

    markdownSegments.length = 0;
    inlineActivities = [];
  }

  for (const block of blocks) {
    if (block.type === "header") {
      if (!headerData) headerData = block.data;
      continue;
    }

    if (block.type === "quiz" && block.question && block.options?.length >= 2) {
      inlineOrdinal += 1;
      const activity = await toInlineActivity(block, {
        file,
        slideIndex: partIndex,
        ordinal: inlineOrdinal,
        block,
        tikzRenderer,
        mermaidRenderer,
        parseSettings,
      });
      inlineActivities.push(activity);
      markdownSegments.push(
        buildInlineActivityMount(activity.activityKey, "quiz"),
      );
      continue;
    }

    if (block.type === "pool" && block.question && block.options?.length >= 2) {
      inlineOrdinal += 1;
      const activity = await toInlineActivity(block, {
        file,
        slideIndex: partIndex,
        ordinal: inlineOrdinal,
        block,
        tikzRenderer,
        mermaidRenderer,
        parseSettings,
      });
      inlineActivities.push(activity);
      markdownSegments.push(
        buildInlineActivityMount(activity.activityKey, "pool"),
      );
      continue;
    }

    if (block.type === "open-response" && block.prompt) {
      inlineOrdinal += 1;
      const activity = await toInlineActivity(block, {
        file,
        slideIndex: partIndex,
        ordinal: inlineOrdinal,
        block,
        tikzRenderer,
        mermaidRenderer,
        parseSettings,
      });
      inlineActivities.push(activity);
      markdownSegments.push(
        buildInlineActivityMount(activity.activityKey, "open-response"),
      );
      continue;
    }

    if (block.type === "figure" && block.src && block.caption) {
      const figureNumber = allocateFigureNumber(block, figureCounterRef);
      if (
        figureRefs instanceof Map &&
        block.id &&
        Number.isFinite(figureNumber) &&
        figureNumber > 0
      ) {
        figureRefs.set(String(block.id).trim(), {
          id: String(block.id).trim(),
          number: figureNumber,
        });
      }
      markdownSegments.push(
        await buildFigureMarkdown(block, {
          tikzRenderer,
          mermaidRenderer,
          parseSettings,
          figureNumber,
        }),
      );
      continue;
    }

    if (block.type === "clock" && Number.isFinite(Number(block.duration))) {
      await flushMarkdown();
      slides.push(
        buildClockSlide({
          block,
          part,
          order: partIndex * 1000 + slides.length,
        }),
      );
      continue;
    }

    if (block.type === "tikz-typing" && String(block.tikzCode || "").trim()) {
      await flushMarkdown();
      slides.push(
        buildCodeSlide({
          block,
          part,
          order: partIndex * 1000 + slides.length,
        }),
      );
      continue;
    }

    const markdown = String(block.content || "").trim();
    if (markdown) markdownSegments.push(markdown);
  }

  await flushMarkdown();

  // sourceRange só é seguro quando a parte mapeia 1:1 num único slide
  // markdown: slides sintéticos (clock, tikz-typing) ou várias partes por
  // slide não têm uma fatia original única correspondente, então o range fica
  // ausente (nunca inventado).
  const partSourceRange = part.sourceRange;
  if (partSourceRange && slides.length === 1 && slides[0].type === "markdown") {
    slides[0].sourceRange = partSourceRange;
  }

  return { slides, headerData };
}

/**
 * Maps the raw `:::header` payload (title/name/institution/email) onto the
 * canonical cover-metadata shape the presentation wrapper understands. Empty
 * fields are dropped so they never overwrite a professor's own cover data.
 *
 * @param {{title?: string, name?: string, institution?: string, email?: string}|null|undefined} headerData
 * @returns {{title?: string, professorName?: string, institutionName?: string, professorEmail?: string}|null}
 */

function collectMarkdownAssetNames(markdown) {
  const refs = new Set();
  const source = String(markdown || "");

  for (const match of source.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)) {
    const value = String(match[1] || "").trim();
    if (value) refs.add(value);
  }

  for (const match of source.matchAll(
    /<(?:img|video|source)\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi,
  )) {
    const value = String(match[1] || "").trim();
    if (value) refs.add(value);
  }

  return Array.from(refs);
}

function collectDirectiveSourceRefs(markdown) {
  const refs = new Set();
  const source = String(markdown || "");
  const directivePattern = /:::(table|video)\b([\s\S]*?):::/gi;
  let match;

  while ((match = directivePattern.exec(source)) !== null) {
    const block = String(match[0] || "");
    const headerLine = block.split("\n")[0] || "";
    const headerSource = headerLine.match(
      /\b(?:source|src|arquivo|file|csv)\s*=\s*([^\s]+)/i,
    )?.[1];
    if (headerSource) {
      refs.add(
        String(headerSource)
          .trim()
          .replace(/^['"]+|['"]+$/g, ""),
      );
    }

    for (const sourceMatch of block.matchAll(
      /(?:^|\n)\s*(?:source|src|arquivo|file|csv)\s*:\s*([^\n]+)/gi,
    )) {
      const ref = String(sourceMatch[1] || "")
        .trim()
        .replace(/^['"]+|['"]+$/g, "");
      if (ref) refs.add(ref);
    }
  }

  return Array.from(refs);
}

function collectPartAssetNames(part) {
  const refs = new Set();
  // Mesma transformacao aplicada em normalizeMarkdownPartToSlides para que
  // URLs standalone sejam contados como assets de imagem.
  const transformedContent = transformStandaloneUrlLines(part?.content || "");
  const blocks = Array.isArray(part?.blocks)
    ? part.blocks
    : parseStructuredBlocks(transformedContent);

  for (const block of blocks) {
    if (block?.type === "figure") {
      const src = String(block.src || "").trim();
      if (src) refs.add(src);
      continue;
    }

    if (block?.type === "quiz") {
      for (const assetName of collectMarkdownAssetNames(
        block?.question || "",
      )) {
        refs.add(assetName);
      }
      continue;
    }

    if (block?.type === "open-response") {
      for (const assetName of collectMarkdownAssetNames(block?.prompt || "")) {
        refs.add(assetName);
      }
      continue;
    }

    for (const assetName of collectMarkdownAssetNames(block?.content || "")) {
      refs.add(assetName);
    }
  }

  return Array.from(refs);
}

export {
  collectDirectiveSourceRefs,
  collectPartAssetNames,
  normalizeMarkdownPartToSlides,
};
