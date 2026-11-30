import { escapeHtml } from "./markdown-inline.js";

/**
 * Flags / buffer used by the code-fence detector.
 *
 * A code fence starts at ` ``` <language>` and ends at the next ` ``` ` line.
 * Diagram fences (`tikz`, `pgfplots`, `mermaid`) are NOT rendered here — they
 * are emitted as `{type, code}` items so the caller can route them through
 * the configured processor (`compileMarkdownToHtmlAsync`). Other languages
 * render as a sanitized `<pre class="md-code-block">` block.
 */
export class FenceState {
  constructor() {
    this.inCodeFence = false;
    this.codeFenceLanguage = "";
    this.codeFenceLines = [];
  }
}

function renderCodeFence(language, codeLines) {
  const languageClass = language
    ? ` class="language-${escapeHtml(language)}"`
    : "";
  return `<pre class="md-code-block"><code${languageClass}>${escapeHtml(codeLines.join("\n"))}</code></pre>`;
}

/**
 * Fences de diagrama viram itens {type} resolvidos depois pelo processor
 * correspondente (tikz/pgfplots -> tikz; mermaid -> mermaid). Demais fences
 * renderizam como bloco de código normal.
 * @returns {string|{ type: string, code: string }}
 */
export function fenceToItem(language, codeLines) {
  if (language === "tikz" || language === "pgfplots")
    return { type: "tikz", code: codeLines.join("\n") };
  if (language === "mermaid")
    return { type: "mermaid", code: codeLines.join("\n") };
  return renderCodeFence(language, codeLines);
}

/**
 * Attempts to consume `line` as a code-fence delimiter (` ``` `) or as a
 * body line inside an open fence. Returns `true` when matched.
 *
 * @param {FenceState} state
 * @param {string} line
 * @param {string[]} output
 * @param {() => void} flushParagraph
 * @param {() => void} closeLists
 * @returns {boolean}
 */
export function tryHandleCodeFence(
  state,
  line,
  output,
  flushParagraph,
  closeLists,
) {
  const fenceMatch = line.match(/^```\s*(.*)$/);
  if (fenceMatch) {
    flushParagraph();
    closeLists();
    if (!state.inCodeFence) {
      state.inCodeFence = true;
      const headerTokens = String(fenceMatch[1] || "")
        .trim()
        .split(/\s+/);
      const firstToken = String(headerTokens[0] || "").toLowerCase();
      state.codeFenceLanguage = /^[a-zA-Z0-9_+-]+$/.test(firstToken)
        ? firstToken
        : "";
      state.codeFenceLines = [];
    } else {
      output.push(fenceToItem(state.codeFenceLanguage, state.codeFenceLines));
      state.inCodeFence = false;
      state.codeFenceLanguage = "";
      state.codeFenceLines = [];
    }
    return true;
  }
  if (state.inCodeFence) {
    state.codeFenceLines.push(line);
    return true;
  }
  return false;
}

/** Emits an open fence when input ended without a closing ```. */
export function flushOpenCodeFence(state, output) {
  if (state.inCodeFence) {
    output.push(fenceToItem(state.codeFenceLanguage, state.codeFenceLines));
  }
}

// Diagram fallbacks used when the caller did not configure a processor
// (compileMarkdownToHtml). `compileMarkdownToHtmlAsync` resolves the processor
// differently and may render the diagram inline.

function tikzFallback(code) {
  return `<pre class="md-code-block"><code class="language-tikz">${escapeHtml(code)}</code></pre>`;
}

function mermaidFallback(code) {
  return `<pre class="md-code-block"><code class="language-mermaid">${escapeHtml(code)}</code></pre>`;
}

/** Renders a `{type, code}` diagram item as a fallback `<pre>` block. */
export function diagramFallback(item) {
  return item.type === "mermaid"
    ? mermaidFallback(item.code)
    : tikzFallback(item.code);
}

/**
 * Resolves the processor for a diagram item.
 *
 * `processor` may be a FUNCTION (legacy, only handles `tikz`) or an OBJECT
 * `{ tikz, mermaid }` with a processor per type.
 *
 * @returns {Function|null}
 */
export function resolveDiagramProcessor(processor, type) {
  if (typeof processor === "function")
    return type === "tikz" ? processor : null;
  if (processor && typeof processor === "object") {
    const fn = processor[type];
    return typeof fn === "function" ? fn : null;
  }
  return null;
}
