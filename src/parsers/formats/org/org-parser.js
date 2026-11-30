import { sanitizeInlineUrl, sanitizeInlineImageUrl } from "../shared/util.js";

function extractOrgDocumentTitle(content) {
  const match = String(content || "").match(/^#\+TITLE:\s*(.+)$/im);
  return match ? match[1].trim() : "";
}

function extractTrailingOrgTags(text) {
  const raw = String(text || "").trim();
  const tagMatch = raw.match(/\s+(:[^:\s]+(?::[^:\s]+)*:)\s*$/);
  if (!tagMatch) {
    return {
      title: raw,
      tags: [],
    };
  }

  return {
    title: raw.slice(0, raw.length - tagMatch[0].length).trim(),
    tags: tagMatch[1].split(":").filter(Boolean),
  };
}

function parseOrgHeading(line) {
  const match = String(line || "").match(/^(\*+)\s+(.*)$/);
  if (!match) return null;

  let rest = match[2];

  // Extract optional TODO keyword (any ALL-CAPS word before the title)
  let todoKeyword = null;
  const todoMatch = rest.match(/^([A-Z]{2,}(?:_[A-Z]+)?)\s+/);
  if (todoMatch) {
    todoKeyword = todoMatch[1];
    rest = rest.slice(todoMatch[0].length);
  }

  // Extract optional priority [#A]-[#Z]
  let priority = null;
  const priorityMatch = rest.match(/^\[#([A-Z])\]\s+/);
  if (priorityMatch) {
    priority = priorityMatch[1];
    rest = rest.slice(priorityMatch[0].length);
  }

  const { title, tags } = extractTrailingOrgTags(rest);
  return {
    level: match[1].length,
    title: title || "Slide",
    tags,
    todoKeyword,
    priority,
  };
}

function hasRenderableOrgContent(lines) {
  return (Array.isArray(lines) ? lines : []).some((line) => {
    const trimmedLine = String(line || "").trim();
    if (!trimmedLine) return false;
    if (
      trimmedLine.startsWith("#+") ||
      (trimmedLine.startsWith("# ") && !trimmedLine.match(/^#\+\w+/))
    ) {
      return false;
    }
    return true;
  });
}

function sanitizeOrgLinkUrl(url) {
  const safeHref = sanitizeInlineUrl(url);
  if (safeHref) return safeHref;

  const safeRelativeHref = sanitizeInlineImageUrl(url);
  return safeRelativeHref === "#" ? "" : safeRelativeHref;
}

function escapeMarkdownLinkLabel(text) {
  return String(text || "").replace(/[[\]\\]/g, "\\$&");
}

function parseInlineOrgToMarkdown(text) {
  const tokens = [];
  let raw = String(text || "");

  function pushToken(markdown) {
    const token = `@@ORGMARKDOWNTOKEN${tokens.length}@@`;
    tokens.push(markdown);
    return token;
  }

  // Links: [[url][label]] or [[url]]
  raw = raw.replace(/\[\[([^\]]+)\]\[([^\]]+)\]\]/g, (_, url, label) => {
    const safeHref = sanitizeOrgLinkUrl(url) || "#";
    const safeLabel = escapeMarkdownLinkLabel(label);
    return pushToken(`[${safeLabel}](${safeHref})`);
  });

  raw = raw.replace(/\[\[([^\]]+)\]\]/g, (_, url) => {
    const rawUrl = String(url || "").trim();
    const isImage = /\.(png|jpe?g|gif|webp|svg)$/i.test(rawUrl);
    if (isImage) {
      const safeSrc = sanitizeInlineImageUrl(rawUrl);
      return pushToken(`![imagem](${safeSrc})`);
    }
    const safeHref = sanitizeOrgLinkUrl(rawUrl) || "#";
    return pushToken(`[${escapeMarkdownLinkLabel(safeHref)}](${safeHref})`);
  });

  // Org-mode text styles: *bold*, /italic/, =code=, ~verbatim~, +strike+
  // We use word boundaries or spaces to avoid matching inside URLs
  raw = raw
    .replace(/(^|[\s(])\*([^*]+)\*(?=[.,;:!?\s)]|$)/g, "$1**$2**")
    .replace(/(^|[\s(])\/([^/]+)\/(?=[.,;:!?\s)]|$)/g, "$1*$2*")
    .replace(/(^|[\s(])=([^=]+)=(?=[.,;:!?\s)]|$)/g, "$1`$2`")
    .replace(/(^|[\s(])~([^~]+)~(?=[.,;:!?\s)]|$)/g, "$1`$2`")
    .replace(/(^|[\s(])\+([^+]+)\+(?=[.,;:!?\s)]|$)/g, "$1~~$2~~");

  raw = raw.replace(
    /@@ORGMARKDOWNTOKEN(\d+)@@/g,
    (_, index) => tokens[Number(index)] || "",
  );
  return raw;
}

/**
 * Split Org-mode file content into slides based on top-level headings (* Heading)
 */
function splitOrgSlides(content) {
  const source = content.replace(/\r\n/g, "\n");
  const lines = source.split("\n");
  const results = [];
  let currentTitle = "Slide";
  let currentLines = [];
  let currentLevel = 1;
  let currentTags = [];
  let currentTodoKeyword = null;
  let currentPriority = null;
  let sawTopLevelHeading = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const heading = parseOrgHeading(line);

    if (heading?.level === 1) {
      // If we have accumulated lines, that's a slide
      const partContent = currentLines.join("\n").trim();
      if (
        sawTopLevelHeading
          ? partContent || results.length > 0
          : hasRenderableOrgContent(currentLines)
      ) {
        results.push({
          title: currentTitle,
          content: partContent,
          isSubtopic: false,
          level: currentLevel,
          tags: currentTags,
          todoKeyword: currentTodoKeyword,
          priority: currentPriority,
        });
      }
      currentTitle = heading.title;
      currentLevel = heading.level;
      currentTags = heading.tags;
      currentTodoKeyword = heading.todoKeyword;
      currentPriority = heading.priority;
      currentLines = [];
      sawTopLevelHeading = true;
    } else {
      currentLines.push(line);
    }
  }

  // Push the final slide
  const lastContent = currentLines.join("\n").trim();
  if (lastContent || results.length === 0) {
    results.push({
      title: currentTitle,
      content: lastContent,
      isSubtopic: false,
      level: currentLevel,
      tags: currentTags,
      todoKeyword: currentTodoKeyword,
      priority: currentPriority,
    });
  }

  return results;
}

function compileOrgToMarkdown(orgSource) {
  const source = String(orgSource || "").replace(/\r\n/g, "\n");
  const lines = source.split("\n");
  const output = [];
  const paragraphBuffer = [];

  let inCodeBlock = false;
  let codeBlockLanguage = "";
  let codeBlockLines = [];

  let inList = false;

  function closeList() {
    if (inList) {
      output.push("");
      inList = false;
    }
  }

  function flushParagraph() {
    if (!paragraphBuffer.length) return;
    output.push(paragraphBuffer.join("\n"));
    output.push("");
    paragraphBuffer.length = 0;
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmedLine = line.trim();

    // SRC Block handling
    const beginSrcMatch = trimmedLine.match(
      /^#\+BEGIN_SRC\s*([a-zA-Z0-9_-]+)?/i,
    );
    if (beginSrcMatch) {
      flushParagraph();
      closeList();
      inCodeBlock = true;
      codeBlockLanguage = (beginSrcMatch[1] || "").toLowerCase();
      codeBlockLines = [];
      continue;
    }

    if (trimmedLine.match(/^#\+END_SRC/i) && inCodeBlock) {
      inCodeBlock = false;
      output.push(`\`\`\`${codeBlockLanguage}`.trimEnd());
      output.push(...codeBlockLines);
      output.push("```");
      output.push("");
      codeBlockLanguage = "";
      codeBlockLines = [];
      continue;
    }

    if (inCodeBlock) {
      codeBlockLines.push(line);
      continue;
    }

    // List item (- or +)
    const listMatch = line.match(/^[-+]\s+(.*)$/);
    if (listMatch) {
      flushParagraph();
      inList = true;
      output.push(`- ${parseInlineOrgToMarkdown(listMatch[1])}`);
      continue;
    }

    // Headings (** Subheading, etc)
    const headingMatch = line.match(/^(\*{2,6})\s+(.*)$/);
    if (headingMatch) {
      flushParagraph();
      closeList();
      const level = headingMatch[1].length;
      const text = parseInlineOrgToMarkdown(headingMatch[2]);
      output.push(`${"#".repeat(level)} ${text}`);
      output.push("");
      continue;
    }

    // Skip Org meta tags like #+TITLE:, #+AUTHOR:, etc or comments (# comment)
    if (
      trimmedLine.startsWith("#+") ||
      (trimmedLine.startsWith("# ") && !trimmedLine.match(/^#\+\w+/))
    ) {
      continue;
    }

    // Empty lines flush paragraphs
    if (!trimmedLine) {
      flushParagraph();
      closeList();
      continue;
    }

    // Normal text
    closeList();
    paragraphBuffer.push(parseInlineOrgToMarkdown(trimmedLine));
  }

  // Cleanup
  if (inCodeBlock) {
    output.push(`\`\`\`${codeBlockLanguage}`.trimEnd());
    output.push(...codeBlockLines);
    output.push("```");
    output.push("");
  }
  flushParagraph();
  closeList();

  return output
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export {
  splitOrgSlides,
  compileOrgToMarkdown,
  parseInlineOrgToMarkdown,
  extractOrgDocumentTitle,
};
