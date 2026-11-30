/**
 * One figure layout for every source format.
 *
 * Beamer decks used to get an academic-looking caption — a bold uppercase label
 * on its own line, a full-width rule, then the caption and the source — while
 * markdown `:::figure` blocks got a centred line reading "Figura 1 - texto".
 * Same lesson, two looks, decided by which file the professor happened to
 * import. This builder is the single definition of that layout, so anything
 * that renders a figure (markdown, Beamer, LaTeX, notebooks) comes out
 * identical.
 *
 * The styles are inline rather than a stylesheet because this markup travels to
 * consumers that never load the app's CSS (the student view, exports, the
 * published deck). They resolve theme tokens through CSS variables, so light
 * and dark still work.
 */

/** Mirrors `.figureCaption` in the frontend's AcademicFigure.module.css. */
export const FIGURE_BLOCK_STYLE =
  "width:min(100%, 56rem); max-width:100%; box-sizing:border-box; margin:0 auto; text-align:left;";
export const FIGURE_LABEL_STYLE =
  "margin:0; font-family:var(--font-display); font-size:0.85em; font-weight:800; color:var(--color-text); letter-spacing:0.04em; text-transform:uppercase;";
export const FIGURE_DIVIDER_STYLE =
  "width:100%; height:1px; margin:6px 0 8px; border:none; background:var(--color-text);";
export const FIGURE_CAPTION_STYLE =
  "margin:0 0 4px; padding:0; border:0; color:var(--color-text-secondary); font-size:0.88em; line-height:1.5;";
export const FIGURE_SOURCE_STYLE =
  "margin:0; padding:0; border:0; color:var(--color-text-muted); font-size:0.76em; font-style:italic; line-height:1.5;";
export const FIGURE_SOURCE_LABEL_STYLE = "font-style:normal; font-weight:600;";

function isEnglish(language) {
  return String(language || "")
    .toLowerCase()
    .startsWith("en");
}

export function escapeHtmlAttr(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function normalizeFigureSourceLabel(sourceLabel, language = "") {
  const raw = String(sourceLabel || "").trim();
  if (!raw) {
    return isEnglish(language) ? "Source" : "Fonte";
  }

  const normalized = raw.toLowerCase();
  if (normalized === "source") return "Source";
  if (normalized === "fonte") return "Fonte";
  return raw;
}

/** The word the label uses, following the lesson's language. */
export function resolveFigureWord(figureWord, language = "") {
  const raw = String(figureWord || "").trim();
  if (raw) return raw;
  return isEnglish(language) ? "Figure" : "Figura";
}

export function captionAlreadyContainsFigureLabel(captionHtml) {
  const plainText = String(captionHtml || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return /(?:^|\b)(?:figura|figure)\s+\d+\b/i.test(plainText);
}

/**
 * Drops a leading "Figura 1 -" the author already typed.
 *
 * The label is now rendered on its own line, so leaving the prefix in place
 * would print the number twice. Only a prefix is removed — a caption that
 * merely mentions another figure mid-sentence is left alone.
 */
export function stripLeadingFigureLabel(captionHtml) {
  return String(captionHtml || "").replace(
    /^\s*(?:<(?:p|span|div)[^>]*>\s*)?(?:figura|figure)\s+(?:\d+\.)*\d+\s*(?:[:.\-–—]\s*|\s+)/i,
    (match) => {
      // Keep any opening tag that came before the label so the markup stays balanced.
      const openingTag = match.match(/^\s*<(?:p|span|div)[^>]*>/i);
      return openingTag ? openingTag[0] : "";
    },
  );
}

export function buildFigureReferenceHtml(
  id,
  figureNumber,
  figureWord = "Figura",
) {
  if (!id || !Number.isFinite(figureNumber) || figureNumber <= 0) return "";
  const safeId = escapeHtmlAttr(id);
  return `<a class="md-figure-ref" href="#${safeId}" data-figure-number="${figureNumber}">${figureWord} ${figureNumber}</a>`;
}

export function buildUnifiedFigureHtml({
  id = "",
  mediaMarkup = "",
  captionHtml = "",
  sourceHtml = "",
  sourceLabel = "",
  figureNumber = null,
  figureWord = "",
  language = "",
  wrapperTag = "div",
  captionTag = "p",
  sourceTag = "p",
} = {}) {
  const safeWrapperTag = String(wrapperTag || "div").trim() || "div";
  const safeCaptionTag = String(captionTag || "p").trim() || "p";
  const safeSourceTag = String(sourceTag || "p").trim() || "p";
  const wrapperIdAttr = id ? ` id="${escapeHtmlAttr(id)}"` : "";

  const hasNumber = Number.isFinite(figureNumber) && figureNumber > 0;
  const resolvedWord = resolveFigureWord(figureWord, language);
  // The author may have typed the label into the caption; the number is shown
  // on its own line now, so the duplicate prefix comes off.
  const captionBody = hasNumber
    ? stripLeadingFigureLabel(captionHtml)
    : String(captionHtml || "");

  // Every part stays a *direct* child of `.md-figure`. The slides view reads
  // this structure back to re-render the figure with its own component, and it
  // looks the caption and source up by direct child — wrapping them in a block
  // would silently drop the deck back to unstyled markup.
  const lines = [
    `<${safeWrapperTag} class="md-figure" style="${FIGURE_BLOCK_STYLE}"${wrapperIdAttr}>`,
  ];

  if (String(mediaMarkup || "").trim()) {
    lines.push(String(mediaMarkup));
  }

  if (hasNumber) {
    lines.push(
      `<div class="md-figure-label" data-figure-number="${figureNumber}" style="${FIGURE_LABEL_STYLE}">${resolvedWord} ${figureNumber}</div>`,
    );
    lines.push(
      `<hr class="md-figure-divider" style="${FIGURE_DIVIDER_STYLE}" />`,
    );
  }

  if (String(captionBody || "").trim()) {
    lines.push(
      `<${safeCaptionTag} class="md-figure-caption" style="${FIGURE_CAPTION_STYLE}">${captionBody}</${safeCaptionTag}>`,
    );
  }

  if (String(sourceHtml || "").trim()) {
    const label = escapeHtmlAttr(
      normalizeFigureSourceLabel(sourceLabel, language),
    );
    lines.push(
      `<${safeSourceTag} class="md-figure-source" style="${FIGURE_SOURCE_STYLE}"><strong style="${FIGURE_SOURCE_LABEL_STYLE}">${label}:</strong> ${sourceHtml}</${safeSourceTag}>`,
    );
  }

  lines.push(`</${safeWrapperTag}>`);
  return lines.join("\n");
}
