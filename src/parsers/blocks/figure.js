import {
  parseFigureDefinition,
  parseFigureDirectiveOptions,
} from "../../utils/block-parsers.js";

/**
 * Directive trigger keyword for :::figure blocks.
 */
export const TRIGGER = "figure";

/**
 * Parses a :::figure directive into a structured V2 block payload.
 *
 * @param {string[]} lines
 * @param {number} startIndex
 * @returns {{ block: { type: 'figure', raw: string, id: string, alt: string | null, src: string | null, caption: string | null, source: string, sourceLabel: string }, nextIndex: number }}
 */
export function parseFigureBlock(lines, startIndex) {
  const startLine = String(lines[startIndex] || "");
  const directiveMatch = startLine.match(/^:::figure\s*(.*)$/i);
  const options = parseFigureDirectiveOptions(
    directiveMatch ? directiveMatch[1] : "",
  );
  const blockLines = [];
  let index = startIndex + 1;

  while (index < lines.length && !/^:::\s*$/.test(lines[index])) {
    blockLines.push(lines[index]);
    index += 1;
  }

  const raw = blockLines.join("\n").trim();
  const parsed = parseFigureDefinition(raw, options);

  return {
    block: {
      type: "figure",
      raw,
      id: parsed?.id || options.id || "",
      src: parsed?.src || null,
      alt: parsed?.alt || null,
      caption: parsed?.caption || null,
      source: parsed?.source || "",
      sourceLabel: parsed?.sourceLabel || "",
    },
    nextIndex: Math.min(index + 1, lines.length),
  };
}
