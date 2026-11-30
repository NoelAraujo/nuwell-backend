import { cleanupBeamerText } from "./text-cleanup.js";
import {
  normalizeLanguage,
  extensionFromLanguage,
} from "../shared/language-map.js";

// Local alias — keeps existing call-sites and module.exports unchanged
const normalizeCodeLanguage = normalizeLanguage;

function detectLanguageFromCodeText(codeText) {
  const code = String(codeText || "");
  const trimmed = code.trim();
  if (!trimmed) return "";

  if (/^\s*def\s+\w+\s*\(|\bimport\s+\w+|\bprint\(/m.test(code))
    return "python";
  if (/\bfunction\s+\w+\s*\(|\bconst\s+\w+\s*=|=>/m.test(code))
    return "javascript";
  if (/\binterface\s+\w+|:\s*(string|number|boolean)\b/m.test(code))
    return "typescript";
  if (/\bpublic\s+class\s+\w+|System\.out\.print/m.test(code)) return "java";
  if (/^\s*#include\s*<|std::|cout\s*<</m.test(code)) return "cpp";
  if (/\bfn\s+\w+\s*\(|\blet\s+mut\s+/m.test(code)) return "rust";
  if (/^\s*SELECT\s+|\bFROM\b|\bWHERE\b/im.test(code)) return "sql";

  return "";
}

function getDefaultLstLanguage(sourceTex) {
  const source = String(sourceTex || "");
  const lstSetMatch = source.match(/\\lstset\s*\{([\s\S]*?)\}/);
  if (!lstSetMatch) return "";

  const languageMatch = lstSetMatch[1].match(
    /(?:^|,)\s*language\s*=\s*([A-Za-z0-9+#._-]+)/i,
  );
  return normalizeCodeLanguage(languageMatch ? languageMatch[1] : "");
}

function parseLstListingBlocks(frameBody, defaultLanguage = "") {
  const text = String(frameBody || "");
  const blocks = [];
  const listingRegex =
    /\\begin\{lstlisting\}(?:\[([^\]]*)\])?([\s\S]*?)\\end\{lstlisting\}/g;
  let match;

  while ((match = listingRegex.exec(text)) !== null) {
    const optionText = String(match[1] || "");
    const code = String(match[2] || "").replace(/^\n+|\n+$/g, "");

    const languageMatch = optionText.match(
      /(?:^|,)\s*language\s*=\s*([A-Za-z0-9+#._-]+)/i,
    );
    const captionMatch = optionText.match(
      /(?:^|,)\s*caption\s*=\s*\{([^}]*)\}/i,
    );

    const explicitLanguage = normalizeCodeLanguage(
      languageMatch ? languageMatch[1] : "",
    );
    const language =
      explicitLanguage ||
      normalizeCodeLanguage(defaultLanguage) ||
      detectLanguageFromCodeText(code) ||
      "text";

    blocks.push({
      code,
      language,
      caption: cleanupBeamerText(captionMatch ? captionMatch[1] : ""),
    });
  }

  return blocks;
}

function sanitizeFileBasename(name) {
  return (
    String(name || "slide")
      .replace(/\.tex$/i, "")
      .replace(/[^a-zA-Z0-9._-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "slide"
  );
}

export {
  normalizeCodeLanguage,
  extensionFromLanguage,
  detectLanguageFromCodeText,
  getDefaultLstLanguage,
  parseLstListingBlocks,
  sanitizeFileBasename,
};
