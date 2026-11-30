import {
  extractSectionNodes,
  extractOwnInnerHtml,
  flattenVerticalChildren,
  extractSectionAttributes,
} from "./section-structure.js";
import {
  htmlToMarkdown,
  extractCodeBlocksFromHtml,
} from "./html-to-markdown.js";
import {
  replaceRevealFigureBlocksWithTokens,
  restoreRevealFigureDirectiveTokens,
} from "./figure-directive.js";
import { decodeHtmlEntities } from "./entities.js";

function deriveSlideTitle(markdown, fallbackTitle) {
  const source = String(markdown || "");
  // Strip fenced code blocks and inline code so comments inside code don't
  // accidentally become slide titles (e.g. "# comentário" in Python).
  const withoutCode = source
    .replace(/```[\s\S]*?```/g, "")
    .replace(/`[^`\n]+`/g, "");
  const lines = withoutCode.split("\n");
  const headingLine = lines.find((line) => /^#{1,6}\s+/.test(line.trim()));
  if (headingLine) {
    return headingLine.replace(/^#{1,6}\s+/, "").trim();
  }

  const firstText = lines.find((line) => line.trim());
  if (firstText) {
    return firstText.trim().slice(0, 64);
  }

  return fallbackTitle;
}

function looksLikeRevealHtml(html) {
  const source = String(html || "");
  if (!source.trim()) return false;

  const hasRevealClass = /class=["'][^"']*\breveal\b[^"']*["']/i.test(source);
  const hasSlidesClass = /class=["'][^"']*\bslides\b[^"']*["']/i.test(source);
  const hasSections = /<section\b/i.test(source);
  return hasSections && (hasRevealClass || hasSlidesClass);
}

function isRevealTitleSlideSection(sectionNode, sourceHtml) {
  const source = String(sourceHtml || "");
  if (
    !sectionNode ||
    sectionNode.openTagStart < 0 ||
    sectionNode.openTagEnd <= sectionNode.openTagStart
  ) {
    return false;
  }

  const openTag = source.slice(
    sectionNode.openTagStart,
    sectionNode.openTagEnd,
  );
  if (!openTag) return false;

  if (/\bid=["']sec-title-slide["']/i.test(openTag)) return true;
  if (/\bclass=["'][^"']*\btitle-slide\b[^"']*["']/i.test(openTag)) return true;

  const innerHtml = extractOwnInnerHtml(sectionNode, source);
  if (!innerHtml) return false;

  const hasTitle = /<h[1-6]\b[^>]*class=["'][^"']*\btitle\b[^"']*["']/i.test(
    innerHtml,
  );
  const hasAuthor = /<h[1-6]\b[^>]*class=["'][^"']*\bauthor\b[^"']*["']/i.test(
    innerHtml,
  );
  return hasTitle && hasAuthor;
}

function extractRevealDocumentTitle(htmlContent, fallbackTitle = "Reveal") {
  const source = String(htmlContent || "");
  const titleMatch = source.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const parsedTitle = decodeHtmlEntities(String(titleMatch?.[1] || "").trim())
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return parsedTitle || fallbackTitle;
}

function extractRevealMetaFromHtml(htmlContent, fallbackTitle = "Reveal") {
  const source = String(htmlContent || "");
  const title = extractRevealDocumentTitle(source, fallbackTitle);

  const findMeta = (name) => {
    const pattern = new RegExp(
      `<meta\\b[^>]*name=["']${name}["'][^>]*content=["']([^"']*)["'][^>]*>`,
      "i",
    );
    const match = source.match(pattern);
    return decodeHtmlEntities(String(match?.[1] || "").trim())
      .replace(/\s+/g, " ")
      .trim();
  };

  const authorFromMeta = findMeta("author");
  const dateFromMeta = findMeta("date");

  const authorFromSlide = decodeHtmlEntities(
    String(
      source.match(
        /<h3\b[^>]*class=["'][^"']*\bauthor\b[^"']*["'][^>]*>([\s\S]*?)<\/h3>/i,
      )?.[1] || "",
    )
      .replace(/<[^>]+>/g, " ")
      .trim(),
  )
    .replace(/\s+/g, " ")
    .trim();

  const instituteFromSlide = decodeHtmlEntities(
    String(
      source.match(
        /<h3\b[^>]*class=["'][^"']*\b(institute|affiliation)\b[^"']*["'][^>]*>([\s\S]*?)<\/h3>/i,
      )?.[2] || "",
    )
      .replace(/<[^>]+>/g, " ")
      .trim(),
  )
    .replace(/\s+/g, " ")
    .trim();

  const dateFromSlide = decodeHtmlEntities(
    String(
      source.match(
        /<h3\b[^>]*class=["'][^"']*\bdate\b[^"']*["'][^>]*>([\s\S]*?)<\/h3>/i,
      )?.[1] || "",
    )
      .replace(/<[^>]+>/g, " ")
      .trim(),
  )
    .replace(/\s+/g, " ")
    .trim();

  return {
    title,
    author: authorFromMeta || authorFromSlide || "",
    institute: instituteFromSlide || "",
    date: dateFromMeta || dateFromSlide || "",
  };
}

function parseRevealHtmlBundle(htmlContent, baseTitle = "Reveal") {
  const source = String(htmlContent || "");
  const revealMeta = extractRevealMetaFromHtml(source, baseTitle);
  const resolvedBaseTitle = revealMeta.title || baseTitle;
  const slides = parseRevealHtmlToSlides(source, resolvedBaseTitle);
  return {
    slides,
    revealMeta,
  };
}

function parseRevealHtmlToSlides(htmlContent, baseTitle = "Reveal") {
  const source = String(htmlContent || "");
  if (!looksLikeRevealHtml(source)) return [];

  const topLevelSections = extractSectionNodes(source);
  const slides = [];
  let counter = 1;

  function pushSectionSlides(sectionHtml, isSubtopic, sectionNode) {
    const { htmlWithTokens, directives } =
      replaceRevealFigureBlocksWithTokens(sectionHtml);

    // Extract code blocks (this also handles math blocks staying inline)
    const { htmlWithoutCodeBlocks, codeBlocks } =
      extractCodeBlocksFromHtml(htmlWithTokens);
    const markdown = htmlToMarkdown(htmlWithoutCodeBlocks);

    // Convert extracted code blocks to fenced markdown (inline, not separate slides)
    const codeFences = codeBlocks
      .map((block) => {
        const lang = block.language || "";
        return `\`\`\`${lang}\n${block.code}\n\`\`\``;
      })
      .join("\n\n");

    const fullMarkdownRaw = [markdown, codeFences].filter(Boolean).join("\n\n");
    const fullMarkdown = restoreRevealFigureDirectiveTokens(
      fullMarkdownRaw,
      directives,
    );

    if (fullMarkdown) {
      const { slideClass, dataAttributes } = sectionNode
        ? extractSectionAttributes(sectionNode, source)
        : { slideClass: null, dataAttributes: {} };

      slides.push({
        type: "markdown",
        title: deriveSlideTitle(
          markdown || codeFences,
          `${baseTitle} (${isSubtopic ? "Subslide" : "Slide"} ${counter})`,
        ),
        content: fullMarkdown,
        isSubtopic,
        slideClass: slideClass || undefined,
        dataAttributes: Object.keys(dataAttributes).length
          ? dataAttributes
          : undefined,
      });
      counter += 1;
    }
  }

  topLevelSections.forEach((sectionNode) => {
    if (isRevealTitleSlideSection(sectionNode, source)) {
      return;
    }

    const horizontalHtml = extractOwnInnerHtml(sectionNode, source);
    const hasChildren =
      Array.isArray(sectionNode.children) && sectionNode.children.length;

    // Check if the horizontal content is non-empty (not just a container for verticals)
    const horizontalMarkdownPreview = htmlToMarkdown(horizontalHtml);
    let primaryVerticalNode = null;

    if (
      horizontalMarkdownPreview ||
      extractCodeBlocksFromHtml(horizontalHtml).codeBlocks.length
    ) {
      pushSectionSlides(horizontalHtml, false, sectionNode);
    } else if (hasChildren) {
      primaryVerticalNode = sectionNode.children[0];
      const primaryHtml = extractOwnInnerHtml(primaryVerticalNode, source);
      pushSectionSlides(primaryHtml, false, primaryVerticalNode);
    }

    const verticalNodes = flattenVerticalChildren(sectionNode);
    verticalNodes.forEach((verticalNode) => {
      if (primaryVerticalNode && verticalNode === primaryVerticalNode) return;
      const verticalHtml = extractOwnInnerHtml(verticalNode, source);
      const verticalMarkdown = htmlToMarkdown(verticalHtml);
      const verticalCodeBlocks =
        extractCodeBlocksFromHtml(verticalHtml).codeBlocks;
      if (!verticalMarkdown && !verticalCodeBlocks.length) return;

      pushSectionSlides(verticalHtml, true, verticalNode);
    });
  });

  return slides;
}

export {
  parseRevealHtmlToSlides,
  parseRevealHtmlBundle,
  extractRevealMetaFromHtml,
  extractRevealDocumentTitle,
  looksLikeRevealHtml,
};
