import { blockParserRegistry } from "./index.js";

function normalizeLineEndings(text) {
  return String(text || "").replace(/\r\n/g, "\n");
}

function buildDirectiveMarkdown(trigger, rawContent, rawHeader = "") {
  const header = String(rawHeader || "").trim();
  const suffix = header ? ` ${header}` : "";
  return `:::${trigger}${suffix}\n${String(rawContent || "").trim()}\n:::`;
}

function extractTikzCode(rawTikz) {
  const sourceCode = String(rawTikz || "").trim();
  const fencedMatch = sourceCode.match(/^```\s*tikz\s*\n([\s\S]*?)\n```\s*$/i);
  if (fencedMatch) return String(fencedMatch[1] || "").trim();
  return sourceCode;
}

function parseHeaderData(rawHeaderContent) {
  const data = {
    title: "",
    name: "",
    institution: "",
    email: "",
  };

  for (const line of normalizeLineEndings(rawHeaderContent).split("\n")) {
    const match = line.match(/^([^:]+):\s*(.+)$/);
    if (!match) continue;

    const key = String(match[1]).trim().toLowerCase();
    const value = String(match[2]).trim();

    if (/^t[ií]tulo$|^title$/i.test(key)) data.title = value;
    else if (/^nome$|^name$/i.test(key)) data.name = value;
    else if (/^institui[cç][aã]o$|^institution$|^instituicao$/i.test(key))
      data.institution = value;
    else if (/^email$/i.test(key)) data.email = value;
  }

  return data;
}

function pushMarkdown(blocks, markdownBuffer) {
  const content = markdownBuffer.join("\n").trim();
  markdownBuffer.length = 0;
  if (content) blocks.push({ type: "markdown", content });
}

function parseDirectiveBlock(trigger, bodyLines, openingLine) {
  const parser = blockParserRegistry.get(trigger);
  if (!parser) return null;
  const result = parser([openingLine, ...bodyLines, ":::"], 0);
  return result?.block || null;
}

/**
 * Parses supported markdown directives into structured V2 block payloads.
 * Output is canonicalized: response activities are always type/opening `open-response`.
 *
 * @param {string} markdown
 * @returns {Array<object>}
 */
export function parseStructuredBlocks(markdown) {
  const source = normalizeLineEndings(markdown);
  const lines = source.split("\n");
  const blocks = [];
  const markdownBuffer = [];

  let active = null;
  let directiveBuffer = [];
  let directiveHeader = "";
  let tikzMode = "render";
  let clockMode = "timer";

  function flushQuiz() {
    const raw = directiveBuffer.join("\n").trim();
    const block = parseDirectiveBlock("quiz", directiveBuffer, ":::quiz");
    if (
      block?.type === "quiz" &&
      block.question &&
      block.options?.length >= 2
    ) {
      blocks.push({
        ...block,
        rawContent: buildDirectiveMarkdown("quiz", raw),
      });
    } else if (raw) {
      blocks.push({
        type: "markdown",
        content: buildDirectiveMarkdown("quiz", raw),
      });
    }
  }

  function flushPool() {
    const raw = directiveBuffer.join("\n").trim();
    const block = parseDirectiveBlock("pool", directiveBuffer, ":::pool");
    if (
      block?.type === "pool" &&
      block.question &&
      block.options?.length >= 2
    ) {
      blocks.push({
        ...block,
        rawContent: buildDirectiveMarkdown("pool", raw),
      });
    } else if (raw) {
      blocks.push({
        type: "markdown",
        content: buildDirectiveMarkdown("pool", raw),
      });
    }
  }

  function flushOpenResponse() {
    const raw = directiveBuffer.join("\n").trim();
    if (!raw) return;

    const block = parseDirectiveBlock(
      "open-response",
      directiveBuffer,
      ":::open-response",
    );
    if (block?.type === "open-response" && block.prompt) {
      blocks.push({
        ...block,
        rawContent: buildDirectiveMarkdown("open-response", raw),
      });
    } else {
      blocks.push({
        type: "markdown",
        content: buildDirectiveMarkdown("open-response", raw),
      });
    }
  }

  function flushFigure() {
    const raw = directiveBuffer.join("\n").trim();
    if (!raw) return;

    const openingLine = `:::figure${directiveHeader ? ` ${directiveHeader}` : ""}`;
    const block = parseDirectiveBlock("figure", directiveBuffer, openingLine);
    if (block?.type === "figure" && block.src && block.caption) {
      blocks.push({
        ...block,
        rawContent: buildDirectiveMarkdown("figure", raw, directiveHeader),
      });
    } else {
      blocks.push({
        type: "markdown",
        content: buildDirectiveMarkdown("figure", raw, directiveHeader),
      });
    }
  }

  function flushTikz() {
    const raw = directiveBuffer.join("\n").trim();
    if (!raw) return;

    if (tikzMode === "typing") {
      blocks.push({
        type: "tikz-typing",
        tikzCode: extractTikzCode(raw),
        rawContent: buildDirectiveMarkdown("tikz", raw, "mode=typing"),
      });
      return;
    }

    const hasTikzFence = /^```\s*(?:tikz|pgfplots)\s*\n[\s\S]*\n```\s*$/i.test(
      raw,
    );
    blocks.push({
      type: "markdown",
      content: hasTikzFence ? raw : `\`\`\`tikz\n${raw}\n\`\`\``,
    });
  }

  function flushHeader() {
    const raw = directiveBuffer.join("\n").trim();
    if (!raw) return;

    const data = parseHeaderData(raw);
    const hasAnyField = Object.values(data).some((value) =>
      String(value || "").trim(),
    );
    if (hasAnyField) {
      blocks.push({
        type: "header",
        data,
        rawContent: buildDirectiveMarkdown("header", raw),
      });
    } else {
      blocks.push({
        type: "markdown",
        content: buildDirectiveMarkdown("header", raw),
      });
    }
  }

  function flushClock() {
    const raw = directiveBuffer.join("\n").trim();
    if (!raw) return;

    const header = clockMode !== "timer" ? `mode=${clockMode}` : "";
    const openingLine = `:::clock${header ? ` ${header}` : ""}`;
    const block = parseDirectiveBlock("clock", directiveBuffer, openingLine);
    if (block?.type === "clock" && Number.isFinite(Number(block.duration))) {
      blocks.push({
        ...block,
        rawContent: buildDirectiveMarkdown("clock", raw, header),
      });
    } else {
      blocks.push({
        type: "markdown",
        content: buildDirectiveMarkdown("clock", raw, header),
      });
    }
  }

  function flushActiveDirective() {
    if (active === "quiz") flushQuiz();
    else if (active === "pool") flushPool();
    else if (active === "open-response") flushOpenResponse();
    else if (active === "figure") flushFigure();
    else if (active === "tikz") flushTikz();
    else if (active === "header") flushHeader();
    else if (active === "clock") flushClock();

    active = null;
    directiveBuffer = [];
    directiveHeader = "";
    tikzMode = "render";
    clockMode = "timer";
  }

  function restoreUnclosedDirective() {
    if (!active) return;

    const trigger =
      active === "open-response"
        ? "open-response"
        : active === "pool"
          ? "pool"
          : active;
    const header =
      active === "tikz" && tikzMode === "typing"
        ? "mode=typing"
        : active === "clock" && clockMode !== "timer"
          ? `mode=${clockMode}`
          : directiveHeader;

    markdownBuffer.push(`:::${trigger}${header ? ` ${header}` : ""}`);
    markdownBuffer.push(...directiveBuffer);
  }

  for (const line of lines) {
    const trimmed = line.trim();

    if (!active) {
      if (/^:::quiz\s*$/i.test(trimmed)) {
        pushMarkdown(blocks, markdownBuffer);
        active = "quiz";
        directiveBuffer = [];
        continue;
      }

      // :::pool and :::enquete are equivalent — both map to pool type
      if (/^:::(?:pool|enquete)\s*$/i.test(trimmed)) {
        pushMarkdown(blocks, markdownBuffer);
        active = "pool";
        directiveBuffer = [];
        continue;
      }

      if (/^:::open-response\s*$/i.test(trimmed)) {
        pushMarkdown(blocks, markdownBuffer);
        active = "open-response";
        directiveBuffer = [];
        continue;
      }

      const figureMatch = trimmed.match(/^:::figure(?:\s+([\s\S]+))?\s*$/i);
      if (figureMatch) {
        pushMarkdown(blocks, markdownBuffer);
        active = "figure";
        directiveHeader = String(figureMatch[1] || "").trim();
        directiveBuffer = [];
        continue;
      }

      const tikzMatch = trimmed.match(
        /^:::(?:tikz|pgfplots)(?:\s+mode=(render|typing))?\s*$/i,
      );
      if (tikzMatch) {
        pushMarkdown(blocks, markdownBuffer);
        active = "tikz";
        tikzMode =
          String(tikzMatch[1] || "render").toLowerCase() === "typing"
            ? "typing"
            : "render";
        directiveBuffer = [];
        continue;
      }

      if (/^:::(?:header|head)\s*$/i.test(trimmed)) {
        pushMarkdown(blocks, markdownBuffer);
        active = "header";
        directiveBuffer = [];
        continue;
      }

      const clockMatch = trimmed.match(
        /^:::clock(?:\s+mode=(timer|activity|break))?\s*$/i,
      );
      if (clockMatch) {
        pushMarkdown(blocks, markdownBuffer);
        active = "clock";
        clockMode = String(clockMatch[1] || "timer").toLowerCase();
        directiveBuffer = [];
        continue;
      }

      markdownBuffer.push(line);
      continue;
    }

    if (trimmed === ":::") {
      flushActiveDirective();
      continue;
    }

    directiveBuffer.push(line);
  }

  restoreUnclosedDirective();
  pushMarkdown(blocks, markdownBuffer);

  return blocks;
}
