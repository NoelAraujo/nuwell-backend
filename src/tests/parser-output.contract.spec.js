import { describe, expect, it } from "vitest";

import { NormalizedParserOutputSchema } from "../contracts/parser-output.contract.js";

function createNormalizedOutput(slideOverrides = {}) {
  return {
    title: "Aula 1",
    slides: [
      {
        type: "markdown",
        title: "Slide 1",
        content: "# Slide 1",
        isSubtopic: false,
        order: 0,
        linkedAssetIds: [],
        ...slideOverrides,
      },
    ],
    linkedAssets: [],
    diagnostics: [],
  };
}

describe("parser-output.contract", () => {
  it("accepts canonical markdown parser output without htmlContent", () => {
    const parsed = NormalizedParserOutputSchema.safeParse(
      createNormalizedOutput(),
    );

    expect(parsed.success).toBe(true);
    expect(parsed.data.slides[0].content).toBe("# Slide 1");
    expect(parsed.data.slides[0].htmlContent).toBeUndefined();
  });

  it("rejects parser-provided htmlContent on markdown slides", () => {
    const parsed = NormalizedParserOutputSchema.safeParse(
      createNormalizedOutput({
        htmlContent: '<h1 id="slide-1">Slide 1</h1>',
      }),
    );

    expect(parsed.success).toBe(false);
    expect(
      parsed.error.issues.some(
        (issue) => issue.path.join(".") === "slides.0.htmlContent",
      ),
    ).toBe(true);
  });

  it("accepts native htmlContent for non-markdown parser outputs", () => {
    const parsed = NormalizedParserOutputSchema.safeParse(
      createNormalizedOutput({
        type: "reveal-html",
        content: "<section><h1>Slide 1</h1></section>",
        htmlContent: "<section><h1>Slide 1</h1></section>",
      }),
    );

    expect(parsed.success).toBe(true);
    expect(parsed.data.slides[0].type).toBe("reveal-html");
    expect(parsed.data.slides[0].htmlContent).toContain("<section>");
  });
});
