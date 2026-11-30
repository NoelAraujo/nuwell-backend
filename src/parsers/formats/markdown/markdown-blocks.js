// Blocos especiais do markdown: figuras, diagramas e atividades inline.
// Extraído de markdown-adapter.js (refatoração mecânica, sem mudança de comportamento).

import { buildContentHash } from "../../../utils/file-utils.js";
import { OPEN_RESPONSE_DEFAULT_MAX_LENGTH } from "../../../utils/live-activity-defaults.js";
import { compileMarkdownToHtmlAsync } from "./markdown-compiler.js";
import { Stash } from "../../shared/stash.js";
import {
  buildFigureReferenceHtml,
  buildUnifiedFigureHtml,
  resolveFigureWord,
} from "../shared/figure-html.js";

// Monta os processors de diagrama ({ tikz, mermaid }) a partir dos renderers do
// contexto. Passado como 2º arg de compileMarkdownToHtmlAsync (aceita objeto).
function createDiagramProcessors({
  tikzRenderer,
  mermaidRenderer,
  parseSettings,
} = {}) {
  const processors = {};
  const renderMode = parseSettings?.tikzRenderMode || "render";
  if (typeof tikzRenderer === "function") {
    processors.tikz = async (code) => tikzRenderer(code, { renderMode });
  }
  if (typeof mermaidRenderer === "function") {
    processors.mermaid = async (code) => mermaidRenderer(code, { renderMode });
  }
  return Object.keys(processors).length ? processors : undefined;
}

function stripSingleParagraphWrapper(html) {
  const source = String(html || "").trim();
  const match = source.match(/^<p>([\s\S]*)<\/p>$/i);
  if (!match) return source;
  const inner = String(match[1] || "").trim();
  if (!inner || /<\/p>\s*<p>/i.test(inner)) return source;
  return inner;
}

function escapeMarkdownImageAlt(value) {
  return String(value || "imagem").replace(/\]/g, "\\]");
}

function parseExplicitFigureNumber(caption) {
  const plainText = String(caption || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/[*_`]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const match = plainText.match(/(?:^|\b)(?:figura|figure)\s+(\d+)\b/i);
  return match ? Number.parseInt(match[1], 10) : null;
}

function allocateFigureNumber(block, figureCounterRef) {
  const explicitNumber = parseExplicitFigureNumber(block?.caption || "");
  if (Number.isFinite(explicitNumber) && explicitNumber > 0) {
    if (figureCounterRef) {
      figureCounterRef.value = Math.max(
        Number(figureCounterRef.value || 0),
        explicitNumber,
      );
    }
    return explicitNumber;
  }

  if (!figureCounterRef) return null;
  figureCounterRef.value = Number(figureCounterRef.value || 0) + 1;
  return figureCounterRef.value;
}

function replaceFigureReferences(markdownContent, figureRefs, language = "") {
  if (!(figureRefs instanceof Map) || figureRefs.size === 0) {
    return String(markdownContent || "");
  }

  const figrefStash = new Stash("FIGREF_STASH");
  const stashToken = (value) => figrefStash.put(value);

  let source = String(markdownContent || "");
  source = source.replace(/```[\s\S]*?```/g, (match) => stashToken(match));
  source = source.replace(/`[^`\n]+`/g, (match) => stashToken(match));

  source = source.replace(/@fig:([A-Za-z0-9._:-]+)/g, (fullMatch, rawId) => {
    const normalizedId = String(rawId || "").startsWith("fig:")
      ? String(rawId || "")
      : `fig:${String(rawId || "")}`;
    const figureRef = figureRefs.get(normalizedId);
    if (!figureRef) return fullMatch;
    return (
      buildFigureReferenceHtml(
        figureRef.id,
        figureRef.number,
        resolveFigureWord("", language),
      ) || fullMatch
    );
  });

  // Órfão (índice fora de faixa) é removido, como na versão original
  // (`stash[Number(index)] || ""`): marcador visível no slide é pior que vazio.
  return figrefStash.restore(source).replace(/@@FIGREF_STASH_\d+@@/g, "");
}

async function buildFigureMarkdown(block, renderContext = {}) {
  const tikzProcessor = createDiagramProcessors(renderContext);
  const captionHtml = stripSingleParagraphWrapper(
    await compileMarkdownToHtmlAsync(block.caption || "", tikzProcessor),
  );
  const sourceHtml = block.source
    ? stripSingleParagraphWrapper(
        await compileMarkdownToHtmlAsync(block.source, tikzProcessor),
      )
    : "";
  return buildUnifiedFigureHtml({
    id: String(block.id || "").trim(),
    mediaMarkup: `![${escapeMarkdownImageAlt(block.alt || "imagem")}](${String(block.src || "").trim()})`,
    captionHtml,
    sourceHtml,
    sourceLabel: block.sourceLabel,
    figureNumber: renderContext.figureNumber,
    // The label word follows the lesson, not the parser: a deck in English used
    // to read "Figura 1" simply because it came from markdown.
    language: renderContext.parseSettings?.language || "",
    wrapperTag: "div",
    captionTag: "p",
    sourceTag: "p",
  });
}

function sanitizeInlineActivityKey(value) {
  return (
    String(value || "")
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "interactive"
  );
}

function buildInlineActivityKey({ file, slideIndex, ordinal, block }) {
  const type = String(block?.type || "activity").toLowerCase();
  const seed = [
    file.originalName || "markdown",
    slideIndex + 1,
    ordinal,
    type,
    String(
      block?.rawContent || block?.raw || block?.question || block?.prompt || "",
    ).trim(),
  ].join("::");

  return sanitizeInlineActivityKey(
    `${type}-${buildContentHash(seed).slice(0, 12)}`,
  );
}

function buildInlineActivityMount(activityKey, activityType) {
  const safeKey = sanitizeInlineActivityKey(activityKey);
  return `<div id="nuwell-inline-activity-${safeKey}" class="inline-interactive-activity-mount" data-inline-activity-key="${safeKey}" data-inline-activity-type="${activityType}"></div>`;
}

async function toInlineActivity(block, context) {
  const activityKey = buildInlineActivityKey(context);
  const tikzProcessor = createDiagramProcessors(context);

  if (block.type === "quiz") {
    return {
      id: activityKey,
      activityKey,
      type: "quiz",
      question: block.question,
      questionHtml: await compileMarkdownToHtmlAsync(
        block.question || "",
        tikzProcessor,
      ),
      options: Array.isArray(block.options) ? block.options : [],
      rawContent: block.rawContent || `:::quiz\n${block.raw || ""}\n:::`,
    };
  }

  if (block.type === "pool") {
    return {
      id: activityKey,
      activityKey,
      type: "pool",
      question: block.question,
      questionHtml: await compileMarkdownToHtmlAsync(
        block.question || "",
        tikzProcessor,
      ),
      options: Array.isArray(block.options) ? block.options : [],
      rawContent: block.rawContent || `:::pool\n${block.raw || ""}\n:::`,
    };
  }

  return {
    id: activityKey,
    activityKey,
    type: "open-response",
    prompt: block.prompt,
    promptHtml: await compileMarkdownToHtmlAsync(
      block.prompt || "",
      tikzProcessor,
    ),
    inputType: block.inputType || "text",
    maxLength: block.maxLength || OPEN_RESPONSE_DEFAULT_MAX_LENGTH,
    rawContent: block.rawContent || `:::open-response\n${block.raw || ""}\n:::`,
  };
}

export {
  allocateFigureNumber,
  buildFigureMarkdown,
  buildInlineActivityMount,
  replaceFigureReferences,
  toInlineActivity,
};
