import { parseInlineMarkdown } from "./markdown-inline.js";

/**
 * Flags / buffer used by the unordered / ordered list detectors. The
 * orchestrator passes an instance around so the handlers can mutate state
 * across iterations.
 *
 * `openListItemRaw` keeps the RAW text of the last `<li>` emitted so that
 * continuation lines in LaTeX-style sources can be appended BEFORE inline
 * interpretation (the `\item` may break in the middle of `**bold**` or
 * `$math$`, and re-interpreting line-by-line would leave the delimiters
 * literal).
 */
export class ListState {
  constructor() {
    this.inUl = false;
    this.inOl = false;
    this.openListItemRaw = null;
  }
}

/**
 * Closes any open `<ul>` / `<ol>`. Used both at the end of input and when
 * another block type (heading, paragraph flush, blockquote, table…) takes
 * over.
 * @param {ListState} state
 * @param {string[]} output
 */
export function closeLists(state, output) {
  if (state.inUl) {
    output.push("</ul>");
    state.inUl = false;
  }
  if (state.inOl) {
    output.push("</ol>");
    state.inOl = false;
  }
  state.openListItemRaw = null;
}

/**
 * Attempts to consume `line` as a new unordered list item (`-` / `*`).
 * @returns {boolean} whether the line was consumed.
 */
export function tryHandleUnorderedList(state, line, output, flushParagraph) {
  const match = line.match(/^[-*]\s+(.*)$/);
  if (!match) return false;
  flushParagraph();
  if (state.inOl) {
    output.push("</ol>");
    state.inOl = false;
  }
  if (!state.inUl) {
    output.push("<ul>");
    state.inUl = true;
  }
  state.openListItemRaw = match[1];
  output.push(`<li>${parseInlineMarkdown(state.openListItemRaw)}</li>`);
  return true;
}

/**
 * Attempts to consume `line` as a new ordered list item (`1.` / `1)`).
 * @returns {boolean} whether the line was consumed.
 */
export function tryHandleOrderedList(state, line, output, flushParagraph) {
  const match = line.match(/^\d+[.)]\s+(.*)$/);
  if (!match) return false;
  flushParagraph();
  if (state.inUl) {
    output.push("</ul>");
    state.inUl = false;
  }
  if (!state.inOl) {
    output.push("<ol>");
    state.inOl = true;
  }
  state.openListItemRaw = match[1];
  output.push(`<li>${parseInlineMarkdown(state.openListItemRaw)}</li>`);
  return true;
}

/**
 * Attempts to consume `line` as a continuation of the previous `<li>` (only
 * active in LaTeX mode where the source breaks `\item` across lines).
 *
 * The orchestrator MUST enable this branch only when `mergeListContinuation`
 * is on. The handler is a no-op otherwise, so the caller can choose to skip
 * the call entirely in non-LaTeX mode.
 *
 * @returns {boolean} whether the line was consumed.
 */
export function tryHandleListContinuation(state, line, output) {
  if (
    !(state.inUl || state.inOl) ||
    state.openListItemRaw === null ||
    output.length === 0 ||
    !/^<li>/.test(output[output.length - 1])
  ) {
    return false;
  }
  state.openListItemRaw = `${state.openListItemRaw} ${line.trim()}`;
  output[output.length - 1] =
    `<li>${parseInlineMarkdown(state.openListItemRaw)}</li>`;
  return true;
}
