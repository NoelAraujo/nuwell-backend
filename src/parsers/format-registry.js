import path from "node:path";

function normalizeMimeType(value) {
  return String(value || "")
    .split(";")[0]
    .trim()
    .toLowerCase();
}

function normalizeExtension(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/^[.]+/, "");
}

function extractExtension(filename) {
  return normalizeExtension(path.extname(String(filename || "")));
}

function normalizeDefinition(definition) {
  if (!definition || typeof definition !== "object") {
    throw new TypeError("Parser adapter definition must be an object");
  }

  const parserType = String(definition.parserType || "")
    .trim()
    .toLowerCase();
  if (!parserType) {
    throw new TypeError("Parser adapter definition requires parserType");
  }

  const adapter = definition.adapter ?? null;
  if (!adapter) {
    throw new TypeError(
      `Parser adapter definition for "${parserType}" requires adapter`,
    );
  }

  return {
    parserType,
    adapter,
    priority: Number(definition.priority) || 0,
    mimeTypes: Array.from(
      new Set(
        (definition.mimeTypes || []).map(normalizeMimeType).filter(Boolean),
      ),
    ),
    extensions: Array.from(
      new Set(
        (definition.extensions || []).map(normalizeExtension).filter(Boolean),
      ),
    ),
    detector:
      typeof definition.detector === "function" ? definition.detector : null,
  };
}

/**
 * Registry that resolves parser adapters by extension, MIME type, and custom detector.
 */
export class ParserAdapterRegistry {
  constructor() {
    this.adapters = new Map();
    this.fallback = null;
  }

  /**
   * Registers one parser adapter definition.
   * @param {{ parserType: string, adapter: object, priority?: number, mimeTypes?: string[], extensions?: string[], detector?: Function }} definition
   * @returns {ParserAdapterRegistry}
   */
  register(definition) {
    const normalized = normalizeDefinition(definition);
    this.adapters.set(normalized.parserType, normalized);
    return this;
  }

  /**
   * Registers a fallback parser adapter used when no better match exists.
   * @param {{ parserType: string, adapter: object, priority?: number, mimeTypes?: string[], extensions?: string[], detector?: Function }} definition
   * @returns {ParserAdapterRegistry}
   */
  registerFallback(definition) {
    this.fallback = normalizeDefinition(definition);
    return this;
  }

  /**
   * Retrieves a parser definition by parser type.
   * @param {string} parserType
   * @returns {object | null}
   */
  get(parserType) {
    return (
      this.adapters.get(
        String(parserType || "")
          .trim()
          .toLowerCase(),
      ) || null
    );
  }

  /**
   * Lists all registered parser types.
   * @returns {string[]}
   */
  listTypes() {
    return Array.from(this.adapters.keys());
  }

  /**
   * Resolves the best parser adapter for an uploaded file descriptor.
   * @param {{ filename?: string, extension?: string, mimeType?: string }} [input]
   * @returns {object | null}
   */
  resolve(input = {}) {
    const filename = String(input.filename || "");
    const extension = normalizeExtension(
      input.extension || extractExtension(filename),
    );
    const mimeType = normalizeMimeType(input.mimeType);

    let bestMatch = null;

    for (const candidate of this.adapters.values()) {
      let score = candidate.priority;

      // Detector and MIME matches outrank extensions so ambiguous files stay deterministic.
      if (candidate.detector) {
        const detected = candidate.detector({
          filename,
          extension,
          mimeType,
          input,
        });
        if (detected === true) {
          score += 1000;
        } else if (typeof detected === "number" && Number.isFinite(detected)) {
          score += detected;
        }
      }

      if (mimeType && candidate.mimeTypes.includes(mimeType)) {
        score += 100;
      }

      if (extension && candidate.extensions.includes(extension)) {
        score += 10;
      }

      if (score <= candidate.priority) continue;

      if (!bestMatch || score > bestMatch.score) {
        bestMatch = { definition: candidate, score };
      }
    }

    return bestMatch?.definition || this.fallback;
  }
}
