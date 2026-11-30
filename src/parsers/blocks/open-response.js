import { OPEN_RESPONSE_DEFAULT_MAX_LENGTH } from "../../utils/live-activity-defaults.js";

/**
 * Canonical directive trigger keyword for V2 open-response blocks.
 */
export const TRIGGER = "open-response";

/**
 * Parses an open-response directive into a structured V2 block payload.
 *
 * @param {string[]} lines
 * @param {number} startIndex
 * @returns {{ block: { type: 'open-response', raw: string, prompt: string, inputType: 'text', maxLength: number }, nextIndex: number }}
 */
export function parseOpenResponseBlock(lines, startIndex) {
  const blockLines = [];
  let index = startIndex + 1;

  while (index < lines.length && !/^:::\s*$/.test(lines[index])) {
    blockLines.push(lines[index]);
    index += 1;
  }

  const raw = blockLines.join("\n").trim();

  return {
    block: {
      type: "open-response",
      raw,
      prompt: raw,
      inputType: "text",
      maxLength: OPEN_RESPONSE_DEFAULT_MAX_LENGTH,
    },
    nextIndex: Math.min(index + 1, lines.length),
  };
}
