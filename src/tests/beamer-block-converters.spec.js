import { describe, expect, it } from "vitest";

import {
  extractLatexCommandArgument,
  extractSourceFromMarkdownText,
  stripOneLineSourcePrefix,
} from "../parsers/formats/beamer/block-converters.js";

describe("Beamer block converter helpers", () => {
  it("extracts latex command arguments with nested braces", () => {
    const extracted = extractLatexCommandArgument(
      "Antes \\caption{Titulo {interno}} depois",
      /\\caption\s*\{/i,
    );

    expect(extracted).toEqual(
      expect.objectContaining({
        value: "Titulo {interno}",
        start: 6,
      }),
    );
    expect(extracted.end).toBeGreaterThan(extracted.start);
  });

  it("strips one-line source prefixes from wrapped html or markdown text", () => {
    expect(
      stripOneLineSourcePrefix(
        '<span class="tiny"><strong>Source:</strong> Dataset X</span>',
      ),
    ).toBe("Dataset X");
    expect(stripOneLineSourcePrefix("**Fonte:** Arquivo interno")).toBe(
      "Arquivo interno",
    );
    expect(stripOneLineSourcePrefix("Linha comum")).toBe("");
  });

  it("extracts a source line from markdown text while preserving the remainder", () => {
    const extracted = extractSourceFromMarkdownText(
      [
        "Primeira linha",
        "<strong>Fonte:</strong> NASA Image Library",
        "",
        "Ultima linha",
      ].join("\n"),
    );

    expect(extracted).toEqual({
      source: "NASA Image Library",
      remainder: ["Primeira linha", "", "Ultima linha"].join("\n"),
    });
  });
});
