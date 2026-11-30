import { describe, it, expect } from "vitest";

import {
  defineParserAdapter,
  PARSER_ADAPTER_METHODS,
} from "../parsers/parser-adapter.js";

function createValidAdapter() {
  return {
    parserType: "markdown",
    probe: () => true,
    ingest: async () => ({}),
    parse: async () => ({}),
    normalize: async () => ({}),
    collectAssets: async () => [],
    emitDiagnostics: () => [],
  };
}

describe("defineParserAdapter", () => {
  it("accepts an adapter with the full required interface", () => {
    const adapter = defineParserAdapter(createValidAdapter());

    expect(adapter.parserType).toBe("markdown");
    expect(Object.isFrozen(adapter)).toBe(true);
    expect(
      PARSER_ADAPTER_METHODS.every(
        (methodName) => typeof adapter[methodName] === "function",
      ),
    ).toBe(true);
  });

  it("rejects adapters with missing required methods", () => {
    const invalidAdapter = createValidAdapter();
    delete invalidAdapter.collectAssets;

    expect(() => defineParserAdapter(invalidAdapter)).toThrow(
      'missing method "collectAssets"',
    );
  });

  it("normalizes parserType to lowercase", () => {
    const adapter = defineParserAdapter({
      ...createValidAdapter(),
      parserType: "Beamer",
    });

    expect(adapter.parserType).toBe("beamer");
  });
});
