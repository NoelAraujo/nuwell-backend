/**
 * Canonical parser adapter lifecycle enforced across all builder formats.
 */
export const PARSER_ADAPTER_METHODS = [
  "probe",
  "ingest",
  "parse",
  "normalize",
  "collectAssets",
  "emitDiagnostics",
];

/**
 * Validates and freezes a parser adapter implementation.
 * @param {Record<string, unknown>} adapter
 * @returns {Readonly<Record<string, unknown>>}
 */
export function defineParserAdapter(adapter) {
  if (!adapter || typeof adapter !== "object") {
    throw new TypeError("Parser adapter must be an object");
  }

  const parserType = String(adapter.parserType || "")
    .trim()
    .toLowerCase();
  if (!parserType) {
    throw new TypeError("Parser adapter requires parserType");
  }

  for (const methodName of PARSER_ADAPTER_METHODS) {
    if (typeof adapter[methodName] !== "function") {
      throw new TypeError(
        `Parser adapter "${parserType}" is missing method "${methodName}"`,
      );
    }
  }

  return Object.freeze({
    ...adapter,
    parserType,
  });
}
