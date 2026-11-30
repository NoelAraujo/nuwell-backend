import { decodeHtmlEntities } from "./entities.js";
import {
  toInlineText,
  convertAdjacentListsToColumnsMarkdown,
  convertRevealColumnsToMarkdown,
  convertHtmlTableToMarkdown,
} from "./table-emit.js";
import {
  looksLikeMathContent,
  convertPreCodeToFencedBlock,
} from "./code-blocks.js";

/**
 * Strips HTML tags from Reveal slide markup while preserving markdown equivalents
 * (tables, headings, lists, emphasis, code blocks, links, and media).
 *
 * @param {string} html Input HTML (with SVGs and Canvas already tokenized/replaced)
 * @param {string[]} [_svgBlocks=[]] Optional array of SVG blocks for reference
 * @returns {string} Cleaned markdown-ish text with temporary tokens
 */
export function stripTagsKeepingText(html, _svgBlocks = []) {
  let result = String(html || "");
  const htmlTokens = [];
  const stashHtmlToken = (value) => {
    const token = `@@REVEALHTMLTOKEN${htmlTokens.length}@@`;
    htmlTokens.push(String(value || ""));
    return token;
  };

  // 1. Remove non-content blocks
  result = result
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(
      /<aside\b[^>]*class=["'][^"']*\bnotes\b[^"']*["'][^>]*>[\s\S]*?<\/aside>/gi,
      "",
    );

  // 2. Convert HTML tables to markdown tables (before tag stripping)
  result = convertHtmlTableToMarkdown(result);

  // 3. Convert adjacent lists to columns
  result = convertAdjacentListsToColumnsMarkdown(result);

  // 3.1 Convert generic Reveal columns layout to markdown table
  result = convertRevealColumnsToMarkdown(result);

  // 4. Convert <pre><code class="language-XXX"> with language (before generic <pre>)
  result = convertPreCodeToFencedBlock(result);

  // 5. Convert <img> → markdown image
  result = result.replace(
    /<img\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi,
    (fullMatch, src) => {
      const altMatch = fullMatch.match(/\balt=["']([^"']*)["']/i);
      const alt = altMatch ? decodeHtmlEntities(altMatch[1]) : "";
      return `\n\n![${alt}](${decodeHtmlEntities(src)})\n\n`;
    },
  );

  // 6. Convert <video> into :::video so local uploads can stay inline
  result = result.replace(
    /<video\b[^>]*>[\s\S]*?<source\b[^>]*\bsrc=["']([^"']+)["'][^>]*>[\s\S]*?<\/video>/gi,
    (_, src) => `\n\n:::video\nsource: ${decodeHtmlEntities(src)}\n:::\n\n`,
  );

  result = result.replace(
    /<video\b[^>]*\bsrc=["']([^"']+)["'][^>]*>[\s\S]*?<\/video>/gi,
    (_, src) => `\n\n:::video\nsource: ${decodeHtmlEntities(src)}\n:::\n\n`,
  );

  // 6.1 Convert <iframe src="..."> → markdown link placeholder
  result = result.replace(
    /<iframe\b[^>]*\bsrc=["']([^"']+)["'][^>]*><\/iframe>/gi,
    (_, src) => `\n\n[▶ Conteúdo incorporado](${decodeHtmlEntities(src)})\n\n`,
  );

  // 6.2 Preserve <font color="..."> intent as inline HTML span tokens
  result = result.replace(
    /<font\b[^>]*\bcolor=["']([^"']+)["'][^>]*>([\s\S]*?)<\/font>/gi,
    (_, color, body) => {
      const safeColor = String(color || "").trim();
      const rawBody = decodeHtmlEntities(String(body || "")).trim();
      if (looksLikeMathContent(rawBody)) {
        return rawBody;
      }
      const safeText = toInlineText(body);
      if (!safeText) return "";
      if (!safeColor) return safeText;
      return stashHtmlToken(
        `<span style="color:${safeColor}">${safeText}</span>`,
      );
    },
  );

  // 6.3 Preserve figure captions as emphasis text
  result = result.replace(
    /<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/gi,
    (_, caption) => {
      const text = toInlineText(caption);
      if (!text) return "";
      return `\n\n*${text}*\n\n`;
    },
  );

  // 7. Standard tag → markdown conversions
  result = result
    .replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, _tag, text) => {
      const label = toInlineText(text);
      if (!label) return "";
      return `**${label}**`;
    })
    .replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, _tag, text) => {
      const label = toInlineText(text);
      if (!label) return "";
      return `*${label}*`;
    })
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(
      /<\/(p|div|article|section|blockquote|pre|h[1-6]|ul|ol|li)>/gi,
      "\n",
    )
    .replace(/<li\b[^>]*>/gi, "- ")
    .replace(/<h1\b[^>]*>/gi, "# ")
    .replace(/<h2\b[^>]*>/gi, "## ")
    .replace(/<h3\b[^>]*>/gi, "### ")
    .replace(/<h4\b[^>]*>/gi, "#### ")
    .replace(/<h5\b[^>]*>/gi, "##### ")
    .replace(/<h6\b[^>]*>/gi, "###### ")
    .replace(
      /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
      (_, href, text) => {
        const label = String(text || "")
          .replace(/<[^>]+>/g, "")
          .trim();
        if (!label) return "";
        return `[${decodeHtmlEntities(label)}](${decodeHtmlEntities(href)})`;
      },
    )
    .replace(
      /<code\b[^>]*>([\s\S]*?)<\/code>/gi,
      (_, code) =>
        `\`${decodeHtmlEntities(
          String(code || "")
            .replace(/<[^>]+>/g, "")
            .trim(),
        )}\``,
    )
    .replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_, code) => {
      const plain = decodeHtmlEntities(
        String(code || "").replace(/<[^>]+>/g, ""),
      ).trim();
      if (!plain) return "";
      if (looksLikeMathContent(plain)) {
        return `\n\n${plain}\n\n`;
      }
      return `\n\n\`\`\`\n${plain}\n\`\`\`\n\n`;
    })
    .replace(/<[^>]+>/g, "");

  result = result.replace(
    /@@REVEALHTMLTOKEN(\d+)@@/g,
    (_, index) => htmlTokens[Number(index)] || "",
  );

  return result;
}

/**
 * Normalizes newlines and collapses extraneous blank lines in markdown output.
 *
 * @param {string} text Raw markdown text
 * @returns {string} Cleaned markdown text
 */
export function normalizeMarkdownSpacing(text) {
  return String(text || "")
    .replace(/\r\n/g, "\n")
    .replace(/[\t ]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .trim();
}
