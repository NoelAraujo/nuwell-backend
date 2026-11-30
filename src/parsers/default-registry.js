import { ParserAdapterRegistry } from "./format-registry.js";
import { beamerAdapter } from "./formats/beamer/beamer-adapter.js";
import { pptxAdapter } from "./formats/pptx/pptx-adapter.js";
import { odpAdapter } from "./formats/odp/odp-adapter.js";
import { orgAdapter } from "./formats/org/org-adapter.js";
import { revealHtmlAdapter } from "./formats/reveal-html/reveal-html-adapter.js";
import { markdownAdapter } from "./formats/markdown/markdown-adapter.js";
import { csvAdapter } from "./formats/csv/csv-adapter.js";
import { imageAdapter } from "./formats/image/image-adapter.js";
import { jupyterAdapter } from "./formats/jupyter/jupyter-adapter.js";
import { sourceCodeAdapter } from "./formats/source-code/source-code-adapter.js";
import { videoAdapter } from "./formats/video/video-adapter.js";

/**
 * Descritores canônicos dos 11 adaptadores oficiais de formato de apresentação.
 */
export const DEFAULT_FORMAT_DESCRIPTORS = [
  {
    parserType: "markdown",
    adapter: markdownAdapter,
    mimeTypes: ["text/markdown"],
    extensions: ["md", "markdown"],
  },
  {
    parserType: "csv",
    adapter: csvAdapter,
    priority: 20,
    mimeTypes: ["text/csv", "text/tab-separated-values", "application/csv"],
    extensions: ["csv", "tsv"],
  },
  {
    parserType: "jupyter",
    adapter: jupyterAdapter,
    priority: 30,
    mimeTypes: ["application/x-ipynb+json", "application/vnd.jupyter"],
    extensions: ["ipynb"],
  },
  {
    parserType: "source-code",
    adapter: sourceCodeAdapter,
    priority: -50,
    mimeTypes: ["text/plain", "application/json"],
    extensions: [
      "bib",
      "c",
      "cc",
      "cpp",
      "cxx",
      "go",
      "h",
      "hpp",
      "htm",
      "html",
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
    ],
  },
  {
    parserType: "image",
    adapter: imageAdapter,
    priority: 50,
    extensions: ["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "avif"],
    detector: ({ mimeType }) => String(mimeType || "").startsWith("image/"),
  },
  {
    parserType: "video",
    adapter: videoAdapter,
    priority: 40,
    extensions: ["mp4", "webm", "mov", "m4v", "ogg", "ogv", "avi", "mkv"],
    detector: ({ mimeType }) => String(mimeType || "").startsWith("video/"),
  },
  {
    parserType: "beamer",
    adapter: beamerAdapter,
    priority: 10,
    extensions: ["tex"],
  },
  {
    parserType: "pptx",
    adapter: pptxAdapter,
    priority: 10,
    extensions: ["pptx"],
  },
  {
    parserType: "odp",
    adapter: odpAdapter,
    priority: 10,
    mimeTypes: [
      "application/vnd.oasis.opendocument.presentation",
      "application/x-vnd.oasis.opendocument.presentation",
    ],
    extensions: ["odp"],
  },
  {
    parserType: "org",
    adapter: orgAdapter,
    priority: 6,
    extensions: ["org"],
  },
  {
    parserType: "reveal-html",
    adapter: revealHtmlAdapter,
    priority: 9,
    extensions: ["html"],
    detector: ({ extension, input }) => {
      if (extension !== "html") return false;
      const contents = input?.buffer
        ? Buffer.from(input.buffer).toString("utf8")
        : "";
      return /<section/i.test(contents) || /reveal/i.test(contents);
    },
  },
];

/**
 * Instancia e retorna um ParserAdapterRegistry populado com os adaptadores
 * padrão.
 * @returns {ParserAdapterRegistry}
 */
export function createDefaultParserAdapterRegistry() {
  const registry = new ParserAdapterRegistry();
  for (const descriptor of DEFAULT_FORMAT_DESCRIPTORS) {
    registry.register(descriptor);
  }
  return registry;
}
