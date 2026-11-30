/**
 * Math block detector.
 *
 * Three display-math syntaxes are supported:
 *   - `$$ … $$` (`inMathBlock`)
 *   - `\[ … \]` (`inTexMathBlock`)
 *   - `\begin{...} … \end{...}` sem delimitador (`inNakedMathBlock`) — comum
 *     em markdown exportado de Jupyter/VS Code.
 *
 * Todos os blocos emitem `<div class="md-math-display">$$\n…\n$$</div>`,
 * que `sanitizeCompiledHtml` faz stash e restaura byte-a-byte (PR #2).
 */

function findTexMathDelimiter(line, delimiter) {
  let searchFrom = 0;
  while (searchFrom <= line.length) {
    const index = line.indexOf(delimiter, searchFrom);
    if (index < 0) return -1;
    if (index === 0 || line[index - 1] !== "\\") return index;
    searchFrom = index + 2;
  }
  return -1;
}

// Ambientes LaTeX de display "nus" (sem `$$`, `\[` ou cercas). O valor é o
// token de fechamento correspondente.
const NAKED_MATH_ENVIRONMENTS = new Map([
  ["aligned", "\\end{aligned}"],
  ["align", "\\end{align}"],
  ["align*", "\\end{align*}"],
  ["gather", "\\end{gather}"],
  ["gather*", "\\end{gather*}"],
  ["equation", "\\end{equation}"],
  ["equation*", "\\end{equation*}"],
  ["cases", "\\end{cases}"],
  ["matrix", "\\end{matrix}"],
  ["pmatrix", "\\end{pmatrix}"],
  ["bmatrix", "\\end{bmatrix}"],
  ["vmatrix", "\\end{vmatrix}"],
]);

function matchNakedMathEnvironment(trimmedLine) {
  const match = trimmedLine.match(/^\\begin\{([^}]+)\}\s*(.*)$/);
  if (!match) return null;
  const name = String(match[1] || "").trim();
  const close = NAKED_MATH_ENVIRONMENTS.get(name);
  if (!close) return null;
  return { name, close, rest: String(match[2] || "") };
}

function emitMathDisplay(lines) {
  return `<div class="md-math-display">$$\n${lines.join("\n")}\n$$</div>`;
}

/** Flags / line buffers used by the math detector. */
export class MathBlockState {
  constructor() {
    this.inMathBlock = false;
    this.mathLines = [];
    this.inTexMathBlock = false;
    this.texMathLines = [];
    this.inNakedMathBlock = false;
    this.nakedMathClose = "";
    this.nakedMathLines = [];
  }
}

/**
 * Attempts to consume `line` as part of a math block. Returns `true` when
 * matched (state and output already mutated), `false` otherwise. The guard
 * order mirrors the original loop exactly so the byte-level output is
 * preserved.
 *
 * @param {MathBlockState} state
 * @param {string} line
 * @param {string} trimmedLine
 * @param {string[]} output
 * @param {() => void} flushParagraph
 * @param {() => void} closeLists
 * @returns {boolean}
 */
export function tryHandleMathBlock(
  state,
  line,
  trimmedLine,
  output,
  flushParagraph,
  closeLists,
) {
  if (!state.inMathBlock && trimmedLine.startsWith("$$")) {
    flushParagraph();
    closeLists();
    const afterOpen = trimmedLine.slice(2);
    const sameLineCloseIndex = afterOpen.indexOf("$$");
    if (sameLineCloseIndex >= 0) {
      output.push(
        emitMathDisplay([afterOpen.slice(0, sameLineCloseIndex).trim()]),
      );
    } else {
      state.inMathBlock = true;
      state.mathLines = [];
      if (afterOpen.trim()) state.mathLines.push(afterOpen.trim());
    }
    return true;
  }

  if (state.inMathBlock) {
    const closeIndex = line.indexOf("$$");
    if (closeIndex >= 0) {
      const beforeClose = line.slice(0, closeIndex);
      if (beforeClose.trim()) state.mathLines.push(beforeClose.trim());
      output.push(emitMathDisplay(state.mathLines));
      state.inMathBlock = false;
      state.mathLines = [];
    } else {
      state.mathLines.push(line);
    }
    return true;
  }

  if (state.inNakedMathBlock) {
    if (line.includes(state.nakedMathClose)) {
      const closeIndex = line.indexOf(state.nakedMathClose);
      const rest = line
        .slice(0, closeIndex + state.nakedMathClose.length)
        .trim();
      if (rest) state.nakedMathLines.push(rest);
      output.push(emitMathDisplay(state.nakedMathLines));
      state.inNakedMathBlock = false;
      state.nakedMathClose = "";
      state.nakedMathLines = [];
    } else {
      state.nakedMathLines.push(line);
    }
    return true;
  }

  if (state.inTexMathBlock) {
    const closeIndex = findTexMathDelimiter(line, "\\]");
    if (closeIndex >= 0) {
      const beforeClose = line.slice(0, closeIndex);
      if (beforeClose.trim()) state.texMathLines.push(beforeClose);
      output.push(emitMathDisplay(state.texMathLines));
      state.inTexMathBlock = false;
      state.texMathLines = [];
    } else {
      state.texMathLines.push(line);
    }
    return true;
  }

  // Ambiente LaTeX "nu" (`\begin{aligned}` sem `$$`/`\[`) — comum em markdown
  // exportado de Jupyter/VS Code. Envolvemos em `$$` para que o KaTeX
  // renderize como display math, em vez de virar parágrafo com `_`
  // interpretado como ênfase.
  const nakedEnv = matchNakedMathEnvironment(trimmedLine);
  if (nakedEnv) {
    flushParagraph();
    closeLists();
    state.inNakedMathBlock = true;
    state.nakedMathClose = nakedEnv.close;
    state.nakedMathLines = [trimmedLine];
    if (line.includes(nakedEnv.close)) {
      output.push(emitMathDisplay(state.nakedMathLines));
      state.inNakedMathBlock = false;
      state.nakedMathClose = "";
      state.nakedMathLines = [];
    }
    return true;
  }

  const texOpenIndex = findTexMathDelimiter(line, "\\[");
  if (texOpenIndex >= 0) {
    flushParagraph();
    closeLists();
    state.inTexMathBlock = true;
    state.texMathLines = [];

    const afterOpen = line.slice(texOpenIndex + 2);
    const sameLineCloseIndex = findTexMathDelimiter(afterOpen, "\\]");
    if (sameLineCloseIndex >= 0) {
      output.push(emitMathDisplay([afterOpen.slice(0, sameLineCloseIndex)]));
      state.inTexMathBlock = false;
      state.texMathLines = [];
    } else if (afterOpen.trim()) {
      state.texMathLines.push(afterOpen);
    }
    return true;
  }

  return false;
}

/** Emits any math blocks still open when input ended. */
export function flushOpenMathBlocks(state, output) {
  if (state.inMathBlock) output.push(emitMathDisplay(state.mathLines));
  if (state.inTexMathBlock) output.push(emitMathDisplay(state.texMathLines));
  if (state.inNakedMathBlock)
    output.push(emitMathDisplay(state.nakedMathLines));
}
