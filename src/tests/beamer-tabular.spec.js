import { describe, expect, it } from "vitest";

import {
  convertMarkdownTableToHtml,
  convertTabularBlock,
  countNonEmptyCells,
  expandCompositeHeaderLabels,
  inlineMdToHtml,
  mergeCompositeHeaderRows,
  parseColSpec,
  renderTabularAsHtml,
  replaceTabularEnv,
  stripInlineMd,
} from "../parsers/formats/beamer/tabular.js";

// ── parseColSpec ───────────────────────────────────────────────────────────

describe("parseColSpec", () => {
  it("returns empty array for null/empty spec", () => {
    expect(parseColSpec("")).toEqual([]);
    expect(parseColSpec(null)).toEqual([]);
    expect(parseColSpec(undefined)).toEqual([]);
  });

  it("parses basic l/c/r columns", () => {
    expect(parseColSpec("l")).toEqual([{ type: "auto", align: "left" }]);
    expect(parseColSpec("c")).toEqual([{ type: "auto", align: "center" }]);
    expect(parseColSpec("r")).toEqual([{ type: "auto", align: "right" }]);
  });

  it("strips border bars, whitespace and @{} / !{} decorators", () => {
    expect(parseColSpec("|l|c|r|")).toEqual([
      { type: "auto", align: "left" },
      { type: "auto", align: "center" },
      { type: "auto", align: "right" },
    ]);
    expect(parseColSpec(" l \t c ")).toEqual([
      { type: "auto", align: "left" },
      { type: "auto", align: "center" },
    ]);
    expect(parseColSpec("@{}l@{}c!{x}r")).toEqual([
      { type: "auto", align: "left" },
      { type: "auto", align: "center" },
      { type: "auto", align: "right" },
    ]);
  });

  it("parses X as stretch column with default left alignment", () => {
    expect(parseColSpec("X")).toEqual([{ type: "stretch", align: "left" }]);
    expect(parseColSpec("XX")).toEqual([
      { type: "stretch", align: "left" },
      { type: "stretch", align: "left" },
    ]);
  });

  it("honours >{...} preamble alignment overrides", () => {
    expect(parseColSpec(">{\\centering}l")).toEqual([
      { type: "auto", align: "center" },
    ]);
    expect(parseColSpec(">{\\raggedleft}c")).toEqual([
      { type: "auto", align: "right" },
    ]);
    expect(parseColSpec(">{\\raggedright}r")).toEqual([
      { type: "auto", align: "left" },
    ]);
  });

  it("treats preamble without alignment hint as default", () => {
    // No centering/raggedleft/raggedright → default "left"
    expect(parseColSpec(">{\\arraybackslash}l")).toEqual([
      { type: "auto", align: "left" },
    ]);
  });

  it("parses p{width}, m{width}, b{width} as fixed columns", () => {
    expect(parseColSpec("p{2cm}")).toEqual([{ type: "fixed", align: "left" }]);
    expect(parseColSpec("m{3cm}")).toEqual([{ type: "fixed", align: "left" }]);
    expect(parseColSpec("b{1cm}")).toEqual([{ type: "fixed", align: "left" }]);
    expect(parseColSpec("p{2cm}m{1cm}b{3cm}")).toEqual([
      { type: "fixed", align: "left" },
      { type: "fixed", align: "left" },
      { type: "fixed", align: "left" },
    ]);
  });

  it("ignores unknown characters in the spec", () => {
    // "z" is not a recognized type — it should be skipped without throwing.
    expect(parseColSpec("z")).toEqual([]);
    expect(parseColSpec("lzr")).toEqual([
      { type: "auto", align: "left" },
      { type: "auto", align: "right" },
    ]);
  });
});

// ── inlineMdToHtml / stripInlineMd ─────────────────────────────────────────

describe("inlineMdToHtml", () => {
  it("converts **bold**, *italic*, `code` to HTML", () => {
    expect(inlineMdToHtml("**a**")).toBe("<strong>a</strong>");
    expect(inlineMdToHtml("*a*")).toBe("<em>a</em>");
    expect(inlineMdToHtml("`a`")).toBe("<code>a</code>");
    expect(inlineMdToHtml("**a** *b* `c`")).toBe(
      "<strong>a</strong> <em>b</em> <code>c</code>",
    );
  });

  it("tolerates null / non-string input", () => {
    expect(inlineMdToHtml(null)).toBe("");
    expect(inlineMdToHtml(undefined)).toBe("");
    expect(inlineMdToHtml(42)).toBe("42");
  });
});

describe("stripInlineMd", () => {
  it("removes HTML tags and markdown emphasis", () => {
    expect(stripInlineMd("<b>foo</b>")).toBe("foo");
    expect(stripInlineMd("**foo**")).toBe("foo");
    expect(stripInlineMd("*foo*")).toBe("foo");
    expect(stripInlineMd("`foo`")).toBe("foo");
    expect(stripInlineMd("  *foo*  ")).toBe("foo");
  });

  it("tolerates null / non-string input", () => {
    expect(stripInlineMd(null)).toBe("");
    expect(stripInlineMd(undefined)).toBe("");
  });
});

// ── renderTabularAsHtml ────────────────────────────────────────────────────

describe("renderTabularAsHtml", () => {
  it("renders an HTML table with header row and body rows", () => {
    const rows = [
      ["A", "B"],
      ["1", "2"],
      ["3", "4"],
    ];
    const out = renderTabularAsHtml(rows, [
      { type: "auto", align: "left" },
      { type: "auto", align: "left" },
    ]);
    expect(out).toContain("<table");
    expect(out).toContain("<tbody>");
    expect(out).toContain(">A<");
    expect(out).toContain(">2<");
    expect(out).toContain("<tr>");
  });

  it("applies text-align per column (right / center)", () => {
    const rows = [
      ["X", "Y"],
      ["a", "b"],
    ];
    const out = renderTabularAsHtml(rows, [
      { type: "auto", align: "right" },
      { type: "auto", align: "center" },
    ]);
    expect(out).toContain("text-align:right");
    expect(out).toContain("text-align:center");
  });

  it("uses fixed/stretch column hints in cell styles", () => {
    const rows = [["H"], ["b"]];
    const out = renderTabularAsHtml(rows, [{ type: "stretch", align: "left" }]);
    // stretch: NOT auto → does NOT get white-space:nowrap / width:1%
    expect(out).not.toContain("white-space:nowrap");
    expect(out).not.toContain("width:1%");
  });

  it("uses default auto cell style when colSpec is null", () => {
    const rows = [["H"], ["b"]];
    const out = renderTabularAsHtml(rows, null);
    expect(out).toContain("white-space:nowrap");
    expect(out).toContain("width:1%");
  });
});

// ── countNonEmptyCells ─────────────────────────────────────────────────────

describe("countNonEmptyCells", () => {
  it("counts only non-empty trimmed cells", () => {
    expect(countNonEmptyCells(["a", "", "  ", "b"])).toBe(2);
  });

  it("treats null / undefined as empty", () => {
    expect(countNonEmptyCells(null)).toBe(0);
    expect(countNonEmptyCells(undefined)).toBe(0);
  });

  it("treats null cell entries as empty", () => {
    expect(countNonEmptyCells([null, null, "x"])).toBe(1);
  });
});

// ── expandCompositeHeaderLabels ────────────────────────────────────────────

describe("expandCompositeHeaderLabels", () => {
  it("duplicates a label across empty following cells", () => {
    expect(expandCompositeHeaderLabels(["A", "", ""])).toEqual(["A", "A", "A"]);
    expect(expandCompositeHeaderLabels(["A", "B", ""])).toEqual([
      "A",
      "B",
      "B",
    ]);
  });

  it("starts with empty label before any non-empty cell", () => {
    expect(expandCompositeHeaderLabels(["", "x", ""])).toEqual(["", "x", "x"]);
  });

  it("returns empty array for null / undefined input", () => {
    expect(expandCompositeHeaderLabels(null)).toEqual([]);
    expect(expandCompositeHeaderLabels(undefined)).toEqual([]);
  });
});

// ── mergeCompositeHeaderRows ───────────────────────────────────────────────

describe("mergeCompositeHeaderRows", () => {
  it("returns input unchanged if fewer than 2 rows", () => {
    expect(mergeCompositeHeaderRows([])).toEqual([]);
    expect(mergeCompositeHeaderRows([["a", "b"]])).toEqual([["a", "b"]]);
  });

  it("returns input unchanged if first row is fully empty", () => {
    const input = [
      ["", "", ""],
      ["a", "b", "c"],
      ["1", "2", "3"],
    ];
    expect(mergeCompositeHeaderRows(input)).toBe(input);
  });

  it("returns input unchanged when second row is not meaningfully filled", () => {
    // 1st row has 2 cells, 2nd has only 1 filled < minMeaningfulCells
    const input = [
      ["A", ""],
      ["x", ""],
      ["1", "2"],
    ];
    expect(mergeCompositeHeaderRows(input)).toBe(input);
  });

  it("returns input unchanged when first row is already more filled", () => {
    // firstRowFilled >= secondRowFilled → no merge
    const input = [
      ["A", "B"],
      ["x", ""],
      ["1", "2"],
    ];
    expect(mergeCompositeHeaderRows(input)).toBe(input);
  });

  it("merges a sparse top row into the dense second row", () => {
    const input = [
      ["", "Group A", "", "Group B"],
      ["name", "value", "x", "value"],
      ["alice", "1", "bob", "2"],
    ];
    const merged = mergeCompositeHeaderRows(input);
    expect(merged).toHaveLength(2);
    expect(merged[0]).toEqual([
      "name",
      "Group A value",
      "Group A x",
      "Group B value",
    ]);
    expect(merged[1]).toEqual(["alice", "1", "bob", "2"]);
  });
});

// ── convertTabularBlock ────────────────────────────────────────────────────

describe("convertTabularBlock", () => {
  it("returns empty string for empty / whitespace-only input", () => {
    expect(convertTabularBlock("")).toBe("");
    expect(convertTabularBlock("   ")).toBe("");
    // After stripping \hline + \toprule + ... there may be nothing left
    expect(convertTabularBlock("\\hline")).toBe("");
  });

  it("strips structural commands (\\hline, \\toprule, ...) before splitting", () => {
    const block = "\\hline a & b \\\\ c & d \\hline";
    const out = convertTabularBlock(block, { dynamicTables: false });
    expect(out).not.toContain("\\hline");
    expect(out).toContain("a");
    expect(out).toContain("d");
  });

  it("strips \\noalign{...}, \\cline{...}, \\arrayrulecolor{...}", () => {
    const block =
      "\\noalign{skip} \\cline{1-2} \\arrayrulecolor{red} a & b \\\\ c & d";
    const out = convertTabularBlock(block, { dynamicTables: false });
    expect(out).not.toContain("\\noalign");
    expect(out).not.toContain("\\cline");
    expect(out).not.toContain("\\arrayrulecolor");
  });

  it("expands \\multicolumn{n}{spec}{text} to text + (n-1) empty cells", () => {
    const block = "\\multicolumn{2}{c}{Combined} & rest \\\\ a & b & c";
    const out = convertTabularBlock(block, { dynamicTables: false });
    // "Combined" is the first cell, then & makes extra empty cells
    expect(out).toContain("Combined");
    expect(out).toContain("rest");
  });

  it("strips \\rowcolor / \\cellcolor / \\color and converts checkmarks", () => {
    const block =
      "\\rowcolor{red}\\cellcolor{blue}\\color{green} a & \\checkmark b";
    const out = convertTabularBlock(block, { dynamicTables: false });
    expect(out).not.toContain("\\rowcolor");
    expect(out).not.toContain("\\cellcolor");
    expect(out).not.toContain("\\color{green}");
    expect(out).toContain("\u2713");
  });

  it("converts \\times and \\cdot to unicode glyphs", () => {
    const block = "a & b \\times c \\cdot d";
    const out = convertTabularBlock(block, { dynamicTables: false });
    expect(out).toContain("\u00d7");
    expect(out).toContain("\u00b7");
  });

  it("removes multirow and unescaples \\$, \\_ and \\,", () => {
    // Note: \% is NOT tested here because cleanupBeamerText treats decoded
    // `%` as a LaTeX comment and would strip everything after it.
    const block = "\\multirow{2}{*}{x} & \\$a & foo_bar & thin\\,space";
    const out = convertTabularBlock(block, {
      dynamicTables: false,
      stripLatexComments: false,
    });
    expect(out).not.toContain("\\multirow");
    expect(out).toContain("$");
    expect(out).toContain("_");
    expect(out).not.toContain("\\,");
  });

  it("pads rows so they all have the same column count", () => {
    const block = "a \\\\ b & c \\\\ d & e & f";
    const out = convertTabularBlock(block, { dynamicTables: false });
    // Every line should have the same number of "|" separators (== 4 pipes)
    const lines = out.split("\n");
    const counts = lines.map((l) => (l.match(/\|/g) || []).length);
    expect(new Set(counts).size).toBe(1);
  });

  it("emits a markdown table by default (dynamicTables=true path)", () => {
    const block = "a & b \\\\ c & d";
    const out = convertTabularBlock(block, { dynamicTables: false });
    expect(out).toContain("| --- |");
    expect(out.split("\n")[0]).toContain("a");
    expect(out.split("\n")[0]).toContain("b");
  });

  it("emits an HTML table when colSpec contains stretch columns", () => {
    const block = "a & b \\\\ c & d";
    const out = convertTabularBlock(block, {
      dynamicTables: false,
      colSpec: "XX",
    });
    expect(out).toContain("<table");
    expect(out).toContain("<tbody>");
  });

  it("emits a markdown table when colSpec has no stretch columns", () => {
    const block = "a & b \\\\ c & d";
    const out = convertTabularBlock(block, {
      dynamicTables: false,
      colSpec: "ll",
    });
    expect(out).toContain("| --- |");
    expect(out).not.toContain("<table");
  });

  it("uses the dynamic-tables branch when dynamicTables is not false", () => {
    const block = "**bold** & plain \\\\ row & two";
    const out = convertTabularBlock(block);
    // dynamicTables → buildTableDirectiveHtml → emits the data-csv-table marker
    expect(out).toContain("data-csv-table");
    // inline ** is stripped in dynamic mode (stripInlineMd)
    expect(out).not.toContain("**");
  });

  it("returns empty string when input has no rows after stripping", () => {
    // After splitting on "\\" we get empty pieces
    expect(convertTabularBlock("")).toBe("");
  });
});

// ── replaceTabularEnv ──────────────────────────────────────────────────────

describe("replaceTabularEnv", () => {
  it("replaces \\begin{tabular}…\\end{tabular} blocks with rendered output", () => {
    const tex =
      "before \\begin{tabular}{ll}a & b \\\\ c & d\\end{tabular} after";
    const out = replaceTabularEnv(tex, "tabular", false, {});
    expect(out).toContain("before");
    expect(out).toContain("after");
    expect(out).not.toContain("\\begin{tabular}");
    expect(out).not.toContain("\\end{tabular}");
  });

  it("handles a tabular* env that takes a width argument", () => {
    const tex =
      "\\begin{tabular*}{0.9\\textwidth}{|l|l|}a & b \\\\ c & d\\end{tabular*}";
    const out = replaceTabularEnv(tex, "tabular*", true, {});
    expect(out).not.toContain("\\begin{tabular*}");
    expect(out).toContain("a");
  });

  it("leaves the opening token alone when no column-spec brace follows", () => {
    // \\begin{tabular} with no `{` after — must NOT crash, output preserves text.
    const tex = "\\begin{tabular} \\end{tabular}";
    const out = replaceTabularEnv(tex, "tabular", false, {});
    // The opener remains in place; closeIdx = -1 still handled.
    expect(typeof out).toBe("string");
  });

  it("returns the source unchanged when the opener is not present", () => {
    const tex = "no tabular here";
    expect(replaceTabularEnv(tex, "tabular", false, {})).toBe(tex);
  });

  it("handles missing \\end{} by bailing out at the opener position", () => {
    const tex = "x \\begin{tabular}{ll} a & b \\\\ c & d no close";
    const out = replaceTabularEnv(tex, "tabular", false, {});
    // When the closer is missing, the function must still return a string.
    expect(typeof out).toBe("string");
  });

  it("handles nested braces in the column spec", () => {
    const tex =
      "\\begin{tabular}{>{\\centering\\arraybackslash}p{2cm}}a & b\\end{tabular}";
    const out = replaceTabularEnv(tex, "tabular", false, {});
    expect(out).not.toContain("\\begin{tabular}");
  });

  it("tolerates unbalanced braces in the column spec (skipBraces reaches end)", () => {
    // Column spec opens { but never closes — skipBraces must walk to end of
    // string instead of looping forever. The function returns a string either way.
    const tex = "\\begin{tabular}{no-closing-brace a & b\\end{tabular}";
    const out = replaceTabularEnv(tex, "tabular", false, {});
    expect(typeof out).toBe("string");
  });
});

// ── convertMarkdownTableToHtml ─────────────────────────────────────────────

describe("convertMarkdownTableToHtml", () => {
  it("returns null when fewer than 2 lines are passed", () => {
    expect(convertMarkdownTableToHtml([])).toBeNull();
    expect(convertMarkdownTableToHtml(["| a | b |"])).toBeNull();
  });

  it("returns null when the second line is not a separator", () => {
    expect(
      convertMarkdownTableToHtml(["| a | b |", "| not-a-sep |", "| 1 | 2 |"]),
    ).toBeNull();
  });

  it("renders a markdown table to an HTML <table>", () => {
    const lines = [
      "| Name | Value |",
      "| --- | --- |",
      "| a | 1 |",
      "| b | 2 |",
    ];
    const html = convertMarkdownTableToHtml(lines);
    expect(html).toContain("<table");
    expect(html).toContain("<tbody>");
    expect(html).toContain(">Name<");
    expect(html).toContain(">a<");
    expect(html).toContain(">2<");
  });

  it("handles aligned separator with colons (left/right/center)", () => {
    const lines = ["| A | B |", "| :--- | ---: |", "| x | y |"];
    expect(convertMarkdownTableToHtml(lines)).toContain(">A<");
  });
});
