import { parseClockDefinition } from "../../utils/block-parsers.js";

/**
 * Directive trigger keyword for :::clock blocks.
 */
export const TRIGGER = "clock";

/**
 * Parses a :::clock directive into a structured V2 block payload.
 *
 * @param {string[]} lines
 * @param {number} startIndex
 * @returns {{ block: { type: 'clock', raw: string, mode: 'timer' | 'activity' | 'break', duration: number | null, title?: string, note?: string, kicker?: string, bullets?: string[] }, nextIndex: number }}
 */
export function parseClockBlock(lines, startIndex) {
  const startLine = String(lines[startIndex] || "");
  const modeMatch = startLine.match(/\bmode\s*=\s*([a-z-]+)/i);
  const blockLines = [];
  let index = startIndex + 1;

  while (index < lines.length && !/^:::\s*$/.test(lines[index])) {
    blockLines.push(lines[index]);
    index += 1;
  }

  const raw = blockLines.join("\n").trim();
  const parsed = parseClockDefinition(
    raw,
    modeMatch ? String(modeMatch[1]).toLowerCase() : "timer",
  );

  return {
    block: {
      type: "clock",
      raw,
      mode: parsed?.mode || "timer",
      duration: parsed?.duration ?? null,
      ...(parsed?.title ? { title: parsed.title } : {}),
      ...(parsed?.note ? { note: parsed.note } : {}),
      ...(parsed?.kicker ? { kicker: parsed.kicker } : {}),
      ...(parsed?.bullets?.length ? { bullets: parsed.bullets } : {}),
    },
    nextIndex: Math.min(index + 1, lines.length),
  };
}
