import { parsePoolDefinition } from "../../utils/block-parsers.js";

/**
 * Directive trigger keyword for :::pool blocks.
 */
export const TRIGGER = "pool";

/**
 * Parses a :::pool directive into a structured V2 block payload.
 * Pool is identical to quiz but without correct-answer tracking.
 *
 * @param {string[]} lines
 * @param {number} startIndex
 * @returns {{ block: { type: 'pool', raw: string, question: string | null, options: Array<{ id: string, text: string }> }, nextIndex: number }}
 */
export function parsePoolBlock(lines, startIndex) {
  const blockLines = [];
  let index = startIndex + 1;

  while (index < lines.length && !/^:::\s*$/.test(lines[index])) {
    blockLines.push(lines[index]);
    index += 1;
  }

  const raw = blockLines.join("\n").trim();
  const parsed = parsePoolDefinition(raw);
  const options = (parsed?.options || []).map((option, optionIndex) => ({
    id: String.fromCharCode(97 + optionIndex),
    text: option.text,
  }));

  return {
    block: {
      type: "pool",
      raw,
      question: parsed?.question || null,
      options,
    },
    nextIndex: Math.min(index + 1, lines.length),
  };
}
