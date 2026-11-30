/**
 * SVG block detector.
 *
 * Captura uma linha que abre `<svg` (com indentação opcional) e consome
 * linhas até encontrar `</svg>`. O resultado é embrulhado em
 * `<div class="md-svg-block">` para o CSS aplicar margens / alinhamento.
 */

/**
 * Encapsulates the flag / line buffer for the SVG block detector.
 */
export class SvgBlockState {
  constructor() {
    this.inSvgBlock = false;
    this.svgLines = [];
  }
}

function emitSvgBlock(lines) {
  return `<div class="md-svg-block">${lines.join("\n")}</div>`;
}

/**
 * Attempts to consume `line` as part of an SVG block. Returns `true` when
 * matched (state and output already mutated), `false` otherwise.
 *
 * @param {SvgBlockState} state
 * @param {string} line
 * @param {string} trimmedLine
 * @param {string[]} output Shared output array.
 * @param {() => void} flushParagraph
 * @param {() => void} closeLists
 * @returns {boolean}
 */
export function tryHandleSvgBlock(
  state,
  line,
  trimmedLine,
  output,
  flushParagraph,
  closeLists,
) {
  if (!state.inSvgBlock && /^\s*<svg\b/i.test(trimmedLine)) {
    flushParagraph();
    closeLists();
    state.inSvgBlock = true;
    state.svgLines = [line];
    if (/<\/svg>/i.test(trimmedLine)) {
      output.push(emitSvgBlock(state.svgLines));
      state.inSvgBlock = false;
      state.svgLines = [];
    }
    return true;
  }

  if (state.inSvgBlock) {
    state.svgLines.push(line);
    if (/<\/svg>/i.test(trimmedLine)) {
      output.push(emitSvgBlock(state.svgLines));
      state.inSvgBlock = false;
      state.svgLines = [];
    }
    return true;
  }

  return false;
}
