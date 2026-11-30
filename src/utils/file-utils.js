import path from "node:path";
import crypto from "node:crypto";

/**
 * Sanitizes a user-facing base filename for generated slide artifacts.
 *
 * @param {string} name
 * @returns {string}
 */
export function sanitizeBaseFilename(name) {
  return (
    String(name || "arquivo")
      .replace(/\.[^.]+$/, "")
      .replace(/[^a-zA-Z0-9_-]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 60) || "arquivo"
  );
}

/**
 * Builds a short deterministic content hash for deduping generated artifacts.
 *
 * @param {string} content
 * @returns {string}
 */
export function buildContentHash(content) {
  return crypto
    .createHash("sha256")
    .update(String(content || ""), "utf8")
    .digest("hex")
    .slice(0, 20);
}

/**
 * Generates the internal storage filename preserving the original extension.
 *
 * @param {string} filename
 * @param {string} content
 * @returns {string}
 */
export function buildInternalStorageName(filename, content) {
  const ext =
    path.extname(String(filename || "")).replace(/[^a-zA-Z0-9.]/g, "") ||
    ".txt";
  return `${buildContentHash(content)}${ext}`;
}
