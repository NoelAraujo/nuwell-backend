import { describe, expect, it } from "vitest";

import {
  applyFontScaleToAbsoluteLength,
  buildIncludeGraphicsHtml,
  escapeAttrValue,
  normalizeCssLengthFromTeX,
  parseTrimValues,
  splitIncludeGraphicsOptions,
} from "../parsers/formats/beamer/graphics.js";

describe("Beamer graphics helpers", () => {
  it("splits includegraphics options without breaking nested comma groups", () => {
    expect(
      splitIncludeGraphicsOptions(
        "width=0.5\\textwidth, trim={1cm, 2cm, 3cm, 4cm}, clip, angle=90",
      ),
    ).toEqual([
      "width=0.5\\textwidth",
      "trim={1cm, 2cm, 3cm, 4cm}",
      "clip",
      "angle=90",
    ]);
  });

  it("normalizes TeX lengths and trim values into CSS-friendly measurements", () => {
    expect(normalizeCssLengthFromTeX("\\textwidth")).toBe("100%");
    expect(normalizeCssLengthFromTeX("0.25\\linewidth")).toBe("25%");
    expect(normalizeCssLengthFromTeX("12")).toBe("12pt");
    expect(normalizeCssLengthFromTeX("abc")).toBe("");

    expect(parseTrimValues("{1cm, 2cm, 3cm, 4cm}")).toEqual({
      left: "1cm",
      bottom: "2cm",
      right: "3cm",
      top: "4cm",
    });
    expect(parseTrimValues("1cm 2cm 3cm")).toBeNull();
  });

  it("escapes HTML attribute content and only scales physical lengths", () => {
    expect(escapeAttrValue("fig\"<&>'")).toBe("fig&quot;&lt;&amp;&gt;&#x27;");
    expect(applyFontScaleToAbsoluteLength("12pt")).toBe(
      "calc(12pt * var(--font-scale, 1))",
    );
    expect(applyFontScaleToAbsoluteLength("75%")).toBe("75%");
  });

  it("builds plain image html with normalized sizes and transforms", () => {
    const html = buildIncludeGraphicsHtml(
      "width=0.5\\textwidth,height=2cm,keepaspectratio,scale=1.5,angle=90",
      "figura.png",
    );

    expect(html).toContain("<img");
    expect(html).toContain('src="figura.png"');
    expect(html).toContain("width:50%");
    expect(html).toContain("height:calc(2cm * var(--font-scale, 1))");
    expect(html).toContain("transform:scale(1.5) rotate(-90deg)");
    expect(html).toContain("transform-origin:center center");
  });

  it("builds trim-wrapper html with trim metadata, clip flag, zoom, and escaped src", () => {
    const html = buildIncludeGraphicsHtml(
      "trim={1cm 2cm 3cm 4cm}, clip, scale=2",
      'grafico"x&y.png',
    );

    expect(html).toContain('<div class="beamer-trim-wrapper"');
    expect(html).toContain("overflow:hidden");
    expect(html).toContain('data-trim-left="1cm"');
    expect(html).toContain('data-trim-bottom="2cm"');
    expect(html).toContain('data-trim-right="3cm"');
    expect(html).toContain('data-trim-top="4cm"');
    expect(html).toContain('data-trim-clip="1"');
    expect(html).toContain('data-trim-zoom="2"');
    expect(html).toContain('src="grafico&quot;x&amp;y.png"');
  });
});
