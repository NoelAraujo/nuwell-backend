// Seções, subseções e sumário (TOC) do Beamer: extração do outline e
// geração dos links markdown. Código movido verbatim de beamer-server-parser.js.

import { cleanupBeamerText } from "./text-cleanup.js";

/**
 * Extracts the logical Beamer outline as section/subsection groups.
 *
 * Input: full Beamer source that may contain `\section{...}` and `\subsection{...}`
 * commands in any order.
 * Output: ordered section groups, creating a synthetic `Tópicos` section when
 * subsections appear before the first explicit section.
 *
 * @param {string} sourceTex
 * @param {object} [options]
 * @returns {Array<{ title: string, subsections: string[] }>}
 */
function extractBeamerOutline(sourceTex, options = {}) {
  const source = String(sourceTex || "");
  const commandRegex =
    /\\(section|subsection)(?:\*)?(?:\[[^\]]*\])?\{([\s\S]*?)\}/g;
  const sections = [];
  let currentSection = null;
  let match;

  while ((match = commandRegex.exec(source)) !== null) {
    const commandType = String(match[1] || "").trim();
    const rawTitle = String(match[2] || "");
    const title = cleanupBeamerText(rawTitle, options)
      .replace(/\n+/g, " ")
      .trim();

    if (!title) continue;

    if (commandType === "section") {
      currentSection = { title, subsections: [] };
      sections.push(currentSection);
      continue;
    }

    if (!currentSection) {
      currentSection = { title: "Tópicos", subsections: [] };
      sections.push(currentSection);
    }

    currentSection.subsections.push(title);
  }

  return sections;
}

/**
 * Builds a stable slug for generated Beamer TOC links.
 *
 * Input: one section or subsection title.
 * Output: an ASCII slug safe to embed in generated table-of-contents URLs.
 *
 * @param {string} text
 * @returns {string}
 */
function normalizeBeamerTocSlug(text) {
  return (
    String(text || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9\s-]/g, "")
      .replace(/\s+/g, "-")
      .replace(/-+/g, "-") || "secao"
  );
}

/**
 * Extracts a flat list of outline commands with source offsets.
 *
 * Input: full Beamer source.
 * Output: one entry per `section` or `subsection`, preserving source order and
 * recording the byte offset where each command starts.
 *
 * @param {string} sourceTex
 * @param {object} [options]
 * @returns {Array<{ type: string, title: string, index: number }>}
 */
function extractBeamerOutlineCommands(sourceTex, options = {}) {
  const source = String(sourceTex || "");
  const commandRegex =
    /\\(section|subsection)(?:\*)?(?:\[[^\]]*\])?\{([\s\S]*?)\}/g;
  const commands = [];
  let match;

  while ((match = commandRegex.exec(source)) !== null) {
    const commandType = String(match[1] || "").trim();
    const rawTitle = String(match[2] || "");
    const title = cleanupBeamerText(rawTitle, options)
      .replace(/\n+/g, " ")
      .trim();
    if (!title) continue;

    commands.push({
      type: commandType,
      title,
      index: match.index,
    });
  }

  return commands;
}

/**
 * Resolves the section/subsection context that applies at a given source offset.
 *
 * Input: the flat outline-command list and a source offset, typically the index
 * of the current frame.
 * Output: the nearest active section/subsection pair at that position. When a
 * subsection exists before any explicit section, the section falls back to `Tópicos`.
 *
 * @param {Array<{ type: string, title: string, index: number }>} sourceCommands
 * @param {number} offset
 * @returns {{ section: string, subsection: string }}
 */
function getBeamerOutlineContextAt(sourceCommands, offset) {
  const commands = Array.isArray(sourceCommands) ? sourceCommands : [];
  const targetOffset = Number(offset) || 0;
  let section = "";
  let subsection = "";

  for (let i = 0; i < commands.length; i += 1) {
    const command = commands[i];
    if (!command || command.index > targetOffset) break;

    if (command.type === "section") {
      section = command.title;
      subsection = "";
      continue;
    }

    if (!section) section = "Tópicos";
    subsection = command.title;
  }

  return { section, subsection };
}

/**
 * Builds markdown for the generated Beamer table of contents.
 *
 * Input: full Beamer source.
 * Output: markdown bullet links pointing to canonical Beamer TOC routes, or an
 * empty string when no sections/subsections exist.
 *
 * @param {string} sourceTex
 * @param {object} [options]
 * @returns {string}
 */
function buildBeamerTocMarkdown(sourceTex, options = {}) {
  const sections = extractBeamerOutline(sourceTex, options);
  if (!sections.length) return "";

  const lines = [];
  sections.forEach((section) => {
    const sectionSlug = normalizeBeamerTocSlug(section.title);
    lines.push(`- [${section.title}](/beamer-toc/section/${sectionSlug})`);
    section.subsections.forEach((subsection) => {
      const subsectionSlug = normalizeBeamerTocSlug(subsection);
      lines.push(
        `  - [${subsection}](/beamer-toc/subsection/${sectionSlug}/${subsectionSlug})`,
      );
    });
  });

  return lines.join("\n");
}

export {
  extractBeamerOutline,
  normalizeBeamerTocSlug,
  extractBeamerOutlineCommands,
  getBeamerOutlineContextAt,
  buildBeamerTocMarkdown,
};
