import { decodeHtmlEntities } from "./entities.js";

/**
 * Checks whether a text snippet contains LaTeX math commands or environments.
 *
 * @param {string} text Input text
 * @returns {boolean} True if text resembles mathematical content
 */
export function looksLikeMathContent(text) {
  const value = String(text || "").trim();
  if (!value) return false;

  return (
    /\\begin\{(equation\*?|align\*?|alignat\*?|flalign\*?|gather\*?|multline\*?|aligned\*?|alignedat\*?)\}/.test(
      value,
    ) ||
    /\\\([\s\S]*?\\\)/.test(value) ||
    /\\\[[\s\S]*?\\\]/.test(value) ||
    /\$\$[\s\S]*?\$\$/.test(value) ||
    /^\\[a-zA-Z]+/.test(value)
  );
}

export const LANG_TO_EXT = {
  python: "py",
  javascript: "js",
  typescript: "ts",
  java: "java",
  cpp: "cpp",
  c: "c",
  csharp: "cs",
  go: "go",
  rust: "rs",
  ruby: "rb",
  php: "php",
  swift: "swift",
  kotlin: "kt",
  scala: "scala",
  lua: "lua",
  r: "r",
  julia: "jl",
  bash: "sh",
  powershell: "ps1",
  sql: "sql",
  html: "html",
  css: "css",
  json: "json",
  xml: "xml",
};

/**
 * Returns a file extension corresponding to a programming language name.
 *
 * @param {string} language Language identifier
 * @returns {string} File extension (default: 'txt')
 */
export function extensionFromLanguage(language) {
  const key = String(language || "")
    .toLowerCase()
    .trim();
  return LANG_TO_EXT[key] || "txt";
}

/**
 * Extract all <pre><code class="language-XXX"> blocks from section HTML.
 * Returns { htmlWithoutCodeBlocks, codeBlocks: [{ language, extension, code }] }
 *
 * @param {string} html Input HTML
 * @returns {{ htmlWithoutCodeBlocks: string, codeBlocks: Array<{ language: string, extension: string, code: string }> }}
 */
export function extractCodeBlocksFromHtml(html) {
  const source = String(html || "");
  const codeBlocks = [];
  const preCodeRegex =
    /<pre\b[^>]*>\s*<code\b([^>]*)>([\s\S]*?)<\/code>\s*<\/pre>/gi;

  const htmlWithoutCodeBlocks = source.replace(
    preCodeRegex,
    (_, attrs, code) => {
      const langMatch = String(attrs || "").match(
        /\bclass=["'][^"']*\blanguage-(\w+)/i,
      );
      const language = langMatch ? langMatch[1].toLowerCase() : "";
      const plain = decodeHtmlEntities(
        String(code || "").replace(/<[^>]+>/g, ""),
      ).trim();
      if (!plain) return "";

      const isMathLanguage = /^(latex|tex|math|katex)$/i.test(language);
      if (isMathLanguage || (!language && looksLikeMathContent(plain))) {
        return `\n\n${plain}\n\n`;
      }

      codeBlocks.push({
        language,
        extension: extensionFromLanguage(language),
        code: plain,
      });
      return ""; // remove from HTML
    },
  );

  return { htmlWithoutCodeBlocks, codeBlocks };
}

/**
 * Converts <pre><code class="language-XXX"> into Markdown fenced code blocks (```lang).
 *
 * @param {string} html Input HTML
 * @returns {string} Converted HTML
 */
export function convertPreCodeToFencedBlock(html) {
  return String(html || "").replace(
    /<pre\b[^>]*>\s*<code\b[^>]*class=["'][^"']*\blanguage-(\w+)[^"']*["'][^>]*>([\s\S]*?)<\/code>\s*<\/pre>/gi,
    (_, lang, code) => {
      const plain = decodeHtmlEntities(
        String(code || "").replace(/<[^>]+>/g, ""),
      ).trim();
      if (!plain) return "";
      return `\n\n\`\`\`${lang}\n${plain}\n\`\`\`\n\n`;
    },
  );
}
