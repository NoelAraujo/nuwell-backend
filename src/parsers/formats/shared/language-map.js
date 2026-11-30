// Canonical alias map: abbreviation/variant → canonical language id
export const languageMap = {
  js: "javascript",
  ts: "typescript",
  py: "python",
  rb: "ruby",
  sh: "bash",
  shell: "bash",
  zsh: "bash",
  "c++": "cpp",
  "c#": "csharp",
  cs: "csharp",
  kt: "kotlin",
  rs: "rust",
  go: "go",
  java: "java",
  scala: "scala",
  r: "r",
  matlab: "matlab",
  tex: "latex",
  latex: "latex",
  html: "html",
  css: "css",
  xml: "xml",
  json: "json",
  yaml: "yaml",
  yml: "yaml",
  sql: "sql",
  php: "php",
  swift: "swift",
  lua: "lua",
  perl: "perl",
};

// Extension map: canonical language id → file extension
const extensionMap = {
  javascript: "js",
  typescript: "ts",
  python: "py",
  ruby: "rb",
  bash: "sh",
  cpp: "cpp",
  c: "c",
  csharp: "cs",
  kotlin: "kt",
  rust: "rs",
  go: "go",
  java: "java",
  scala: "scala",
  r: "r",
  matlab: "m",
  latex: "tex",
  html: "html",
  css: "css",
  xml: "xml",
  json: "json",
  yaml: "yaml",
  sql: "sql",
  php: "php",
  swift: "swift",
  lua: "lua",
  perl: "pl",
};

/**
 * Normalize a language identifier to its canonical lowercase form.
 * Returns empty string for unrecognised or blank input.
 */
export function normalizeLanguage(lang) {
  const raw = String(lang || "")
    .trim()
    .toLowerCase();
  if (!raw) return "";
  return languageMap[raw] || raw;
}

/**
 * Return the canonical file extension for a language identifier.
 * Falls back to the normalised language string itself if unknown.
 */
export function extensionFromLanguage(lang) {
  const canonical = normalizeLanguage(lang);
  return extensionMap[canonical] || canonical;
}

export default languageMap;
