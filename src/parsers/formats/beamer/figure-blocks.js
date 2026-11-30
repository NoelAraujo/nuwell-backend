import { cleanupBeamerText } from "./text-cleanup.js";
import {
  buildIncludeGraphicsHtml,
  normalizeCssLengthFromTeX,
} from "./graphics.js";
import { buildUnifiedFigureHtml } from "../shared/figure-html.js";
import {
  extractLatexCommandArgument,
  removeExtractedArgument,
} from "./latex-arguments.js";

/**
 * Removes a one-line `Fonte:`/`Source:` prefix from already-cleaned markdown text.
 *
 * Input: one cleaned line that may still contain markdown or lightweight HTML.
 * Output: the extracted source text, or an empty string when the line is not a
 * source/attribution line.
 *
 * @param {string} textLine
 * @returns {string}
 */
export function stripOneLineSourcePrefix(textLine) {
  const line = String(textLine || "").trim();
  if (!line) return "";

  // \footnotesize and similar LaTeX size commands may become a wrapping
  // <span ...>...</span> after cleanup. Unwrap common one-line wrappers so
  // Fonte/Source detection stays stable.
  const normalizedLine = line
    .replace(/^<span[^>]*>\s*/i, "")
    .replace(/\s*<\/span>\s*$/i, "")
    .trim();

  const htmlStrongMatch = normalizedLine.match(
    /^\s*<strong>\s*(?:Fonte|Source)\s*[:-]?\s*<\/strong>\s*(.*)$/i,
  );
  if (htmlStrongMatch) {
    return String(htmlStrongMatch[1] || "").trim();
  }

  const markdownStrongMatch = normalizedLine.match(
    /^\s*\*\*\s*(?:Fonte|Source)\s*[:-]?\s*\*\*\s*(.*)$/i,
  );
  if (markdownStrongMatch) {
    return String(markdownStrongMatch[1] || "").trim();
  }

  const plainMatch = normalizedLine.match(
    /^\s*(?:Fonte|Source)\s*[:-]?\s*(.*)$/i,
  );
  if (plainMatch) {
    return String(plainMatch[1] || "").trim();
  }

  return "";
}

/**
 * Extracts the first standalone source line from markdown-ish figure text.
 *
 * Input: multiline markdown text.
 * Output: `{ source, remainder }`, where `source` is the extracted attribution
 * and `remainder` is the remaining content with excessive blank lines collapsed.
 *
 * @param {string} markdownText
 * @returns {{ source: string, remainder: string }}
 */
export function extractSourceFromMarkdownText(markdownText) {
  const lines = String(markdownText || "").split("\n");
  let extractedSource = "";
  const keptLines = [];

  for (const rawLine of lines) {
    const cleanLine = String(rawLine || "").trim();
    if (!cleanLine) {
      keptLines.push(rawLine);
      continue;
    }

    const sourceRemainder = stripOneLineSourcePrefix(cleanLine);
    if (!extractedSource && sourceRemainder) {
      extractedSource = sourceRemainder;
      continue;
    }

    keptLines.push(rawLine);
  }

  return {
    source: extractedSource,
    remainder: keptLines
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim(),
  };
}

export function extractFigureTextParts(sourceText, options = {}) {
  let working = String(sourceText || "");
  let captionText = "";
  let sourceTextValue = "";

  const captionArg =
    extractLatexCommandArgument(working, /\\caption(?:\[[^\]]*\])?\s*\{/i) ||
    extractLatexCommandArgument(
      working,
      /\\captionof\s*\{\s*figure\s*\}\s*\{/i,
    );
  if (captionArg) {
    captionText = cleanupBeamerText(captionArg.value, options);
    working = removeExtractedArgument(working, captionArg);
  }

  const sourceArg = extractLatexCommandArgument(
    working,
    /\\(?:fonte|source)\s*\{/i,
  );
  if (sourceArg) {
    sourceTextValue = cleanupBeamerText(sourceArg.value, options);
    working = removeExtractedArgument(working, sourceArg);
  }

  const captionStarArg = extractLatexCommandArgument(
    working,
    /\\caption\*\s*\{/i,
  );
  if (captionStarArg) {
    const captionStarText = cleanupBeamerText(captionStarArg.value, options);
    const captionStarSource = stripOneLineSourcePrefix(captionStarText);
    if (!sourceTextValue && captionStarSource) {
      sourceTextValue = captionStarSource;
    } else if (!captionText && captionStarText) {
      captionText = captionStarText;
    }
    working = removeExtractedArgument(working, captionStarArg);
  }

  return {
    working,
    captionText,
    sourceText: sourceTextValue,
  };
}

export function extractFigureLabelId(sourceText) {
  const match = String(sourceText || "").match(/\\label\{([^}]+)\}/i);
  return match ? String(match[1] || "").trim() : "";
}

export function buildFigureGridTemplate(widthSpecs, itemCount) {
  const normalizedWidths = (Array.isArray(widthSpecs) ? widthSpecs : [])
    .map((spec) => normalizeCssLengthFromTeX(spec))
    .filter((value) => value && value.endsWith("%"));

  if (normalizedWidths.length) {
    const firstRow = [];
    let cumulativePercent = 0;

    for (const widthText of normalizedWidths) {
      const percentValue = Number.parseFloat(widthText);
      if (!Number.isFinite(percentValue) || percentValue <= 0) break;
      if (firstRow.length && cumulativePercent + percentValue > 104) break;
      firstRow.push(widthText);
      cumulativePercent += percentValue;
    }

    if (firstRow.length) {
      return firstRow.join(" ");
    }
  }

  if (itemCount === 3) return "repeat(3, minmax(0, 1fr))";
  if (itemCount >= 4) return "repeat(2, minmax(0, 1fr))";
  return `repeat(${Math.max(1, itemCount)}, minmax(0, 1fr))`;
}

export function convertBeamerFigureBlock(figureBody, options = {}) {
  let working = String(figureBody || "");
  const imageHtmlList = [];
  const minipageItems = [];
  const figureId = extractFigureLabelId(working);

  working = working.replace(
    /\\begin\{minipage\}(?:\[[^\]]*\])?\{([^}]*)\}([\s\S]*?)\\end\{minipage\}/g,
    (fullMatch, widthSpec, minipageBody) => {
      let innerWorking = String(minipageBody || "");
      const localImages = [];

      innerWorking = innerWorking.replace(
        /\\includegraphics(?:\[([^\]]*)\])?\{([^}]*)\}/g,
        (_, rawOptions, imagePath) => {
          const html = buildIncludeGraphicsHtml(rawOptions, imagePath);
          if (html) localImages.push(html);
          return "";
        },
      );

      if (!localImages.length) return fullMatch;

      const extractedParts = extractFigureTextParts(innerWorking, options);
      innerWorking = extractedParts.working
        .replace(/\\label\{[^}]*\}/g, "")
        .replace(/\\centering/g, "")
        .replace(/\\hfill/g, "")
        .trim();

      const residualMarkdown = cleanupBeamerText(innerWorking, options);
      const extractedResidual = extractSourceFromMarkdownText(residualMarkdown);
      const itemCaption =
        extractedParts.captionText || extractedResidual.remainder || "";
      const itemSource =
        extractedParts.sourceText || extractedResidual.source || "";

      minipageItems.push({
        widthSpec: String(widthSpec || "").trim(),
        images: localImages,
        captionText: itemCaption,
        sourceText: itemSource,
      });
      return "";
    },
  );

  working = working.replace(
    /\\includegraphics(?:\[([^\]]*)\])?\{([^}]*)\}/g,
    (_, rawOptions, imagePath) => {
      const html = buildIncludeGraphicsHtml(rawOptions, imagePath);
      if (html) imageHtmlList.push(html);
      return "";
    },
  );

  if (!imageHtmlList.length && !minipageItems.length) {
    return cleanupBeamerText(figureBody, options);
  }

  const extractedFigureParts = extractFigureTextParts(working, options);
  working = extractedFigureParts.working
    .replace(/\\label\{[^}]*\}/g, "")
    .replace(/\\begin\{minipage\}(?:\[[^\]]*\])?\{[^}]*\}/g, "")
    .replace(/\\end\{minipage\}/g, "")
    .replace(/\\hfill/g, "")
    .replace(/\\centering/g, "")
    .trim();

  let captionText = extractedFigureParts.captionText;
  let sourceText = extractedFigureParts.sourceText;

  const residualMarkdown = cleanupBeamerText(working, options);
  const extracted = extractSourceFromMarkdownText(residualMarkdown);
  if (!sourceText && extracted.source) {
    sourceText = extracted.source;
  }

  const fallbackCaption = extracted.remainder;
  if (!captionText && fallbackCaption) {
    captionText = fallbackCaption;
  }

  const lines = [];
  if (minipageItems.length >= 2) {
    const gridTemplate = buildFigureGridTemplate(
      minipageItems.map((item) => item.widthSpec),
      minipageItems.length,
    );
    const gridCells = minipageItems
      .map((item) => {
        const imageBlock =
          item.images.length > 1
            ? `<div class="md-figure-grid-inner" style="display:grid; grid-template-columns:${buildFigureGridTemplate([], item.images.length)}; gap:0.5rem; align-items:start;">${item.images.map((html) => `<div class="md-figure-cell">${html}</div>`).join("")}</div>`
            : item.images.join("");
        const meta = [];
        if (item.captionText)
          meta.push(
            `<div class="md-figure-item-caption" style="margin-top:0.45rem; text-align:center; font-size:0.95em;">${item.captionText}</div>`,
          );
        if (item.sourceText)
          meta.push(
            `<div class="md-figure-item-source" style="margin-top:0.25rem; text-align:center; font-size:0.85em;"><strong>${
              String((options && options.uiLanguage) || "")
                .toLowerCase()
                .startsWith("en")
                ? "Source"
                : "Fonte"
            }:</strong> ${item.sourceText}</div>`,
          );
        return `<div class="md-figure-cell" style="display:flex; flex-direction:column; align-items:center; justify-content:flex-start;">${imageBlock}${meta.join("")}</div>`;
      })
      .join("");
    lines.push(
      `<div class="md-figure-grid" style="display:grid; width:100%; grid-template-columns:${gridTemplate}; gap:0.75rem; align-items:start; justify-content:center;">${gridCells}</div>`,
    );
  } else if (imageHtmlList.length > 1) {
    const gridTemplate = buildFigureGridTemplate([], imageHtmlList.length);
    const gridCells = imageHtmlList
      .map((html) => `<div class="md-figure-cell">${html}</div>`)
      .join("");
    lines.push(
      `<div class="md-figure-grid" style="display:grid; width:100%; grid-template-columns:${gridTemplate}; gap:0.75rem; align-items:start;">${gridCells}</div>`,
    );
  } else if (minipageItems.length === 1) {
    const single = minipageItems[0];
    lines.push(...single.images);
    if (!captionText && single.captionText) captionText = single.captionText;
    if (!sourceText && single.sourceText) sourceText = single.sourceText;
  } else {
    lines.push(...imageHtmlList);
  }
  const normalizedUiLanguage = String(
    options && options.uiLanguage ? options.uiLanguage : "",
  ).toLowerCase();
  const figureCounterRef =
    options &&
    options.figureCounterRef &&
    Number.isFinite(options.figureCounterRef.value)
      ? options.figureCounterRef
      : null;
  const figureNumber = figureCounterRef ? (figureCounterRef.value += 1) : null;
  const figureWord = normalizedUiLanguage.startsWith("en")
    ? "Figure"
    : "Figura";

  return buildUnifiedFigureHtml({
    id: figureId,
    mediaMarkup: lines.join("\n"),
    captionHtml: captionText,
    sourceHtml: sourceText,
    sourceLabel: normalizedUiLanguage.startsWith("en") ? "Source" : "Fonte",
    figureNumber,
    figureWord,
    language: normalizedUiLanguage,
    wrapperTag: "div",
    captionTag: "div",
    sourceTag: "div",
  });
}
