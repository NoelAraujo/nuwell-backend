function normalizeLineEndings(text) {
  return String(text || "").replace(/\r\n/g, "\n");
}

/**
 * Parses quiz directive content into a typed question/options payload.
 * Returns null when the block does not meet the minimum contract.
 *
 * @param {string} quizText
 * @returns {{ question: string, options: Array<{ text: string, isCorrect: boolean }> } | null}
 */
export function parseQuizDefinition(quizText) {
  const lines = normalizeLineEndings(quizText).split("\n");
  const questionLines = [];
  const options = [];
  let sawQuestionContent = false;

  for (const line of lines) {
    const trimmed = line.trim();
    const optionMatch = trimmed.match(/^-\s*\[([ xX])\]\s+(.+)$/);

    if (optionMatch) {
      options.push({
        text: String(optionMatch[2] || "").trim(),
        isCorrect: String(optionMatch[1] || "").toLowerCase() === "x",
      });
      continue;
    }

    if (options.length === 0) {
      if (!sawQuestionContent && /^Q:\s*/i.test(trimmed)) {
        return null;
      }

      if (trimmed) sawQuestionContent = true;
      questionLines.push(line);
    }
  }

  const question = questionLines.join("\n").trim();
  if (!question || options.length < 2) return null;

  return { question, options };
}

/**
 * Parses pool/enquete directive content into a typed question/options payload.
 * Pool is identical to quiz but without correct-answer tracking.
 *
 * @param {string} poolText
 * @returns {{ question: string, options: Array<{ text: string }> } | null}
 */
export function parsePoolDefinition(poolText) {
  const lines = normalizeLineEndings(poolText).split("\n");
  const questionLines = [];
  const options = [];
  let sawQuestionContent = false;

  for (const line of lines) {
    const trimmed = line.trim();
    const optionMatch = trimmed.match(/^-\s*\[([ xX]?)\]\s+(.+)$/);

    if (optionMatch) {
      options.push({
        text: String(optionMatch[2] || "").trim(),
      });
      continue;
    }

    if (options.length === 0) {
      if (!sawQuestionContent && /^Q:\s*/i.test(trimmed)) {
        return null;
      }

      if (trimmed) sawQuestionContent = true;
      questionLines.push(line);
    }
  }

  const question = questionLines.join("\n").trim();
  if (!question || options.length < 2) return null;

  return { question, options };
}

/**
 * Extracts directive metadata from the opening :::figure line.
 *
 * @param {string} rawOptions
 * @returns {{ id: string }}
 */
export function parseFigureDirectiveOptions(rawOptions) {
  const source = String(rawOptions || "").trim();
  if (!source) return { id: "" };

  const braceMatch = source.match(/^\{([\s\S]*)\}$/);
  const body = braceMatch ? String(braceMatch[1] || "").trim() : source;
  const idMatch = body.match(/#([a-zA-Z0-9:_-]+)/);

  return {
    id: idMatch ? String(idMatch[1] || "").trim() : "",
  };
}

/**
 * Parses figure directive body into typed image/caption metadata.
 * Returns null when the required image or caption is missing.
 *
 * @param {string} figureText
 * @param {{ id?: string }} [options]
 * @returns {{ id: string, alt: string, src: string, caption: string, source: string, sourceLabel: string } | null}
 */
export function parseFigureDefinition(figureText, options = {}) {
  const lines = normalizeLineEndings(figureText).split("\n");
  let image = null;
  let sourceText = "";
  let sourceLabel = "";
  const captionLines = [];

  for (const line of lines) {
    const trimmed = String(line || "").trim();
    if (!trimmed) continue;

    if (!image) {
      const imageMatch = trimmed.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
      if (imageMatch) {
        image = {
          alt: String(imageMatch[1] || "").trim(),
          src: String(imageMatch[2] || "").trim(),
        };
        continue;
      }
    }

    const sourceMatch = trimmed.match(/^(Fonte|Source)\s*:\s*([\s\S]+)$/i);
    if (sourceMatch) {
      sourceLabel = String(sourceMatch[1] || "")
        .toLowerCase()
        .trim();
      sourceText = String(sourceMatch[2] || "").trim();
      continue;
    }

    captionLines.push(line);
  }

  const caption = captionLines.join("\n").trim();
  if (!image || !image.src || !caption) return null;

  return {
    id: String(options.id || "").trim(),
    alt: image.alt || "imagem",
    src: image.src,
    caption,
    source: sourceText,
    sourceLabel:
      sourceLabel === "source"
        ? "source"
        : sourceLabel === "fonte"
          ? "fonte"
          : "",
  };
}

/**
 * Parses clock directive body and header mode into typed slide metadata.
 * Returns null when duration is invalid.
 *
 * @param {string} clockText
 * @param {string} clockMode
 * @returns {{ type: 'clock', mode: 'timer' | 'activity' | 'break', duration: number, title?: string, note?: string, kicker?: string, bullets?: string[] } | null}
 */
export function parseClockDefinition(clockText, clockMode) {
  const lines = normalizeLineEndings(clockText).split("\n");
  let duration = null;
  let title = "";
  let note = "";
  let kicker = "";
  const bullets = [];
  let inBullets = false;

  for (const line of lines) {
    const trimmed = String(line || "").trim();
    if (!trimmed) continue;

    if (inBullets) {
      const bulletMatch = trimmed.match(/^-\s+(.+)$/);
      if (bulletMatch) {
        if (bullets.length < 4) bullets.push(String(bulletMatch[1]).trim());
        continue;
      }
      inBullets = false;
    }

    const kvMatch = trimmed.match(/^([a-zA-Z]+)\s*:\s*(.*)$/);
    if (kvMatch) {
      const key = String(kvMatch[1]).toLowerCase();
      const value = String(kvMatch[2] || "").trim();

      if (key === "duration") {
        const nextDuration = Number(value);
        if (
          Number.isFinite(nextDuration) &&
          nextDuration >= 1 &&
          nextDuration <= 180
        ) {
          duration = nextDuration;
        }
      } else if (key === "title") {
        title = value.slice(0, 160);
      } else if (key === "note") {
        note = value.slice(0, 320);
      } else if (key === "kicker") {
        kicker = value.slice(0, 80);
      } else if (key === "bullets") {
        inBullets = true;
      }
      continue;
    }

    const bulletMatch = trimmed.match(/^-\s+(.+)$/);
    if (bulletMatch) {
      if (bullets.length < 4) bullets.push(String(bulletMatch[1]).trim());
    }
  }

  if (duration === null) return null;

  const validModes = ["timer", "activity", "break"];
  const mode = validModes.includes(clockMode) ? clockMode : "timer";
  const result = { type: "clock", mode, duration };

  if (title) result.title = title;
  if (note) result.note = note;
  if (kicker) result.kicker = kicker;
  if (bullets.length > 0 && mode === "activity") result.bullets = bullets;

  return result;
}
