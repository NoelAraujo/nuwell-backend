// Conversões de medida, cor e recorte ODF usadas pelos estilos do parser ODP.
// Código movido verbatim de odp-styles.js.

/**
 * Converte um valor de medida ODF (ex.: "9.524cm", "11.02in") para
 * centímetros. Retorna `null` quando não é uma medida válida.
 *
 * @param {string} raw
 * @returns {number | null}
 */
function parseMeasurementToCm(raw) {
  const match = String(raw || "")
    .trim()
    .match(/^([-+]?[\d.]+)\s*(cm|mm|in|pt|px)?$/i);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value)) return null;

  const unit = String(match[2] || "cm").toLowerCase();
  switch (unit) {
    case "mm":
      return value / 10;
    case "in":
      return value * 2.54;
    case "pt":
      return (value * 2.54) / 72;
    case "px":
      return (value * 2.54) / 96;
    default:
      return value; // cm
  }
}

/**
 * Converte centímetros em pixels CSS (96 dpi), o espaço usado pelo layout
 * intermediário (mesma convenção do parser PPTX).
 *
 * @param {number} cm
 * @returns {number}
 */
function cmToPx(cm) {
  return (cm * 96) / 2.54;
}

/**
 * Parse de valor de font-size: "18pt" → { pt: 18 }; "115%" → { percent: 115 }.
 *
 * @param {string} raw
 * @returns {{ pt: number } | { percent: number } | null}
 */
function parseFontSizeValue(raw) {
  const text = String(raw || "").trim();
  if (!text) return null;

  const pct = text.match(/^([\d.]+)\s*%$/);
  if (pct) {
    const value = Number(pct[1]);
    return Number.isFinite(value) ? { percent: value } : null;
  }

  const match = text.match(/^([-+]?[\d.]+)\s*(pt|mm|cm|in|px)?$/i);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value)) return null;

  const unit = String(match[2] || "pt").toLowerCase();
  const pt =
    unit === "pt"
      ? value
      : unit === "px"
        ? value * 0.75
        : unit === "mm"
          ? (value * 72) / 25.4
          : unit === "cm"
            ? (value * 72) / 2.54
            : value * 72; // in
  return { pt };
}

/**
 * Normaliza uma cor ODF para hex (#rrggbb). Aceita "#rgb", "#rrggbb",
 * "rgb(r,g,b)" e nomes básicos. "transparent", "none" e vazio → "".
 *
 * @param {string} raw
 * @returns {string}
 */
function normalizeOdpColor(raw) {
  const text = String(raw || "").trim();
  if (!text) return "";
  const lower = text.toLowerCase();
  if (lower === "transparent" || lower === "none" || lower === "inherit") {
    return "";
  }
  if (lower === "black") return "#000000";
  if (lower === "white") return "#ffffff";

  const rgb = text.match(
    /^rgb\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)$/i,
  );
  if (rgb) {
    const toHex = (part) => {
      const value = Math.max(0, Math.min(255, Math.round(Number(part))));
      return value.toString(16).padStart(2, "0");
    };
    return `#${toHex(rgb[1])}${toHex(rgb[2])}${toHex(rgb[3])}`;
  }

  const hex = text.replace(/^#/, "");
  if (hex.length === 3) {
    return `#${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}`.toLowerCase();
  }
  if (/^[0-9a-fA-F]{6}$/.test(hex)) {
    return `#${hex.toLowerCase()}`;
  }
  return "";
}

/**
 * Parse do atributo fo:clip: "rect(top, right, bottom, left)"
 * onde as medidas podem ser em cm, in, mm, pt, px.
 * Retorna os valores em centímetros ou null se não houver recorte.
 *
 * @param {string} rawClip
 * @returns {{ topCm: number, rightCm: number, bottomCm: number, leftCm: number } | null}
 */
function parseFoClip(rawClip) {
  const match = String(rawClip || "")
    .trim()
    .match(
      /rect\s*\(\s*([^,)]+)\s*,\s*([^,)]+)\s*,\s*([^,)]+)\s*,\s*([^,)]+)\s*\)/i,
    );
  if (!match) return null;

  const topCm = parseMeasurementToCm(match[1]) || 0;
  const rightCm = parseMeasurementToCm(match[2]) || 0;
  const bottomCm = parseMeasurementToCm(match[3]) || 0;
  const leftCm = parseMeasurementToCm(match[4]) || 0;

  if (topCm <= 0 && rightCm <= 0 && bottomCm <= 0 && leftCm <= 0) {
    return null;
  }

  return { topCm, rightCm, bottomCm, leftCm };
}

export {
  parseMeasurementToCm,
  cmToPx,
  parseFontSizeValue,
  normalizeOdpColor,
  parseFoClip,
};
