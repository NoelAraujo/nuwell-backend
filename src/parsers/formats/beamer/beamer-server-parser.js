import { resolveInputs, extractMacros, expandMacros } from "./macros.js";
import { extractBeamerNamedColors } from "./colors.js";
import { cleanupBeamerText } from "./text-cleanup.js";
import { getDefaultLstLanguage, sanitizeFileBasename } from "./code-blocks.js";
import {
  convertBeamerBodyToMarkdown,
  extractLatexCommandArgument,
} from "./block-converters.js";
import {
  splitIncludeGraphicsOptions,
  normalizeCssLengthFromTeX,
  parseTrimValues,
  buildIncludeGraphicsHtml,
} from "./graphics.js";
import { buildSlideRefBarHtml } from "./cite-resolver.js";

import {
  extractBeamerDocumentTitle,
  extractBeamerFrontMatter,
  stripNonTextFrontMatterContent,
} from "./beamer-front-matter.js";

import {
  extractBeamerOutline,
  normalizeBeamerTocSlug,
  extractBeamerOutlineCommands,
  getBeamerOutlineContextAt,
  buildBeamerTocMarkdown,
} from "./beamer-outline.js";

import {
  normalizeOldStyleFrames,
  isBibliographyPlaceholderFrame,
  extractLatexDocumentBody,
  extractLeadingBraceGroup,
} from "./beamer-frames.js";
import { processBeamerBibliography } from "./beamer-bibliography.js";

function parseBeamerToSlides(content, options = {}) {
  let source = String(content || "").replace(/\r\n/g, "\n");

  // Diagnostics context: receiver mutavel para ParseDiagnostic emitido
  // por protectLatexMath via cleanupBeamerText. Inicializado lazy pelo
  // emit() — nao cria campo se nao houver emissao. Quando o caller
  // pede diagnostics via options.returnDiagnostics, o array populado
  // e devolvido junto com os slides. Back-compat: callers sem
  // returnDiagnostics continuam recebendo apenas o array de slides.
  const diagnosticsCtx = {};

  // Step 1: Resolve \input commands
  if (options.baseDir || typeof options.inputResolver === "function") {
    source = resolveInputs(source, options.baseDir, options.inputResolver);
  }

  // Step 1c: Strip LaTeX % comments so that commented-out \title, \section,
  // \frame etc. are not treated as real content by any downstream parser.
  // Must run after resolveInputs (so included files are also stripped) but
  // before normalizeOldStyleFrames and all structural extraction functions.
  source = source.replace(/(?<!\\)%.*$/gm, "");

  // Step 1b: Normalize \frame{...} shorthand across all merged content
  // (runs after resolveInputs so included files are also normalized)
  source = normalizeOldStyleFrames(source);

  // Step 2: Extract macros and colors
  const extracted = extractMacros(source);

  // Step 3: Expand macros
  source = expandMacros(source, extracted.macros);

  const filename = String(options.filename || "beamer.tex");
  const defaultTitle = String(
    options.defaultTitle || filename.replace(/\.tex$/i, "") || "Beamer",
  );
  const frameRegex = /\\begin\{frame\}(?:\[[^\]]*\])?([\s\S]*?)\\end\{frame\}/g;
  const defaultLstLanguage = getDefaultLstLanguage(source);
  const namedColors = extractBeamerNamedColors(source);
  const beamerFrontMatter = extractBeamerFrontMatter(source, { namedColors });
  const extractedDocTitle = beamerFrontMatter.title || "";
  const beamerDisplayName =
    String(extractedDocTitle || defaultTitle || "").trim() || defaultTitle;
  const fileBaseName = sanitizeFileBasename(
    extractedDocTitle || filename || "beamer.tex",
  );
  const beamerTocMarkdown = buildBeamerTocMarkdown(source, { namedColors });
  const beamerOutlineCommands = extractBeamerOutlineCommands(source, {
    namedColors,
  });

  // --- Citation Parsing Logic ---
  const {
    processedSource,
    bibStyle,
    citationNumbers,
    alphaLabels,
    bibMap,
    frameCiteKeysMap,
  } = processBeamerBibliography(source, options);

  const slides = [];
  const figureCounterRef = { value: 0 };
  let match;
  let frameIndex = 1;
  let matchPosition = 0;

  while ((match = frameRegex.exec(processedSource)) !== null) {
    const currentMatchPos = matchPosition++;
    const frameRaw = match[1] || "";

    // Skip titlepage frame — the site cover already shows this info
    if (/\\titlepage\b/.test(frameRaw) || /\\maketitle\b/.test(frameRaw)) {
      frameIndex += 1;
      continue;
    }

    const titleArg = extractLatexCommandArgument(
      frameRaw,
      /\\frametitle\s*\{/i,
    );
    let bodyWithoutTitle = titleArg
      ? (
          frameRaw.slice(0, titleArg.start) + frameRaw.slice(titleArg.end)
        ).trim()
      : frameRaw.trim();

    let frameTitle = titleArg
      ? cleanupBeamerText(titleArg.value, { diagnostics: diagnosticsCtx })
      : "";

    if (!frameTitle) {
      // `\begin{frame}{Título}` stores the title in a leading brace group.
      // A plain `^\s*\{([^{}\n]+)\}` regex is not enough: titles that document
      // LaTeX syntax contain escaped braces, e.g.
      //   {Sintaxe 2: Com \textbackslash text\{Max \} e \textbackslash text\{sujeito a\}}
      // The `[^{}\n]+` class stops at the first `\{`, fails to match, and the
      // title is then silently dropped — the frame falls back to
      // "<file> (Frame N)". Scan braces with proper nesting (skipping escaped
      // `\{`/`\}`) so such titles are recovered intact.
      const braceTitle = extractLeadingBraceGroup(bodyWithoutTitle);
      if (braceTitle) {
        frameTitle = cleanupBeamerText(braceTitle.value, {
          diagnostics: diagnosticsCtx,
        });
        bodyWithoutTitle = bodyWithoutTitle.slice(braceTitle.end).trim();
      }
    }

    // renderTitle is what appears as H1 in the slide content.
    // frameTitle is used for internal metadata (slide list, etc.)
    // When there is no \frametitle, we don't render a heading inside the slide.
    const hasExplicitTitle = !!frameTitle;
    if (!frameTitle) {
      frameTitle = `${defaultTitle} (Frame ${frameIndex})`;
    }
    const renderTitle = hasExplicitTitle ? frameTitle : "";

    // Skip frames whose body is empty after bibliography commands were stripped.
    // This handles \printbibliography, \bibliography{}, \bibliographystyle{} + \bibliography{},
    // etc. — any frame that was purely a bibliography placeholder.
    const frameCiteKeys = frameCiteKeysMap.get(currentMatchPos) || [];
    const outlineContext = getBeamerOutlineContextAt(
      beamerOutlineCommands,
      match.index,
    );
    const beamerTocSectionSlug = normalizeBeamerTocSlug(
      outlineContext.section || "",
    );
    const beamerTocSubsectionSlug = normalizeBeamerTocSlug(
      outlineContext.subsection || "",
    );

    const bodyWithResolvedToc = bodyWithoutTitle.replace(
      /\\tableofcontents(?:\[[^\]]*\])?/g,
      () => {
        return beamerTocMarkdown || "*(Sem seções definidas)*";
      },
    );

    const markdownBody = convertBeamerBodyToMarkdown(bodyWithResolvedToc, {
      // diagnostics ctx propagado para cleanupBeamerText dentro do body
      // (block-converters.js repassa `options` para cleanupBeamerText,
      // que reconhece `options.diagnostics` desde o PR #12).
      diagnostics: diagnosticsCtx,
      namedColors,
      defaultLstLanguage,
      figureCounterRef,
      uiLanguage: String(options.uiLanguage || "")
        .trim()
        .toLowerCase(),
    });

    if (
      String(markdownBody || "").trim() === "" &&
      frameCiteKeys.length === 0 &&
      (isBibliographyPlaceholderFrame(bodyWithoutTitle) ||
        (options.bibContent && options.perSlideRefs !== false))
    ) {
      frameIndex += 1;
      continue;
    }

    const refBarHtml = buildSlideRefBarHtml(
      frameCiteKeys,
      bibMap,
      bibStyle,
      citationNumbers,
      alphaLabels,
      diagnosticsCtx,
    );
    const markdownContent = renderTitle
      ? markdownBody
        ? `# ${renderTitle}\n\n${markdownBody}${refBarHtml}`
        : `# ${renderTitle}${refBarHtml}`
      : markdownBody
        ? `${markdownBody}${refBarHtml}`
        : refBarHtml || "";

    slides.push({
      type: "markdown",
      title: frameTitle,
      filename: `${fileBaseName}.md`,
      displayName: beamerDisplayName,
      beamerMeta: beamerFrontMatter,
      beamerTocSectionSlug,
      beamerTocSubsectionSlug,
      content: markdownContent,
    });

    frameIndex += 1;
  }
  if (slides.length > 0) {
    return options.returnDiagnostics
      ? { slides, diagnostics: diagnosticsCtx.diagnostics ?? [] }
      : slides;
  }

  let fallbackContent;
  const hasFrames = /\\begin\{frame\}|\\frame\s*(\[[^\]]*\])?\s*\{/i.test(
    source,
  );
  const isStandaloneTikz =
    !hasFrames &&
    (/\\begin\{(tikzpicture|circuitikz|axis|semilogxaxis|semilogyaxis|loglogaxis|polaraxis|groupplot|smithchart|ternaryaxis)\}/i.test(
      source,
    ) ||
      /\\documentclass\{standalone\}/i.test(source));
  if (isStandaloneTikz) {
    fallbackContent = `\`\`\`tikz\n${source.trim()}\n\`\`\``;
  } else {
    // No frames: this is a plain LaTeX document (article, report...). Only the
    // body is content — the preamble would otherwise reach cleanupBeamerText,
    // whose generic \cmd{arg} rules turn `\documentclass{article}` into
    // "article" and `\usepackage[utf8]{inputenc}` into "[utf8]inputenc".
    // Everything that genuinely needs the preamble (macros, \definecolor,
    // front matter, outline) already read it from `source` further up.
    // The standalone-TikZ branch above deliberately keeps the preamble, since
    // LaTeX needs it to compile the picture.
    fallbackContent = cleanupBeamerText(extractLatexDocumentBody(source), {
      namedColors,
      diagnostics: diagnosticsCtx,
    });
  }
  const fallbackSlides = [
    {
      type: "markdown",
      title: defaultTitle,
      filename: `${fileBaseName}.md`,
      displayName: beamerDisplayName,
      beamerMeta: beamerFrontMatter,
      content: `# ${defaultTitle}\n\n${fallbackContent}`,
    },
  ];

  // Wrap final result if caller pediu diagnostics.
  // Back-compat: callers que nao passam returnDiagnostics continuam
  // recebendo o array de slides puro.
  return options.returnDiagnostics
    ? { slides: fallbackSlides, diagnostics: diagnosticsCtx.diagnostics ?? [] }
    : fallbackSlides;
}

export {
  parseBeamerToSlides,
  extractBeamerFrontMatter,
  extractBeamerDocumentTitle,
  sanitizeFileBasename,
  // Internal helpers exported for testing
  extractBeamerOutline as _extractBeamerOutline,
  extractBeamerOutlineCommands as _extractBeamerOutlineCommands,
  getBeamerOutlineContextAt as _getBeamerOutlineContextAt,
  buildBeamerTocMarkdown as _buildBeamerTocMarkdown,
  stripNonTextFrontMatterContent as _stripNonTextFrontMatterContent,
  normalizeOldStyleFrames as _normalizeOldStyleFrames,
  extractLatexDocumentBody as _extractLatexDocumentBody,
  buildIncludeGraphicsHtml as _buildIncludeGraphicsHtml,
  cleanupBeamerText as _cleanupBeamerText,
  splitIncludeGraphicsOptions as _splitIncludeGraphicsOptions,
  normalizeCssLengthFromTeX as _normalizeCssLengthFromTeX,
  parseTrimValues as _parseTrimValues,
};
