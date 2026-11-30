import { parseQuizDefinition } from "../../utils/block-parsers.js";

/**
 * Directive trigger keyword for :::quiz blocks.
 */
export const TRIGGER = "quiz";

/**
 * Parses a :::quiz directive into a structured V2 block payload.
 *
 * @param {string[]} lines
 * @param {number} startIndex
 * @returns {{ block: { type: 'quiz', raw: string, question: string | null, options: Array<{ id: string, text: string, correct: boolean }> }, nextIndex: number }}
 */
export function parseQuizBlock(lines, startIndex) {
  const blockLines = [];
  let index = startIndex + 1;

  while (index < lines.length && !/^:::\s*$/.test(lines[index])) {
    blockLines.push(lines[index]);
    index += 1;
  }

  const raw = blockLines.join("\n").trim();
  const parsed = parseQuizDefinition(raw);
  const options = (parsed?.options || []).map((option, optionIndex) => ({
    id: String.fromCharCode(97 + optionIndex),
    text: option.text,
    correct: option.isCorrect,
  }));

  return {
    block: {
      type: "quiz",
      raw,
      question: parsed?.question || null,
      options,
    },
    nextIndex: Math.min(index + 1, lines.length),
  };
}
