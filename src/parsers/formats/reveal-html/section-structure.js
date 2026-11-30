function isSectionOpenTag(tagText) {
  return /^<section\b/i.test(tagText) && !/^<\/section\b/i.test(tagText);
}

function extractSectionNodes(sourceHtml) {
  const source = String(sourceHtml || "");
  const nodes = [];
  const stack = [];
  const sectionTagRegex = /<\/?section\b[^>]*>/gi;

  let match;
  while ((match = sectionTagRegex.exec(source)) !== null) {
    const tagText = match[0];

    if (isSectionOpenTag(tagText)) {
      const node = {
        openTagStart: match.index,
        openTagEnd: match.index + tagText.length,
        closeTagStart: -1,
        closeTagEnd: -1,
        children: [],
      };

      const parent = stack[stack.length - 1];
      if (parent) {
        parent.children.push(node);
      } else {
        nodes.push(node);
      }

      stack.push(node);
      continue;
    }

    const current = stack.pop();
    if (!current) continue;
    current.closeTagStart = match.index;
    current.closeTagEnd = match.index + tagText.length;
  }

  return nodes.filter((node) => node.closeTagStart >= 0);
}

function extractOwnInnerHtml(node, sourceHtml) {
  const source = String(sourceHtml || "");
  if (!node || node.closeTagStart < node.openTagEnd) return "";

  if (!Array.isArray(node.children) || node.children.length === 0) {
    return source.slice(node.openTagEnd, node.closeTagStart);
  }

  const orderedChildren = node.children
    .filter((child) => child.openTagStart >= 0 && child.closeTagEnd >= 0)
    .sort((left, right) => left.openTagStart - right.openTagStart);

  const chunks = [];
  let cursor = node.openTagEnd;

  orderedChildren.forEach((child) => {
    if (child.openTagStart > cursor) {
      chunks.push(source.slice(cursor, child.openTagStart));
    }
    cursor = Math.max(cursor, child.closeTagEnd);
  });

  if (cursor < node.closeTagStart) {
    chunks.push(source.slice(cursor, node.closeTagStart));
  }

  return chunks.join("");
}

function flattenVerticalChildren(node) {
  const verticalNodes = [];
  if (!node || !Array.isArray(node.children)) return verticalNodes;

  const walk = (current) => {
    current.children.forEach((child) => {
      verticalNodes.push(child);
      walk(child);
    });
  };

  walk(node);
  return verticalNodes;
}

/**
 * Extracts the CSS class string and all data-* attributes from a section's
 * opening tag. Returns `{ slideClass: string|null, dataAttributes: Record<string,string> }`.
 */
function extractSectionAttributes(node, sourceHtml) {
  if (!node || node.openTagStart < 0 || node.openTagEnd <= node.openTagStart) {
    return { slideClass: null, dataAttributes: {} };
  }

  const source = String(sourceHtml || "");
  const openTag = source.slice(node.openTagStart, node.openTagEnd);

  // Extract class attribute
  const classMatch = openTag.match(/\bclass=["']([^"']*)["']/i);
  const slideClass = classMatch ? classMatch[1].trim() || null : null;

  // Extract all data-* attributes
  const dataAttributes = {};
  const dataAttrRe = /\b(data-[a-z][a-z0-9-]*)=["']([^"']*)["']/gi;
  let m;
  while ((m = dataAttrRe.exec(openTag)) !== null) {
    dataAttributes[m[1].toLowerCase()] = m[2];
  }
  // Also capture boolean data-* attributes (no value)
  const boolDataRe = /\b(data-[a-z][a-z0-9-]*)(?==["']|[ \t\n/>])/gi;
  while ((m = boolDataRe.exec(openTag)) !== null) {
    const key = m[1].toLowerCase();
    if (!(key in dataAttributes)) {
      dataAttributes[key] = "";
    }
  }

  return {
    slideClass,
    dataAttributes: Object.keys(dataAttributes).length ? dataAttributes : {},
  };
}

export {
  extractSectionNodes,
  extractOwnInnerHtml,
  flattenVerticalChildren,
  extractSectionAttributes,
};
