// =============================================================================
// Proof that parser output validation enforces the unified parser contract.
// =============================================================================
//
//  1. `ParserValidationService.validateNormalizePhase(adapter, ctx)` runs
//     `adapter.normalize(ctx)` and validates the result with
//     `NormalizedParserOutputSchema.parse(...)`. If validation fails, it
//     throws an Error naming the parserType and the "UnifiedSlideObject
//     contract".
//  2. All adapter constructors in src/parsers/formats/* run through
//     `defineParserAdapter`, which enforces the 6 PARSER_ADAPTER_METHODS, so
//     every adapter registered in `default-registry.js` can be validated.
// =============================================================================

import { describe, expect, it } from "vitest";

import ParserValidationService from "../parsers/shared/parser-validation.js";
import { NormalizedParserOutputSchema } from "../contracts/parser-output.contract.js";
import { PARSER_ADAPTER_METHODS } from "../parsers/parser-adapter.js";
import {
  DEFAULT_FORMAT_DESCRIPTORS,
  createDefaultParserAdapterRegistry,
} from "../parsers/default-registry.js";
import { defineParserAdapter } from "../parsers/parser-adapter.js";

describe("NormalizedParserOutputSchema", () => {
  it("rejects slides that omit type, title or content", () => {
    const base = { title: "Aula", slides: [{}] };

    const noType = NormalizedParserOutputSchema.safeParse({
      ...base,
      slides: [{ title: "T", content: "C" }],
    });
    expect(noType.success).toBe(false);
    expect(
      noType.error.issues.some(
        (issue) => issue.path.join(".") === "slides.0.type",
      ),
    ).toBe(true);

    const noTitle = NormalizedParserOutputSchema.safeParse({
      ...base,
      slides: [{ type: "markdown", content: "C" }],
    });
    expect(noTitle.success).toBe(false);
    expect(
      noTitle.error.issues.some(
        (issue) => issue.path.join(".") === "slides.0.title",
      ),
    ).toBe(true);

    const noContent = NormalizedParserOutputSchema.safeParse({
      ...base,
      slides: [{ type: "markdown", title: "T" }],
    });
    expect(noContent.success).toBe(false);
    expect(
      noContent.error.issues.some(
        (issue) => issue.path.join(".") === "slides.0.content",
      ),
    ).toBe(true);
  });

  it("accepts a minimal valid slide", () => {
    const result = NormalizedParserOutputSchema.safeParse({
      title: "Aula",
      slides: [{ type: "markdown", title: "", content: "" }],
    });

    expect(result.success).toBe(true);
    expect(result.data.slides[0]).toMatchObject({
      type: "markdown",
      title: "",
      content: "",
      isSubtopic: false,
      order: 0,
      linkedAssetIds: [],
    });
  });
});

describe("ParserValidationService.validateNormalizePhase", () => {
  it("throws when adapter.normalize() returns a payload that violates the contract", async () => {
    const invalidAdapter = defineParserAdapter({
      parserType: "beamer-test",
      probe: async () => true,
      ingest: async () => ({}),
      parse: async () => ({}),
      // Slide is missing `content`, which the contract marks as required.
      normalize: async () => ({
        title: "Aula",
        slides: [{ type: "beamer", title: "S1" }],
      }),
      collectAssets: async () => [],
      emitDiagnostics: async () => [],
    });

    await expect(
      ParserValidationService.validateNormalizePhase(invalidAdapter, {}),
    ).rejects.toThrow(/beamer-test/);

    await expect(
      ParserValidationService.validateNormalizePhase(invalidAdapter, {}),
    ).rejects.toThrow(/UnifiedSlideObject contract/);
  });

  it("returns the validated payload when the adapter output satisfies the contract", async () => {
    const validAdapter = defineParserAdapter({
      parserType: "markdown-test",
      probe: async () => true,
      ingest: async () => ({}),
      parse: async () => ({}),
      normalize: async () => ({
        title: "Aula",
        slides: [{ type: "markdown", title: "S1", content: "Body" }],
      }),
      collectAssets: async () => [],
      emitDiagnostics: async () => [],
    });

    const result = await ParserValidationService.validateNormalizePhase(
      validAdapter,
      {},
    );

    expect(result.slides).toHaveLength(1);
    expect(result.slides[0]).toMatchObject({
      type: "markdown",
      title: "S1",
      content: "Body",
    });
  });
});

describe("default-registry parser adapters", () => {
  it("registers one descriptor per default format", () => {
    const registry = createDefaultParserAdapterRegistry();

    const registeredTypes = registry.listTypes();
    for (const descriptor of DEFAULT_FORMAT_DESCRIPTORS) {
      expect(registeredTypes).toContain(descriptor.parserType);
    }
  });

  it("exposes every method required by PARSER_ADAPTER_METHODS on each registered adapter", () => {
    const registry = createDefaultParserAdapterRegistry();

    for (const parserType of registry.listTypes()) {
      const descriptor = registry.get(parserType);
      expect(descriptor).not.toBeNull();
      const adapter = descriptor.adapter;

      for (const methodName of PARSER_ADAPTER_METHODS) {
        expect(
          typeof adapter[methodName],
          `${parserType} should expose ${methodName}`,
        ).toBe("function");
      }

      // The 6-method contract: probe, ingest, parse, normalize, collectAssets,
      // emitDiagnostics. Without `normalize`, validation cannot run.
      expect(PARSER_ADAPTER_METHODS).toEqual([
        "probe",
        "ingest",
        "parse",
        "normalize",
        "collectAssets",
        "emitDiagnostics",
      ]);
    }
  });
});
