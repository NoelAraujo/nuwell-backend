import { describe, expect, it } from "vitest";

import {
  bibFirstAuthorLast,
  detectBibCitationStyle,
  detectBibSortOrder,
  formatFullAuthors,
  formatInlineAuthors,
  formatInlineCitationReplacement,
  formatReferenceEntry,
  generateAlphaLabel,
} from "../parsers/formats/beamer/bibliography.js";

// ── detectBibCitationStyle ────────────────────────────────────────────────

describe("detectBibCitationStyle", () => {
  it("returns numeric when no recognised package or directive is found", () => {
    expect(detectBibCitationStyle("")).toBe("numeric");
    expect(detectBibCitationStyle(null)).toBe("numeric");
    expect(detectBibCitationStyle(undefined)).toBe("numeric");
    expect(detectBibCitationStyle("\\documentclass{beamer}")).toBe("numeric");
  });

  it("honours natbib options (numbers, super, authoryear)", () => {
    expect(detectBibCitationStyle("\\usepackage[round, numbers]{natbib}")).toBe(
      "numeric",
    );
    expect(detectBibCitationStyle("\\usepackage[super]{natbib}")).toBe("super");
    expect(detectBibCitationStyle("\\usepackage[authoryear]{natbib}")).toBe(
      "authoryear",
    );
  });

  it("falls back to numeric when natbib has no recognised option", () => {
    // Neither numbers / super / authoryear present
    expect(detectBibCitationStyle("\\usepackage[round]{natbib}")).toBe(
      "numeric",
    );
  });

  it("honours biblatex style= options (authoryear, alphabetic, numeric)", () => {
    expect(
      detectBibCitationStyle("\\usepackage[style=authoryear]{biblatex}"),
    ).toBe("authoryear");
    expect(
      detectBibCitationStyle("\\usepackage[style=alphabetic]{biblatex}"),
    ).toBe("alphabetic");
    expect(
      detectBibCitationStyle("\\usepackage[style=numeric]{biblatex}"),
    ).toBe("numeric");
  });

  it("defaults to numeric when biblatex is loaded with no style= option", () => {
    expect(detectBibCitationStyle("\\usepackage{biblatex}")).toBe("numeric");
  });

  it("falls back to numeric for biblatex with an unrecognised style= value", () => {
    // style= is present but its value is not authoryear / alphabetic / numeric
    expect(
      detectBibCitationStyle("\\usepackage[style=verbose-note]{biblatex}"),
    ).toBe("numeric");
  });

  it("recognises \\bibliographystyle plainnat family as authoryear", () => {
    for (const style of [
      "plainnat",
      "abbrvnat",
      "humannat",
      "apalike",
      "chicago",
      "mla",
      "apa",
    ]) {
      expect(detectBibCitationStyle(`\\bibliographystyle{${style}}`)).toBe(
        "authoryear",
      );
    }
  });

  it("recognises \\bibliographystyle alpha as alphabetic", () => {
    expect(detectBibCitationStyle("\\bibliographystyle{alpha}")).toBe(
      "alphabetic",
    );
  });

  it("recognises \\bibliographystyle unsrtnat as numeric", () => {
    expect(detectBibCitationStyle("\\bibliographystyle{unsrtnat}")).toBe(
      "numeric",
    );
  });

  it("falls back to numeric when \\bibliographystyle is unknown", () => {
    expect(detectBibCitationStyle("\\bibliographystyle{whatever}")).toBe(
      "numeric",
    );
  });
});

// ── detectBibSortOrder ────────────────────────────────────────────────────

describe("detectBibSortOrder", () => {
  it("returns 'alpha' for authoryear / alphabetic styles regardless of source", () => {
    expect(detectBibSortOrder("", "authoryear")).toBe("alpha");
    expect(detectBibSortOrder("\\bibliographystyle{unsrt}", "alphabetic")).toBe(
      "alpha",
    );
  });

  it("returns 'appearance' for appearance-ordered bst styles", () => {
    for (const style of ["unsrt", "unsrtnat", "ieeetr", "acm"]) {
      expect(
        detectBibSortOrder(`\\bibliographystyle{${style}}`, "numeric"),
      ).toBe("appearance");
    }
  });

  it("returns 'alpha' for other bst styles (plain, alpha, etc.)", () => {
    expect(detectBibSortOrder("\\bibliographystyle{plain}", "numeric")).toBe(
      "alpha",
    );
    expect(detectBibSortOrder("\\bibliographystyle{alpha}", "numeric")).toBe(
      "alpha",
    );
    expect(detectBibSortOrder("\\bibliographystyle{abbrv}", "numeric")).toBe(
      "alpha",
    );
  });

  it("defaults to 'appearance' when no bibliographystyle is given", () => {
    expect(detectBibSortOrder("", "numeric")).toBe("appearance");
    expect(detectBibSortOrder(null, "numeric")).toBe("appearance");
  });
});

// ── bibFirstAuthorLast ────────────────────────────────────────────────────

describe("bibFirstAuthorLast", () => {
  it("extracts the last name from 'Last, First' format", () => {
    expect(bibFirstAuthorLast("Smith, Alice")).toBe("Smith");
    expect(bibFirstAuthorLast("Gonçalves, J. and Silva, M.")).toBe("Gonçalves");
  });

  it("extracts the last token from 'First Last' format", () => {
    expect(bibFirstAuthorLast("Alice Smith")).toBe("Smith");
    expect(bibFirstAuthorLast("Alice Smith and Bob Jones")).toBe("Smith");
  });

  it("strips BibTeX grouping braces from the result", () => {
    expect(bibFirstAuthorLast("{Gonçalves}, J.")).toBe("Gonçalves");
    expect(bibFirstAuthorLast("J. {Silva}")).toBe("Silva");
  });

  it("tolerates null / undefined / empty input", () => {
    expect(bibFirstAuthorLast(null)).toBe("");
    expect(bibFirstAuthorLast(undefined)).toBe("");
    expect(bibFirstAuthorLast("")).toBe("");
  });

  it("collapses internal whitespace before parsing", () => {
    expect(bibFirstAuthorLast("Alice    Smith    and    Bob Jones")).toBe(
      "Smith",
    );
  });
});

// ── formatInlineAuthors ───────────────────────────────────────────────────

describe("formatInlineAuthors", () => {
  it("returns the last name for a single author", () => {
    expect(formatInlineAuthors("Alice Smith")).toBe("Smith");
    expect(formatInlineAuthors("Smith, Alice")).toBe("Smith");
    expect(formatInlineAuthors("Alice {Smith}")).toBe("Smith");
  });

  it("returns 'Last1 & Last2' for two authors", () => {
    expect(formatInlineAuthors("Alice Smith and Bob Jones")).toBe(
      "Smith & Jones",
    );
  });

  it("returns 'Last1 et al.' for three or more authors", () => {
    expect(
      formatInlineAuthors("Alice Smith and Bob Jones and Carol Brown"),
    ).toBe("Smith et al.");
  });

  it("returns 'Autor' for empty / null / undefined input", () => {
    expect(formatInlineAuthors(null)).toBe("Autor");
    expect(formatInlineAuthors(undefined)).toBe("Autor");
    expect(formatInlineAuthors("")).toBe("Autor");
  });

  it("filters out empty AND-separated parts", () => {
    expect(formatInlineAuthors("Alice Smith and   and Bob Jones")).toBe(
      "Smith & Jones",
    );
  });
});

// ── formatFullAuthors ─────────────────────────────────────────────────────

describe("formatFullAuthors", () => {
  it("returns the raw string with braces stripped and whitespace collapsed", () => {
    expect(formatFullAuthors("Alice {Smith} and    Bob Jones")).toBe(
      "Alice Smith and Bob Jones",
    );
  });

  it("returns 'Autor desconhecido' for null / undefined / empty", () => {
    expect(formatFullAuthors(null)).toBe("Autor desconhecido");
    expect(formatFullAuthors(undefined)).toBe("Autor desconhecido");
    expect(formatFullAuthors("")).toBe("Autor desconhecido");
  });
});

// ── generateAlphaLabel ────────────────────────────────────────────────────

describe("generateAlphaLabel", () => {
  it("builds label as <authorLastInitials><year2digits>", () => {
    const used = new Set();
    expect(
      generateAlphaLabel({ author: "Alice Smith", year: "2018" }, used),
    ).toBe("Smi18");
  });

  it("uses editor when author is missing", () => {
    const used = new Set();
    expect(
      generateAlphaLabel({ editor: "Bob Jones", year: "2020" }, used),
    ).toBe("Jon20");
  });

  it("falls back to 'Ref' when no author and no editor are provided", () => {
    const used = new Set();
    expect(generateAlphaLabel({ year: "2020" }, used)).toBe("Ref");
  });

  it("disambiguates with a/b/c suffix when the base label is already used", () => {
    const used = new Set(["Smi18"]);
    expect(
      generateAlphaLabel({ author: "Alice Smith", year: "2018" }, used),
    ).toBe("Smi18a");
    expect(
      generateAlphaLabel({ author: "Alice Smith", year: "2018" }, used),
    ).toBe("Smi18b");
  });

  it("handles very short or missing years in the alpha label", () => {
    const used = new Set();
    // year shorter than 2 chars → yearSuffix === year (verbatim)
    expect(generateAlphaLabel({ author: "Alice", year: "9" }, used)).toBe(
      "Ali9",
    );
    // no year at all → yearSuffix empty → base becomes "Ref" (or last name with no year)
    expect(generateAlphaLabel({ author: "Alice Smith" }, used)).toBe("Smi");
  });

  it("strips non-letter characters from the author last name", () => {
    const used = new Set();
    // "Gonçalves" → keep ASCII letters only
    expect(
      generateAlphaLabel({ author: "Gonçalves, J.", year: "2019" }, used),
    ).toBe("Gon19");
  });
});

// ── formatInlineCitationReplacement ───────────────────────────────────────

describe("formatInlineCitationReplacement", () => {
  const bibMap = {
    silva2024: { author: "Alice Silva", year: "2024" },
    gomes2020: { author: "Bob Gomes and Carol Dias", year: "2020" },
    unknown: undefined,
  };

  it("numeric style formats as [1, 2]", () => {
    const ctx = {
      citationNumbers: { silva2024: 1, gomes2020: 2 },
      alphaLabels: {},
      bibStyle: "numeric",
    };
    expect(
      formatInlineCitationReplacement("cite", ["silva2024"], bibMap, ctx),
    ).toBe("[1]");
    expect(
      formatInlineCitationReplacement(
        "cite",
        ["silva2024", "gomes2020"],
        bibMap,
        ctx,
      ),
    ).toBe("[1, 2]");
  });

  it("super style formats keys as comma-joined <sup> numbers", () => {
    const ctx = {
      citationNumbers: { silva2024: 3, gomes2020: 4 },
      alphaLabels: {},
      bibStyle: "super",
    };
    expect(
      formatInlineCitationReplacement(
        "cite",
        ["silva2024", "gomes2020"],
        bibMap,
        ctx,
      ),
    ).toBe("<sup>3,4</sup>");
  });

  it("alphabetic style formats keys as [Label1; Label2]", () => {
    const ctx = {
      citationNumbers: {},
      alphaLabels: { silva2024: "Sil24", gomes2020: "Gom20" },
      bibStyle: "alphabetic",
    };
    expect(
      formatInlineCitationReplacement(
        "cite",
        ["silva2024", "gomes2020"],
        bibMap,
        ctx,
      ),
    ).toBe("[Sil24; Gom20]");
  });

  it("alphabetic style falls back to '?' for unknown keys", () => {
    const ctx = {
      citationNumbers: {},
      alphaLabels: { silva2024: "Sil24" },
      bibStyle: "alphabetic",
    };
    expect(
      formatInlineCitationReplacement("cite", ["missing"], bibMap, ctx),
    ).toBe("[?]");
  });

  it("authoryear style formats parenthetical cites as (Author, year)", () => {
    const ctx = {
      citationNumbers: {},
      alphaLabels: {},
      bibStyle: "authoryear",
    };
    expect(
      formatInlineCitationReplacement("citep", ["silva2024"], bibMap, ctx),
    ).toBe("(Silva, 2024)");
  });

  it("authoryear style joins multiple cites with '; '", () => {
    const ctx = {
      citationNumbers: {},
      alphaLabels: {},
      bibStyle: "authoryear",
    };
    // 2 authors → "Last1 & Last2", 3+ authors → "Last1 et al."
    expect(
      formatInlineCitationReplacement(
        "cite",
        ["silva2024", "gomes2020"],
        bibMap,
        ctx,
      ),
    ).toBe("(Silva, 2024; Gomes & Dias, 2020)");
    // 3 authors → "Last1 et al."
    const bib3 = { a: { author: "A One and B Two and C Three", year: "2020" } };
    expect(formatInlineCitationReplacement("cite", ["a"], bib3, ctx)).toBe(
      "(One et al., 2020)",
    );
  });

  it("authoryear citeauthor returns just the author string", () => {
    const ctx = {
      citationNumbers: {},
      alphaLabels: {},
      bibStyle: "authoryear",
    };
    expect(
      formatInlineCitationReplacement("citeauthor", ["silva2024"], bibMap, ctx),
    ).toBe("Silva");
  });

  it("authoryear citeyear returns just the year", () => {
    const ctx = {
      citationNumbers: {},
      alphaLabels: {},
      bibStyle: "authoryear",
    };
    expect(
      formatInlineCitationReplacement("citeyear", ["silva2024"], bibMap, ctx),
    ).toBe("2024");
  });

  it("authoryear citeyearpar wraps the year in parentheses", () => {
    const ctx = {
      citationNumbers: {},
      alphaLabels: {},
      bibStyle: "authoryear",
    };
    expect(
      formatInlineCitationReplacement(
        "citeyearpar",
        ["silva2024"],
        bibMap,
        ctx,
      ),
    ).toBe("(2024)");
  });

  it("authoryear citet/textcite format as 'Author (year)'", () => {
    const ctx = {
      citationNumbers: {},
      alphaLabels: {},
      bibStyle: "authoryear",
    };
    expect(
      formatInlineCitationReplacement("citet", ["silva2024"], bibMap, ctx),
    ).toBe("Silva (2024)");
    expect(
      formatInlineCitationReplacement("textcite", ["silva2024"], bibMap, ctx),
    ).toBe("Silva (2024)");
  });

  it("authoryear citealt and citealp format as 'Author, year'", () => {
    const ctx = {
      citationNumbers: {},
      alphaLabels: {},
      bibStyle: "authoryear",
    };
    expect(
      formatInlineCitationReplacement("citealt", ["silva2024"], bibMap, ctx),
    ).toBe("Silva, 2024");
    expect(
      formatInlineCitationReplacement("citealp", ["silva2024"], bibMap, ctx),
    ).toBe("Silva, 2024");
  });

  it("authoryear uses editor when author is missing", () => {
    const ctx = {
      citationNumbers: {},
      alphaLabels: {},
      bibStyle: "authoryear",
    };
    expect(
      formatInlineCitationReplacement(
        "citep",
        ["unknown"],
        { unknown: { editor: "Editor, Solo" } },
        ctx,
      ),
    ).toBe("(Editor, s.d.)");
  });

  it("numeric style strips the * suffix from the command name", () => {
    const ctx = {
      citationNumbers: { silva2024: 1 },
      alphaLabels: {},
      bibStyle: "numeric",
    };
    expect(
      formatInlineCitationReplacement("cite*", ["silva2024"], bibMap, ctx),
    ).toBe("[1]");
  });

  it("authoryear falls back to (Author, year) for unknown commands", () => {
    const ctx = {
      citationNumbers: {},
      alphaLabels: {},
      bibStyle: "authoryear",
    };
    // 'citex' is not in any of the authoryear-specific branches
    expect(
      formatInlineCitationReplacement("citex", ["silva2024"], bibMap, ctx),
    ).toBe("(Silva, 2024)");
  });
});

// ── formatReferenceEntry ─────────────────────────────────────────────────

describe("formatReferenceEntry", () => {
  it("numeric style emits ** [n] Author. Title. Year.", () => {
    const out = formatReferenceEntry(
      "key",
      { author: "Alice Smith", title: "On Things", year: "2024" },
      3,
      undefined,
      "numeric",
    );
    expect(out).toContain("[3]");
    expect(out).toContain("Alice Smith");
    expect(out).toContain("On Things");
    expect(out).toContain("2024");
    expect(out.startsWith("**[3]**")).toBe(true);
  });

  it("alphabetic style emits ** [Label] Author. Title. Year.", () => {
    const out = formatReferenceEntry(
      "key",
      { author: "Alice Smith", title: "On Things", year: "2024" },
      undefined,
      "Smi24",
      "alphabetic",
    );
    expect(out).toContain("[Smi24]");
    expect(out).toContain("Alice Smith");
    expect(out.startsWith("**[Smi24]**")).toBe(true);
  });

  it("authoryear style omits the bracketed label", () => {
    const out = formatReferenceEntry(
      "key",
      { author: "Alice Smith", title: "On Things", year: "2024" },
      undefined,
      undefined,
      "authoryear",
    );
    expect(out).not.toContain("[");
    expect(out.startsWith("Alice Smith.")).toBe(true);
    expect(out).toContain("On Things");
    expect(out).toContain("2024");
  });

  it("falls back to 'Sem título' and 's.d.' when fields are missing", () => {
    const out = formatReferenceEntry(
      "key",
      { author: "Alice" },
      1,
      undefined,
      "numeric",
    );
    expect(out).toContain("Sem título");
    expect(out).toContain("s.d.");
  });

  it("strips braces from the title", () => {
    const out = formatReferenceEntry(
      "key",
      { author: "X", title: "The {Braced} Title", year: "2024" },
      1,
      undefined,
      "numeric",
    );
    expect(out).toContain("The Braced Title");
  });

  it("uses editor as a fallback for author field", () => {
    const out = formatReferenceEntry(
      "key",
      { editor: "Edith Editor", title: "T", year: "2024" },
      1,
      undefined,
      "numeric",
    );
    expect(out).toContain("Edith Editor");
  });
});
