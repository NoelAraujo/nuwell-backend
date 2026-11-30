function beamerSizeToScale(sizeName) {
  const size = String(sizeName || "").trim();
  const scaleMap = {
    tiny: 0.62,
    scriptsize: 0.72,
    footnotesize: 0.82,
    small: 0.92,
    normalsize: 1,
    large: 1.12,
    Large: 1.26,
    LARGE: 1.42,
    huge: 1.62,
    Huge: 1.88,
  };
  return scaleMap[size] || 1;
}

function extractBeamerNamedColors(source) {
  const content = String(source || "");
  const colors = {};

  const rgbRegex =
    /\\definecolor\{([^}]+)\}\{RGB\}\{\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\}/g;
  let match;
  while ((match = rgbRegex.exec(content)) !== null) {
    const name = String(match[1] || "")
      .trim()
      .toLowerCase();
    const r = Math.max(0, Math.min(255, Number(match[2])));
    const g = Math.max(0, Math.min(255, Number(match[3])));
    const b = Math.max(0, Math.min(255, Number(match[4])));
    if (!name) continue;
    colors[name] = `rgb(${r}, ${g}, ${b})`;
  }

  const htmlRegex = /\\definecolor\{([^}]+)\}\{HTML\}\{([A-Fa-f0-9]{6})\}/g;
  while ((match = htmlRegex.exec(content)) !== null) {
    const name = String(match[1] || "")
      .trim()
      .toLowerCase();
    if (!name) continue;
    colors[name] = `#${match[2]}`;
  }

  return colors;
}

function resolveBeamerColorValue(colorName, namedColors = {}) {
  const key = String(colorName || "")
    .trim()
    .toLowerCase();
  if (!key) return "";
  if (namedColors[key]) return namedColors[key];

  const fallbackColors = {
    red: "var(--color-danger)",
    blue: "var(--color-info)",
    green: "var(--color-success)",
    black: "var(--palette-neutral-900)",
    gray: "var(--palette-neutral-500)",
    grey: "var(--palette-neutral-500)",
    orange: "var(--palette-brand)",
    purple: "var(--palette-brand-dark)",
    cyan: "var(--palette-info)",
    magenta: "var(--palette-danger)",
    yellow: "var(--palette-brand)",
  };

  return fallbackColors[key] || "";
}

function applyBeamerSizeCommands(text) {
  let out = String(text || "");
  const sizePattern =
    "(tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge)";

  out = out.replace(
    new RegExp(`\\{\\\\${sizePattern}\\s+([^{}]+)\\}`, "g"),
    (_, size, body) => {
      const scale = beamerSizeToScale(size);
      const content = String(body || "").trim();
      if (!content) return "";
      return `<span style="font-size:${scale}em">${content}</span>`;
    },
  );

  out = out.replace(
    new RegExp(`\\\\${sizePattern}\\s+([^\\n{}][^\\n]*)`, "g"),
    (_, size, body) => {
      const scale = beamerSizeToScale(size);
      const content = String(body || "").trim();
      if (!content) return "";
      return `<span style="font-size:${scale}em">${content}</span>`;
    },
  );

  return out;
}

export {
  beamerSizeToScale,
  extractBeamerNamedColors,
  resolveBeamerColorValue,
  applyBeamerSizeCommands,
};
