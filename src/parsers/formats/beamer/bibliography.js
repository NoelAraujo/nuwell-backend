/**
 * Detect the bibliography citation style from the .tex source.
 * Returns: 'numeric' | 'authoryear' | 'alphabetic' | 'super'
 */
function detectBibCitationStyle(source) {
  const src = String(source || "");

  // natbib explicit option takes highest priority
  const natbibMatch = src.match(/\\usepackage\s*\[([^\]]*)\]\s*\{natbib\}/i);
  if (natbibMatch) {
    const opts = natbibMatch[1].toLowerCase();
    if (/\bnumbers\b/.test(opts)) return "numeric";
    if (/\bsuper\b/.test(opts)) return "super";
    if (/\bauthoryear\b/.test(opts)) return "authoryear";
  }

  // biblatex style= option
  const biblatexMatch = src.match(
    /\\usepackage\s*\[([^\]]*)\]\s*\{biblatex\}/i,
  );
  if (biblatexMatch) {
    const opts = biblatexMatch[1].toLowerCase();
    const styleMatch = opts.match(/\bstyle\s*=\s*([a-z-]+)/);
    if (styleMatch) {
      const s = styleMatch[1];
      if (/authoryear/.test(s)) return "authoryear";
      if (/alphabetic/.test(s)) return "alphabetic";
      if (/numeric/.test(s)) return "numeric";
    }
    return "numeric";
  }

  // \bibliographystyle{...}
  const bstMatch = src.match(/\\bibliographystyle\s*\{([^}]+)\}/);
  if (bstMatch) {
    const bst = bstMatch[1].toLowerCase().trim();
    if (/\b(plainnat|abbrvnat|humannat|apalike|chicago|mla|apa)\b/.test(bst))
      return "authoryear";
    if (/\balpha\b/.test(bst)) return "alphabetic";
    if (/\bunsrtnat\b/.test(bst)) return "numeric";
  }

  return "numeric";
}

/**
 * Detect the bibliography sort order from the .tex source.
 * Returns: 'appearance' | 'alpha'
 */
function detectBibSortOrder(source, bibStyle) {
  const src = String(source || "");

  if (bibStyle === "authoryear" || bibStyle === "alphabetic") return "alpha";

  // \bibliographystyle determines sort order authoritatively.
  // Appearance-ordered styles: unsrt, unsrtnat, ieeetr, acm.
  // Everything else (plain, plainnat, abbrv, abbrvnat, alpha, …) sorts alphabetically.
  const bstMatch = src.match(/\\bibliographystyle\s*\{([^}]+)\}/);
  if (bstMatch) {
    const bst = bstMatch[1].toLowerCase().trim();
    if (/\b(unsrt|unsrtnat|ieeetr|acm)\b/.test(bst)) return "appearance";
    return "alpha";
  }

  // No bibliographystyle directive: default to appearance order
  return "appearance";
}

/**
 * Extract the first author's last name from a BibTeX author string.
 * Handles "Last, First", "First Last" and "First Last and Second Author".
 */
function bibFirstAuthorLast(authorStr) {
  const raw = String(authorStr || "")
    .replace(/\s+/g, " ")
    .trim();
  const firstAuthor = raw.split(/\s+and\s+/i)[0].trim();
  if (firstAuthor.includes(",")) {
    return firstAuthor.split(",")[0].replace(/[{}]/g, "").trim();
  }
  const tokens = firstAuthor.replace(/[{}]/g, "").trim().split(/\s+/);
  return tokens[tokens.length - 1] || firstAuthor;
}

/**
 * Format the author portion for inline authoryear citations.
 * 1 author → "Smith"; 2 → "Smith & Jones"; 3+ → "Smith et al."
 */
function formatInlineAuthors(authorStr) {
  const raw = String(authorStr || "")
    .replace(/\s+/g, " ")
    .trim();
  const parts = raw
    .split(/\s+and\s+/i)
    .map((a) => a.trim())
    .filter(Boolean);
  if (!parts.length) return "Autor";

  const lastName = (a) => {
    const clean = a.replace(/[{}]/g, "").trim();
    if (clean.includes(",")) return clean.split(",")[0].trim();
    const tokens = clean.split(/\s+/);
    return tokens[tokens.length - 1] || clean;
  };

  if (parts.length === 1) return lastName(parts[0]);
  if (parts.length === 2)
    return `${lastName(parts[0])} & ${lastName(parts[1])}`;
  return `${lastName(parts[0])} et al.`;
}

/**
 * Format full author name(s) for the reference list.
 */
function formatFullAuthors(authorStr) {
  const raw = String(authorStr || "")
    .replace(/\s+/g, " ")
    .replace(/[{}]/g, "")
    .trim();
  return raw || "Autor desconhecido";
}

/**
 * Generate an alphabetic label like [Gon18] from a BibTeX entry.
 * Tracks already-used labels and appends a/b/c to disambiguate.
 */
function generateAlphaLabel(ref, usedLabels) {
  const author = String(ref.author || ref.editor || "");
  const year = String(ref.year || "");
  const yearSuffix = year.length >= 2 ? year.slice(-2) : year;
  const lastInitials = bibFirstAuthorLast(author)
    .replace(/[^a-zA-Z]/g, "")
    .slice(0, 3);
  let base = `${lastInitials}${yearSuffix}`;
  if (!base || base === yearSuffix) base = "Ref";

  let label = base;
  let suffix = 97; // 'a'
  while (usedLabels.has(label)) {
    label = base + String.fromCharCode(suffix++);
  }
  usedLabels.add(label);
  return label;
}

/**
 * Format a single inline citation replacement.
 * @param {string} cmdName - cite command name without backslash (e.g. 'citep', 'citet')
 * @param {string[]} keys - cite keys, already mapped
 * @param {Object} bibMap - key → bibtex entry tags
 * @param {Object} ctx - { citationNumbers, alphaLabels, bibStyle }
 */
function formatInlineCitationReplacement(cmdName, keys, bibMap, ctx) {
  const { citationNumbers, alphaLabels, bibStyle } = ctx;
  const cmd = cmdName.toLowerCase().replace(/\*$/, "");
  const textualCiteCommands = new Set(["citet", "textcite"]);
  const parentheticalCiteCommands = new Set([
    "cite",
    "citep",
    "parencite",
    "autocite",
    "footcite",
    "smartcite",
  ]);

  if (bibStyle === "super") {
    const nums = keys.map((k) => citationNumbers[k]);
    return `<sup>${nums.join(",")}</sup>`;
  }

  if (bibStyle === "alphabetic") {
    const labels = keys.map((k) => alphaLabels[k] || "?");
    return `[${labels.join("; ")}]`;
  }

  if (bibStyle === "authoryear") {
    const entries = keys.map((k) => {
      const ref = bibMap[k] || {};
      return {
        author: formatInlineAuthors(ref.author || ref.editor || ""),
        year: ref.year || "s.d.",
      };
    });

    if (cmd === "citeauthor") {
      return entries.map((e) => e.author).join("; ");
    }
    if (cmd === "citeyear") {
      return entries.map((e) => e.year).join(", ");
    }
    if (cmd === "citeyearpar") {
      return `(${entries.map((e) => e.year).join(", ")})`;
    }
    if (textualCiteCommands.has(cmd)) {
      return entries.map((e) => `${e.author} (${e.year})`).join("; ");
    }
    if (cmd === "citealt") {
      return entries.map((e) => `${e.author}, ${e.year}`).join("; ");
    }
    if (cmd === "citealp") {
      return entries.map((e) => `${e.author}, ${e.year}`).join("; ");
    }
    if (parentheticalCiteCommands.has(cmd)) {
      return `(${entries.map((e) => `${e.author}, ${e.year}`).join("; ")})`;
    }

    return `(${entries.map((e) => `${e.author}, ${e.year}`).join("; ")})`;
  }

  // numeric (default)
  const nums = keys.map((k) => citationNumbers[k]);
  return `[${nums.join(", ")}]`;
}

/**
 * Format one reference list entry.
 */
function formatReferenceEntry(key, ref, num, alphaLabel, bibStyle) {
  const author = formatFullAuthors(ref.author || ref.editor || "");
  const title = String(ref.title || "Sem título").replace(/[{}]/g, "");
  const year = ref.year || "s.d.";

  if (bibStyle === "authoryear") {
    return `${author}. "${title}". ${year}.\n\n`;
  }
  if (bibStyle === "alphabetic") {
    return `**[${alphaLabel}]** ${author}. "${title}". ${year}.\n\n`;
  }
  return `**[${num}]** ${author}. "${title}". ${year}.\n\n`;
}

export {
  detectBibCitationStyle,
  detectBibSortOrder,
  bibFirstAuthorLast,
  formatInlineAuthors,
  formatFullAuthors,
  generateAlphaLabel,
  formatInlineCitationReplacement,
  formatReferenceEntry,
};
