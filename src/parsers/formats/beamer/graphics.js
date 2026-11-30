/**
 * Splits a raw `\includegraphics[...]` option list without breaking nested groups.
 *
 * Input: the raw text inside the square brackets of `\includegraphics`.
 * Output: an ordered array of trimmed option fragments, preserving commas that
 * appear inside `{}`, `[]`, or `()` groups.
 *
 * @param {string} optionText
 * @returns {string[]}
 */
function splitIncludeGraphicsOptions(optionText) {
  const source = String(optionText || "").trim();
  if (!source) return [];

  const parts = [];
  let buffer = "";
  let depth = 0;

  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === "{" || ch === "[" || ch === "(") depth += 1;
    if (ch === "}" || ch === "]" || ch === ")") depth = Math.max(0, depth - 1);

    if (ch === "," && depth === 0) {
      if (buffer.trim()) parts.push(buffer.trim());
      buffer = "";
      continue;
    }

    buffer += ch;
  }

  if (buffer.trim()) parts.push(buffer.trim());
  return parts;
}

/**
 * Converts TeX lengths used by `\includegraphics` into CSS-friendly values.
 *
 * Input: one raw TeX length such as `0.5\textwidth`, `12pt`, or `\linewidth`.
 * Output: a CSS length/percentage string, or an empty string when the value is
 * unsupported or cannot be normalized safely.
 *
 * @param {string} rawValue
 * @returns {string}
 */
function normalizeCssLengthFromTeX(rawValue) {
  const value = String(rawValue || "").trim();
  if (!value) return "";

  // Bare \textwidth, \linewidth, \textheight (no numeric prefix) → 100%
  if (/^\\textwidth$/i.test(value)) return "100%";
  if (/^\\linewidth$/i.test(value)) return "100%";
  if (/^\\textheight$/i.test(value)) return "100%";

  const textWidthMatch = value.match(/^([+-]?\d*\.?\d+)\\textwidth$/i);
  if (textWidthMatch) {
    const factor = Number(textWidthMatch[1]);
    if (Number.isFinite(factor)) return `${Math.max(0, factor * 100)}%`;
  }

  const lineWidthMatch = value.match(/^([+-]?\d*\.?\d+)\\linewidth$/i);
  if (lineWidthMatch) {
    const factor = Number(lineWidthMatch[1]);
    if (Number.isFinite(factor)) return `${Math.max(0, factor * 100)}%`;
  }

  const textheightMatch = value.match(/^([+-]?\d*\.?\d+)\\textheight$/i);
  if (textheightMatch) {
    const factor = Number(textheightMatch[1]);
    if (Number.isFinite(factor)) return `${Math.max(0, factor * 100)}%`;
  }

  const unitMatch = value.match(
    /^([+-]?\d*\.?\d+)\s*(pt|px|mm|cm|in|em|ex|rem|vh|vw|vmin|vmax|%)?$/i,
  );
  if (unitMatch) {
    const amount = Number(unitMatch[1]);
    if (!Number.isFinite(amount)) return "";
    const unit = unitMatch[2] || "pt";
    return `${amount}${unit}`;
  }

  return "";
}

/**
 * Parses the four-value TeX `trim=` option into normalized CSS lengths.
 *
 * Input: the raw trim value, optionally wrapped in braces and separated by
 * spaces or commas.
 * Output: `{ left, bottom, right, top }` with CSS-friendly lengths, or `null`
 * when the value does not contain exactly four supported measurements.
 *
 * @param {string} trimValue
 * @returns {{ left: string, bottom: string, right: string, top: string } | null}
 */
function parseTrimValues(trimValue) {
  const raw = String(trimValue || "").trim();
  if (!raw) return null;

  const normalized = raw
    .replace(/^\{/, "")
    .replace(/\}$/, "")
    .replace(/,/g, " ")
    .trim();

  const values = normalized.split(/\s+/).filter(Boolean);
  if (values.length !== 4) return null;

  const [left, bottom, right, top] = values.map((part) =>
    normalizeCssLengthFromTeX(part),
  );
  if (!left || !bottom || !right || !top) return null;
  return { left, bottom, right, top };
}

/**
 * Scales absolute physical CSS lengths with the slide font-scale variable.
 *
 * Input: one CSS length string.
 * Output: the same value for relative units/percentages, or a `calc(...)`
 * wrapper for physical units that must zoom with the slide font scale.
 *
 * @param {string} cssValue
 * @returns {string}
 */
function applyFontScaleToAbsoluteLength(cssValue) {
  if (!cssValue) return cssValue;
  // Absolute physical units must scale with --font-scale (zoom) so the image
  // grows/shrinks when the professor changes the font-scale slider.
  if (/^\d*\.?\d+(cm|mm|pt|in)$/i.test(cssValue)) {
    return `calc(${cssValue} * var(--font-scale, 1))`;
  }
  return cssValue;
}

/**
 * Escapes arbitrary text for safe embedding inside an HTML attribute value.
 *
 * Input: any raw attribute text.
 * Output: the escaped string with HTML-special characters encoded.
 *
 * @param {string} value
 * @returns {string}
 */
function escapeAttrValue(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Builds the HTML fragment used to represent one `\includegraphics` command.
 *
 * Input: the raw option list and the source image path.
 * Output: either a plain `<img>` tag or a trim-wrapper `<div>` plus `<img>`,
 * with CSS dimensions, transforms, trim metadata, and escaped attributes applied.
 * Returns an empty string when no usable image path is provided.
 *
 * @param {string} optionText
 * @param {string} imagePath
 * @returns {string}
 */
function buildIncludeGraphicsHtml(optionText, imagePath) {
  const sourcePath = String(imagePath || "").trim();
  if (!sourcePath) return "";

  const options = splitIncludeGraphicsOptions(optionText);
  let scaleValue = null;
  let angleValue = null;
  let widthValue = "";
  let heightValue = "";
  let keepAspectRatio = false;
  let trimValues = null;
  let clipEnabled = false;

  options.forEach((entry) => {
    const [rawKey, ...rest] = String(entry || "").split("=");
    const key = String(rawKey || "")
      .trim()
      .toLowerCase();
    const value = String(rest.join("=") || "").trim();
    if (!key) return;

    if (key === "clip") {
      clipEnabled = true;
      return;
    }
    if (key === "keepaspectratio") {
      keepAspectRatio = true;
      return;
    }
    if (key === "scale") {
      const numeric = Number(value);
      if (Number.isFinite(numeric)) scaleValue = numeric;
      return;
    }
    if (key === "angle") {
      const numeric = Number(value);
      if (Number.isFinite(numeric)) angleValue = numeric;
      return;
    }
    if (key === "width") {
      widthValue = normalizeCssLengthFromTeX(value);
      return;
    }
    if (key === "height") {
      heightValue = normalizeCssLengthFromTeX(value);
      return;
    }
    if (key === "trim") {
      trimValues = parseTrimValues(value);
    }
  });

  const isWrapped = !!trimValues;
  const trimZoom =
    isWrapped &&
    scaleValue !== null &&
    Number.isFinite(scaleValue) &&
    scaleValue > 0
      ? scaleValue
      : 1;
  const applyDirectScaleTransform = !(isWrapped && scaleValue !== null);
  const wrapperStyles = ["position:relative", "display:inline-block"];
  if (isWrapped) {
    wrapperStyles.push(clipEnabled ? "overflow:hidden" : "overflow:visible");
  }

  const imageStyles = ["display:block"];
  if (!isWrapped) imageStyles.push("max-width:100%");

  const targetStyles = isWrapped ? wrapperStyles : imageStyles;

  if (widthValue)
    targetStyles.push(`width:${applyFontScaleToAbsoluteLength(widthValue)}`);
  if (heightValue)
    targetStyles.push(`height:${applyFontScaleToAbsoluteLength(heightValue)}`);

  if (heightValue && keepAspectRatio) {
    if (!widthValue) targetStyles.push("width:auto");
  } else if (!widthValue && !heightValue && !isWrapped) {
    targetStyles.push("max-width:100%");
  } else if (!widthValue && !heightValue && isWrapped) {
    targetStyles.push("max-width:100%");
  }

  if (scaleValue !== null && applyDirectScaleTransform) {
    targetStyles.push(`transform:scale(${scaleValue})`);
    targetStyles.push("transform-origin:center center");
  }

  if (angleValue !== null) {
    // LaTeX angle is counter-clockwise; CSS rotate() is clockwise → negate
    const cssAngle = -angleValue;
    const currentTransform = targetStyles.find((line) =>
      line.startsWith("transform:"),
    );
    if (currentTransform) {
      const index = targetStyles.indexOf(currentTransform);
      targetStyles[index] = `${currentTransform} rotate(${cssAngle}deg)`;
    } else {
      targetStyles.push(`transform:rotate(${cssAngle}deg)`);
    }
    targetStyles.push("transform-origin:center center");
  }

  const safeSrc = escapeAttrValue(sourcePath);

  if (isWrapped) {
    return `<div class="beamer-trim-wrapper" style="${wrapperStyles.join("; ")}" data-trim-left="${trimValues.left}" data-trim-bottom="${trimValues.bottom}" data-trim-right="${trimValues.right}" data-trim-top="${trimValues.top}" data-trim-clip="${clipEnabled ? "1" : "0"}" data-trim-zoom="${trimZoom}"><img src="${safeSrc}" alt="" style="display:block; max-width:none; width:auto; height:auto;"></div>`;
  }

  return `<img src="${safeSrc}" alt="" style="${imageStyles.join("; ")}">`;
}

export {
  splitIncludeGraphicsOptions,
  normalizeCssLengthFromTeX,
  parseTrimValues,
  buildIncludeGraphicsHtml,
  applyFontScaleToAbsoluteLength,
  escapeAttrValue,
};
