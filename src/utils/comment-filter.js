/**
 * Detects the comment syntax group from a filename, extension, or language alias.
 * This is used to normalize typing/code exercises before sending them to clients.
 *
 * @param {string} filenameOrLanguage
 * @returns {string}
 */
export function detectLanguage(filenameOrLanguage) {
  const raw = String(filenameOrLanguage || "")
    .trim()
    .toLowerCase();
  if (!raw) return "plain";

  const aliases = {
    javascript: "js",
    typescript: "ts",
    python: "py",
    shell: "sh",
    powershell: "ps1",
    csharp: "cs",
    cpp: "cpp",
    cxx: "cpp",
    golang: "go",
    html: "html",
    markdown: "md",
  };

  const normalizedPath = raw.replace(/\\/g, "/");
  const lastSegment = normalizedPath.split("/").pop() || normalizedPath;
  const isExtensionOnly =
    lastSegment.startsWith(".") && lastSegment.indexOf(".", 1) === -1;
  const dotIndex = lastSegment.lastIndexOf(".");
  const pathExt =
    dotIndex > 0 && dotIndex < lastSegment.length - 1
      ? lastSegment.slice(dotIndex + 1)
      : "";
  const ext =
    pathExt || (isExtensionOnly ? lastSegment.slice(1) : aliases[raw] || raw);

  if (
    [
      "js",
      "ts",
      "jsx",
      "tsx",
      "java",
      "c",
      "cpp",
      "h",
      "hpp",
      "cs",
      "go",
      "swift",
      "kt",
      "kts",
      "rs",
      "scala",
      "dart",
      "groovy",
      "v",
      "hx",
      "d",
      "mm",
      "sv",
      "zig",
    ].includes(ext)
  )
    return "c-family";
  if (ext === "php") return "php";
  if (
    [
      "r",
      "rb",
      "sh",
      "bash",
      "zsh",
      "yaml",
      "yml",
      "toml",
      "ini",
      "cfg",
      "pl",
      "pm",
      "ex",
      "exs",
      "cr",
      "tcl",
      "cmake",
      "gd",
    ].includes(ext)
  )
    return "hash-line";
  if (["py", "pyi"].includes(ext)) return "python";
  if (ext === "jl") return "julia";
  if (ext === "r") return "r";
  if (["ps1", "psm1", "psd1"].includes(ext)) return "powershell";
  if (ext === "coffee") return "coffeescript";
  if (ext === "nim") return "nim";
  if (ext === "lua") return "lua";
  if (["hs", "lhs"].includes(ext)) return "haskell";
  if (["ada", "adb", "ads", "vhd", "vhdl"].includes(ext)) return "double-dash";
  if (ext === "sql") return "sql";
  if (["f", "f90", "f95", "f03", "f08", "for"].includes(ext)) return "fortran";
  if (["m", "matlab", "octave"].includes(ext)) return "matlab";
  if (["pas", "pp", "dpr", "lpr"].includes(ext)) return "pascal";
  if (["ml", "mli"].includes(ext)) return "ocaml";
  if (["fs", "fsi", "fsx"].includes(ext)) return "fsharp";
  if (
    ["lisp", "lsp", "cl", "scm", "ss", "clj", "cljs", "cljc", "rkt"].includes(
      ext,
    )
  )
    return "lisp";
  if (["erl", "hrl", "tex", "sty", "cls"].includes(ext)) return "percent-line";
  if (ext === "pro") return "prolog";
  if (["asm", "s", "nasm"].includes(ext)) return "semicolon-line";
  if (ext === "css") return "css";
  if (["scss", "sass", "less"].includes(ext)) return "scss";
  if (["html", "htm", "xml", "svg"].includes(ext)) return "html";

  return "plain";
}

function stripCommentsWithRules(sourceText, rules) {
  const source = String(sourceText || "").replace(/\r\n/g, "\n");
  if (!source) return "";

  const lineTokens = Array.isArray(rules.lineTokens) ? rules.lineTokens : [];
  const blockTokens = Array.isArray(rules.blockTokens) ? rules.blockTokens : [];
  const stringQuotes = Array.isArray(rules.stringQuotes)
    ? rules.stringQuotes
    : ["'", '"', "`"];

  let index = 0;
  let inString = false;
  let stringQuote = "";
  let escaped = false;
  let inLineComment = null;
  let inBlockComment = null;
  let output = "";

  while (index < source.length) {
    const current = source[index];

    if (inLineComment) {
      if (current === "\n") {
        output += "\n";
        inLineComment = null;
      }
      index += 1;
      continue;
    }

    if (inBlockComment) {
      if (source.startsWith(inBlockComment.end, index)) {
        index += inBlockComment.end.length;
        inBlockComment = null;
      } else {
        index += 1;
      }
      continue;
    }

    if (inString) {
      output += current;
      if (escaped) {
        escaped = false;
      } else if (current === "\\") {
        escaped = true;
      } else if (current === stringQuote) {
        inString = false;
        stringQuote = "";
      }
      index += 1;
      continue;
    }

    const matchedBlockToken = blockTokens.find((token) =>
      source.startsWith(token.start, index),
    );
    if (matchedBlockToken) {
      inBlockComment = matchedBlockToken;
      index += matchedBlockToken.start.length;
      continue;
    }

    const quoteToken = stringQuotes.find((quote) =>
      source.startsWith(quote, index),
    );
    if (quoteToken) {
      inString = true;
      stringQuote = quoteToken;
      output += quoteToken;
      index += quoteToken.length;
      continue;
    }

    const matchedLineToken = lineTokens.find((token) =>
      source.startsWith(token, index),
    );
    if (matchedLineToken) {
      inLineComment = { token: matchedLineToken };
      index += matchedLineToken.length;
      continue;
    }

    output += current;
    index += 1;
  }

  return output
    .split("\n")
    .map((line) => line.replace(/[\t ]+$/g, ""))
    .join("\n");
}

function normalizeTypingContent(content) {
  const source = String(content || "").replace(/^\uFEFF/, "");
  const lines = source.split("\n");

  while (lines.length && !String(lines[0]).trim()) lines.shift();
  while (lines.length && !String(lines[lines.length - 1]).trim()) lines.pop();

  const result = [];
  let prevBlank = false;
  for (const line of lines) {
    const isBlank = !line.trim();
    if (isBlank && prevBlank) continue;
    result.push(line);
    prevBlank = isBlank;
  }

  return result.join("\n");
}

const COMMENT_RULES = {
  plain: { lineTokens: [], blockTokens: [], stringQuotes: [] },
  "c-family": {
    lineTokens: ["//"],
    blockTokens: [{ start: "/*", end: "*/" }],
    stringQuotes: ["'", '"', "`"],
  },
  php: {
    lineTokens: ["//", "#"],
    blockTokens: [{ start: "/*", end: "*/" }],
    stringQuotes: ["'", '"'],
  },
  python: {
    lineTokens: ["#"],
    blockTokens: [
      { start: '"""', end: '"""' },
      { start: "'''", end: "'''" },
    ],
    stringQuotes: ["'", '"'],
  },
  "hash-line": { lineTokens: ["#"], blockTokens: [], stringQuotes: ["'", '"'] },
  julia: {
    lineTokens: ["#"],
    blockTokens: [{ start: "#=", end: "=#" }],
    stringQuotes: ['"'],
  },
  r: {
    lineTokens: ["#"],
    blockTokens: [],
    stringQuotes: ["'", '"'],
  },
  powershell: {
    lineTokens: ["#"],
    blockTokens: [{ start: "<#", end: "#>" }],
    stringQuotes: ["'", '"'],
  },
  coffeescript: {
    lineTokens: ["#"],
    blockTokens: [{ start: "###", end: "###" }],
    stringQuotes: ["'", '"'],
  },
  nim: {
    lineTokens: ["#"],
    blockTokens: [{ start: "#[", end: "]#" }],
    stringQuotes: ['"'],
  },
  lua: {
    lineTokens: ["--"],
    blockTokens: [{ start: "--[[", end: "]]" }],
    stringQuotes: ["'", '"'],
  },
  haskell: {
    lineTokens: ["--"],
    blockTokens: [{ start: "{-", end: "-}" }],
    stringQuotes: ['"'],
  },
  "double-dash": {
    lineTokens: ["--"],
    blockTokens: [],
    stringQuotes: ["'", '"'],
  },
  sql: {
    lineTokens: ["--"],
    blockTokens: [{ start: "/*", end: "*/" }],
    stringQuotes: ["'"],
  },
  fortran: { lineTokens: ["!"], blockTokens: [], stringQuotes: ["'", '"'] },
  matlab: {
    lineTokens: ["%"],
    blockTokens: [{ start: "%{", end: "%}" }],
    stringQuotes: ['"'],
  },
  pascal: {
    lineTokens: ["//"],
    blockTokens: [
      { start: "{", end: "}" },
      { start: "(*", end: "*)" },
    ],
    stringQuotes: ["'"],
  },
  ocaml: {
    lineTokens: [],
    blockTokens: [{ start: "(*", end: "*)" }],
    stringQuotes: ['"'],
  },
  fsharp: {
    lineTokens: ["//"],
    blockTokens: [{ start: "(*", end: "*)" }],
    stringQuotes: ['"'],
  },
  lisp: {
    lineTokens: [";"],
    blockTokens: [{ start: "#|", end: "|#" }],
    stringQuotes: ['"'],
  },
  "percent-line": { lineTokens: ["%"], blockTokens: [], stringQuotes: ['"'] },
  prolog: {
    lineTokens: ["%"],
    blockTokens: [{ start: "/*", end: "*/" }],
    stringQuotes: ["'", '"'],
  },
  "semicolon-line": {
    lineTokens: [";"],
    blockTokens: [],
    stringQuotes: ["'", '"'],
  },
  css: {
    lineTokens: [],
    blockTokens: [{ start: "/*", end: "*/" }],
    stringQuotes: ["'", '"'],
  },
  scss: {
    lineTokens: ["//"],
    blockTokens: [{ start: "/*", end: "*/" }],
    stringQuotes: ["'", '"'],
  },
  html: {
    lineTokens: [],
    blockTokens: [{ start: "<!--", end: "-->" }],
    stringQuotes: ["'", '"'],
  },
};

/**
 * Strips comments and normalizes whitespace for typing/code exercises.
 *
 * @param {string} sourceText
 * @param {string} filenameOrLanguage
 * @returns {string}
 */
export function stripCommentsForTyping(sourceText, filenameOrLanguage) {
  const language = detectLanguage(filenameOrLanguage);
  if (language === "plain") {
    return normalizeTypingContent(
      String(sourceText || "").replace(/\r\n/g, "\n"),
    );
  }

  const rules = COMMENT_RULES[language] || COMMENT_RULES.plain;
  return normalizeTypingContent(stripCommentsWithRules(sourceText, rules));
}
