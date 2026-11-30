import { describe, it, expect } from "vitest";

import { ParserAdapterRegistry } from "../parsers/format-registry.js";

describe("ParserAdapterRegistry", () => {
  it("registers adapters and lists parser types", () => {
    const registry = new ParserAdapterRegistry()
      .register({
        parserType: "markdown",
        adapter: { name: "markdown" },
        extensions: ["md"],
      })
      .register({
        parserType: "reveal-html",
        adapter: { name: "reveal" },
        extensions: ["html"],
      });

    expect(registry.listTypes()).toEqual(["markdown", "reveal-html"]);
    expect(registry.get("markdown")?.adapter.name).toBe("markdown");
  });

  it("resolves adapter by mime type and extension", () => {
    const markdownAdapter = { name: "markdown" };
    const notebookAdapter = { name: "jupyter" };

    const registry = new ParserAdapterRegistry()
      .register({
        parserType: "markdown",
        adapter: markdownAdapter,
        extensions: ["md", ".markdown"],
        mimeTypes: ["text/markdown"],
      })
      .register({
        parserType: "jupyter",
        adapter: notebookAdapter,
        extensions: ["ipynb"],
        mimeTypes: ["application/x-ipynb+json"],
      });

    expect(registry.resolve({ filename: "aula.md" })?.adapter).toBe(
      markdownAdapter,
    );
    expect(
      registry.resolve({ mimeType: "application/x-ipynb+json; charset=utf-8" })
        ?.adapter,
    ).toBe(notebookAdapter);
  });

  it("prefers detector matches and falls back safely when nothing matches", () => {
    const fallbackAdapter = { name: "fallback" };
    const pptxAdapter = { name: "pptx" };

    const registry = new ParserAdapterRegistry()
      .register({
        parserType: "pptx",
        adapter: pptxAdapter,
        extensions: ["pptx"],
        detector: ({ filename }) =>
          String(filename || "").includes("slides-export") ? 500 : false,
      })
      .registerFallback({
        parserType: "fallback",
        adapter: fallbackAdapter,
        extensions: ["txt"],
      });

    expect(registry.resolve({ filename: "slides-export.bin" })?.adapter).toBe(
      pptxAdapter,
    );
    expect(registry.resolve({ filename: "desconhecido.xyz" })?.adapter).toBe(
      fallbackAdapter,
    );
  });
});
