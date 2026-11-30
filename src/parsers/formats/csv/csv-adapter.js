import path from "node:path";

import { defineParserAdapter } from "../../parser-adapter.js";
import { rowsToDelimitedText } from "../shared/util.js";

const SUPPORTED_CSV_EXTENSIONS = new Set(["csv", "tsv"]);

function normalizeText(buffer) {
  return Buffer.from(buffer || Buffer.alloc(0))
    .toString("utf8")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/^\uFEFF/, "");
}

function normalizeExtension(filename) {
  return String(path.extname(String(filename || "")) || "")
    .toLowerCase()
    .replace(/^[.]+/, "");
}

function parseDelimitedText(text, separator) {
  const rows = [];
  let currentRow = [];
  let currentCell = "";
  let insideQuotes = false;
  const source = String(text || "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (insideQuotes) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          currentCell += '"';
          index += 1;
        } else {
          insideQuotes = false;
        }
      } else {
        currentCell += char;
      }
      continue;
    }

    if (char === '"') {
      insideQuotes = true;
    } else if (char === separator) {
      currentRow.push(currentCell);
      currentCell = "";
    } else if (char === "\n") {
      currentRow.push(currentCell);
      currentCell = "";
      if (currentRow.some((cell) => String(cell || "").trim() !== "")) {
        rows.push(currentRow);
      }
      currentRow = [];
    } else {
      currentCell += char;
    }
  }

  currentRow.push(currentCell);
  if (currentRow.some((cell) => String(cell || "").trim() !== "")) {
    rows.push(currentRow);
  }

  return rows;
}

function deriveSeparator(file) {
  return String(
    file?.extension || normalizeExtension(file?.originalName),
  ).toLowerCase() === "tsv"
    ? "\t"
    : ",";
}

function deriveBaseTitle(file) {
  const originalName = String(file?.originalName || "dados");
  return originalName.replace(/\.(csv|tsv)$/i, "").trim() || originalName;
}

function buildTableDirectiveMarkdown(title, rawTableText) {
  const safeTitle = String(title || "")
    .replace(/\n+/g, " ")
    .trim();
  const bodyLines = [":::table"];
  if (safeTitle) bodyLines.push(`title: ${safeTitle}`);
  bodyLines.push(String(rawTableText || "").trim());
  bodyLines.push(":::");
  return bodyLines.join("\n");
}

function buildMarkdownSlides(rawContent, file) {
  const separator = deriveSeparator(file);
  const rows = parseDelimitedText(rawContent, separator);
  const baseTitle = deriveBaseTitle(file);

  if (rows.length === 0) {
    return [
      {
        type: "markdown",
        title: baseTitle,
        content: buildTableDirectiveMarkdown(baseTitle, ""),
        isSubtopic: false,
        order: 0,
      },
    ];
  }

  // Emit the whole CSV as a single interactive table. The frontend table widget
  // handles arbitrary row counts (scroll, filters, chart), so there is no need to
  // paginate the data across multiple slides.
  const rawTableText = rowsToDelimitedText(rows, separator);

  return [
    {
      type: "markdown",
      title: baseTitle,
      content: buildTableDirectiveMarkdown(baseTitle, rawTableText),
      isSubtopic: false,
      order: 0,
    },
  ];
}

export const csvAdapter = defineParserAdapter({
  parserType: "csv",

  async probe({ file }) {
    const extension = String(
      file?.extension || normalizeExtension(file?.originalName),
    ).toLowerCase();
    const mimeType = String(file?.mimeType || "")
      .split(";")[0]
      .trim()
      .toLowerCase();

    return (
      SUPPORTED_CSV_EXTENSIONS.has(extension) ||
      mimeType === "text/csv" ||
      mimeType === "text/tab-separated-values" ||
      mimeType === "application/csv"
    );
  },

  async ingest({ buffer }) {
    return {
      rawContent: normalizeText(buffer),
    };
  },

  async parse({ ingestion }) {
    return {
      rawContent: String(ingestion?.rawContent || ""),
    };
  },

  async normalize({ parsed, file }) {
    const rawContent = String(parsed?.rawContent || "").trimEnd();

    return {
      title: String(file?.originalName || "dados"),
      slides: buildMarkdownSlides(rawContent, file),
    };
  },

  async collectAssets() {
    return [];
  },

  async emitDiagnostics({ parsed, file }) {
    if (String(parsed?.rawContent || "").trim()) {
      return [];
    }

    return [
      {
        severity: "warning",
        code: "W_EMPTY_CSV",
        message: `CSV file ${file.originalName} is empty.`,
        fileId: file.fileId,
      },
    ];
  },
});
