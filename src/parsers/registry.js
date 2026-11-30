/**
 * Registry for block parsers consumed by lesson and markdown pipelines.
 */
export class BlockParserRegistry {
  constructor() {
    this.parsers = new Map();
  }

  /**
   * Registers a block parser under its trigger keyword.
   * @param {string} trigger
   * @param {(lines: string[], startIndex: number) => unknown} parser
   * @returns {BlockParserRegistry}
   */
  register(trigger, parser) {
    this.parsers.set(String(trigger).toLowerCase(), parser);
    return this;
  }

  /**
   * Returns a block parser by trigger keyword.
   * @param {string} trigger
   * @returns {Function | null}
   */
  get(trigger) {
    return this.parsers.get(String(trigger).toLowerCase()) || null;
  }

  /**
   * Lists all registered block parser triggers.
   * @returns {string[]}
   */
  listTriggers() {
    return Array.from(this.parsers.keys());
  }
}
