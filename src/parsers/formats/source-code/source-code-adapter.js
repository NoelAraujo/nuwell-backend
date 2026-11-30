import path from "node:path";

import { defineParserAdapter } from "../../parser-adapter.js";
import { escapeHtml } from "../shared/util.js";

const SUPPORTED_SOURCE_EXTENSIONS = new Set([
  "bib",
  "c",
  "cc",
  "cpp",
  "cxx",
  "go",
  "h",
  "hpp",
  "html",
  "htm",
  "java",
  "jl",
  "js",
  "json",
  "jsx",
  "org",
  "py",
  "r",
  "rb",
  "rs",
  "sh",
  "sql",
  "tex",
  "toml",
  "ts",
  "tsx",
  "txt",
  "xml",
  "yaml",
  "yml",
]);

function normalizeExtension(filename) {
  return String(path.extname(String(filename || "")) || "")
    .toLowerCase()
    .replace(/^[.]+/, "");
}

function toDisplayLanguage(file) {
  const extension = file.extension || normalizeExtension(file.originalName);
  const languageByExtension = {
    bib: "bibtex",
    c: "c",
    cc: "cpp",
    cpp: "cpp",
    cxx: "cpp",
    go: "go",
    h: "c",
    hpp: "cpp",
    htm: "html",
    html: "html",
    java: "java",
    jl: "julia",
    js: "javascript",
    json: "json",
    jsx: "jsx",
    org: "text",
    py: "python",
    r: "r",
    rb: "ruby",
    rs: "rust",
    sh: "bash",
    sql: "sql",
    tex: "latex",
    toml: "toml",
    ts: "typescript",
    tsx: "tsx",
    txt: "text",
    xml: "xml",
    yaml: "yaml",
    yml: "yaml",
  };

  return languageByExtension[extension] || extension || "text";
}

function toCodeSlideHtml(file, rawContent) {
  const escapedContent = escapeHtml(rawContent);
  const escapedFilename = escapeHtml(file.originalName);
  const language = escapeHtml(toDisplayLanguage(file));

  return [
    '<section class="source-code-slide">',
    `<h2>${escapedFilename}</h2>`,
    `<pre><code class="language-${language}">${escapedContent}</code></pre>`,
    "</section>",
  ].join("");
}

/**
 * Parser adapter that keeps plain-text source uploads visible in generated decks.
 * It emits one canonical code slide per file so unsupported code extensions do
 * not silently disappear from professor upload batches.
 */
export const sourceCodeAdapter = defineParserAdapter({
  parserType: "source-code",

  async probe({ file }) {
    if (String(file.mimeType || "").startsWith("text/")) {
      return true;
    }

    return SUPPORTED_SOURCE_EXTENSIONS.has(
      file.extension || normalizeExtension(file.originalName),
    );
  },

  async ingest({ buffer }) {
    return {
      rawContent: Buffer.from(buffer || Buffer.alloc(0))
        .toString("utf8")
        .replace(/\r\n/g, "\n")
        .replace(/^\uFEFF/, ""),
    };
  },

  async parse({ ingestion }) {
    return {
      rawContent: ingestion.rawContent,
    };
  },

  async normalize({ parsed, file }) {
    const rawContent = String(parsed.rawContent || "").trimEnd();

    return {
      title: file.originalName,
      slides: [
        {
          type: "code",
          title: file.originalName,
          content: toCodeSlideHtml(file, rawContent),
          isSubtopic: false,
          order: 0,
        },
      ],
    };
  },

  async collectAssets() {
    return [];
  },

  async emitDiagnostics({ parsed, file }) {
    if (String(parsed.rawContent || "").trim()) {
      return [];
    }

    // Empty source still becomes a slide to preserve upload ordering for deck builds.
    return [
      {
        severity: "warning",
        code: "W_EMPTY_SOURCE",
        message: `Source file ${file.originalName} is empty.`,
        fileId: file.fileId,
      },
    ];
  },
});
