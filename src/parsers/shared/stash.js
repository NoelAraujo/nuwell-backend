/**
 * Generic slot-filling stash used across parsers to protect regions of text
 * (math, HTML, code, TikZ, figure refs) from regex/text transforms.
 *
 * Replaces seven near-duplicate implementations, all sharing the `@@TAG_n@@`
 * marker convention (verified via `grep -rhoE '@@[A-Z_]+_' src/parsers`):
 *   MATH, HTMLTAG, HTMLBLOCK, LSTCODE, TIKZ, FIGREF_STASH, REVEALFIGURE
 *
 * Design notes:
 *   - Marker format is `@@<TAG>_<index>@@` — identical to what the parsers
 *     already emit, so migration is a swap, not a format change.
 *   - `restore()` is tag-scoped: markers belonging to another Stash pass
 *     through untouched, which is what lets several stashes coexist in one
 *     text (text-cleanup.js runs MATH and HTMLTAG over the same string).
 *   - Nested markers resolve iteratively up to `maxDepth`, mirroring the
 *     guard loop in `latex-math.js:383-395`.
 *   - Values may be strings or lazy `() => string` thunks.
 */

const TAG_RE = /^[A-Z][A-Z0-9_]*$/;

/** Build the canonical marker for a given (tag, index). */
export function marker(tag, index) {
  return `@@${String(tag).toUpperCase()}_${index}@@`;
}

/**
 * @typedef {string | (() => string)} StashValue
 */

/**
 * Slot-filling stash. One Stash protects a single kind of region.
 *
 * @example
 *   const math = new Stash("MATH");
 *   const m = math.put("\\frac{1}{2}");
 *   math.restore("texto " + m + " fim");  // "texto \\frac{1}{2} fim"
 */
export class Stash {
  /**
   * @param {string} tag upper-snake tag used in markers (validated against {@link TAG_RE}).
   * @param {{ maxDepth?: number }} [options]
   */
  constructor(tag, { maxDepth = 20 } = {}) {
    const normalized = String(tag ?? "").toUpperCase();
    if (!TAG_RE.test(normalized)) {
      throw new TypeError(
        `Stash tag inválida: ${JSON.stringify(tag)} (esperado UPPER_SNAKE)`,
      );
    }
    this.tag = normalized;
    this.maxDepth = maxDepth;
    /** @type {StashValue[]} */
    this.items = [];
    this.markerRe = new RegExp(`@@${normalized}_(\\d+)@@`, "g");
  }

  /**
   * Store a value, return the marker that stands in for it.
   * @param {StashValue} value
   * @returns {string} marker of the form `@@<TAG>_<index>@@`.
   */
  put(value) {
    const index = this.items.length;
    this.items.push(value);
    return marker(this.tag, index);
  }

  /**
   * Resolve one slot; `undefined` means "no such slot, keep the marker".
   * @param {number} index
   * @returns {string | undefined}
   */
  resolve(index) {
    const item = this.items[index];
    if (item === undefined) return undefined;
    return typeof item === "function"
      ? String(item() ?? "")
      : String(item ?? "");
  }

  /**
   * Replace this stash's markers, iterating while resolved values nest more.
   * Markers from other stashes (different tag) pass through untouched.
   * @param {string} text
   * @returns {string}
   */
  restore(text) {
    let out = String(text ?? "");
    for (let depth = 0; depth <= this.maxDepth; depth += 1) {
      this.markerRe.lastIndex = 0;
      if (!this.markerRe.test(out)) return out;
      this.markerRe.lastIndex = 0;
      out = out.replace(
        this.markerRe,
        (m, index) => this.resolve(Number(index)) ?? m,
      );
    }
    return out;
  }

  /** Number of stored values. */
  get size() {
    return this.items.length;
  }
}
