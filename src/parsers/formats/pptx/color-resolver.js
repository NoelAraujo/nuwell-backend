import path from "path";
import {
  localName,
  getFirstChild,
  getDescendantsByLocalName,
  findNodeByLocalName,
  getAttributeLocal,
} from "./xml-utils.js";
import {
  parseXmlFromZip,
  parseRelationships,
  joinRelTarget,
} from "./zip-utils.js";

function normalizeHexColor(rawHex) {
  const text = String(rawHex || "")
    .trim()
    .replace(/^#/, "");
  if (!text) return "";
  const compact =
    text.length === 3
      ? `${text[0]}${text[0]}${text[1]}${text[1]}${text[2]}${text[2]}`
      : text;
  if (!/^[0-9a-fA-F]{6}$/.test(compact)) return "";
  return `#${compact.toLowerCase()}`;
}

function toFiniteNumber(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function extractNodeBounds(node) {
  if (!node || typeof node !== "object") return null;
  const spPr = getFirstChild(node, "spPr");
  const xfrm =
    (spPr ? getFirstChild(spPr, "xfrm") : null) || getFirstChild(node, "xfrm");
  if (!xfrm) return null;

  const off = getFirstChild(xfrm, "off");
  const ext = getFirstChild(xfrm, "ext");
  if (!off || !ext) return null;

  const x = toFiniteNumber(off["@_x"]);
  const y = toFiniteNumber(off["@_y"]);
  const cx = toFiniteNumber(ext["@_cx"]);
  const cy = toFiniteNumber(ext["@_cy"]);

  if ([x, y, cx, cy].some((value) => value === null)) return null;

  // `a:xfrm/@rot` está em 60000 avos de grau. Guardamos em GRAUS para o motor
  // de layout escrever `transform: rotate(Ndeg)`.
  const rawRotation = toFiniteNumber(xfrm["@_rot"]);
  const rotation = rawRotation ? rawRotation / 60000 : 0;

  return {
    x,
    y,
    cx,
    cy,
    centerX: x + cx / 2,
    centerY: y + cy / 2,
    right: x + cx,
    bottom: y + cy,
    rotation,
  };
}

// ─── Shape fill / stroke colors ───────────────────────────────────────────

function extractShapeSolidFillColor(shapeNode) {
  if (!shapeNode || typeof shapeNode !== "object") return "";
  const spPr = getFirstChild(shapeNode, "spPr");
  const solidFill = spPr ? getFirstChild(spPr, "solidFill") : null;
  if (!solidFill) return "";

  const srgb = getFirstChild(solidFill, "srgbClr");
  if (srgb) return normalizeHexColor(getAttributeLocal(srgb, "val"));

  const sys = getFirstChild(solidFill, "sysClr");
  if (sys) return normalizeHexColor(getAttributeLocal(sys, "lastClr"));

  return "";
}

function extractShapeTextHighlightColor(shapeNode) {
  if (!shapeNode || typeof shapeNode !== "object") return "";
  const runProps = getDescendantsByLocalName(shapeNode, "rPr");
  for (const rPr of runProps) {
    const highlight = getFirstChild(rPr, "highlight");
    if (!highlight) continue;
    const srgb = getFirstChild(highlight, "srgbClr");
    if (srgb) {
      const color = normalizeHexColor(getAttributeLocal(srgb, "val"));
      if (color) return color;
    }
    const sys = getFirstChild(highlight, "sysClr");
    if (sys) {
      const color = normalizeHexColor(getAttributeLocal(sys, "lastClr"));
      if (color) return color;
    }
  }
  return "";
}

function extractShapeGeometryType(shapeNode) {
  if (!shapeNode || typeof shapeNode !== "object") return "";
  const spPr = getFirstChild(shapeNode, "spPr");
  const prstGeom = spPr ? getFirstChild(spPr, "prstGeom") : null;
  if (!prstGeom || typeof prstGeom !== "object") return "";
  return String(prstGeom["@_prst"] || "")
    .trim()
    .toLowerCase();
}

function extractShapeLineColor(shapeNode) {
  if (!shapeNode || typeof shapeNode !== "object") return "";
  const spPr = getFirstChild(shapeNode, "spPr");
  const ln = spPr ? getFirstChild(spPr, "ln") : null;
  if (!ln) return "";

  const solidFill = getFirstChild(ln, "solidFill");
  if (!solidFill) return "";

  const srgb = getFirstChild(solidFill, "srgbClr");
  if (srgb) return normalizeHexColor(getAttributeLocal(srgb, "val"));

  const sys = getFirstChild(solidFill, "sysClr");
  if (sys) return normalizeHexColor(getAttributeLocal(sys, "lastClr"));

  return "";
}

function extractShapeLineWidthPx(shapeNode) {
  if (!shapeNode || typeof shapeNode !== "object") return null;
  const spPr = getFirstChild(shapeNode, "spPr");
  const ln = spPr ? getFirstChild(spPr, "ln") : null;
  if (!ln) return null;

  const rawWidth = Number(ln["@_w"]);
  if (!Number.isFinite(rawWidth) || rawWidth <= 0) return null;

  const widthPx = (rawWidth / 914400) * 96;
  if (!Number.isFinite(widthPx) || widthPx <= 0) return null;
  return Math.max(0.5, Math.min(24, Number(widthPx.toFixed(2))));
}

// ─── Scheme color resolution ───────────────────────────────────────────────

const DEFAULT_OFFICE_SCHEME_COLORS = {
  dk1: "#000000",
  lt1: "#ffffff",
  dk2: "#44546a",
  lt2: "#e7e6e6",
  accent1: "#5b9bd5",
  accent2: "#ed7d31",
  accent3: "#a5a5a5",
  accent4: "#ffc000",
  accent5: "#4472c4",
  accent6: "#70ad47",
  hlink: "#0563c1",
  folHlink: "#954f72",
};

function readDefaultOfficeSchemeColor(rawSchemeName) {
  const key = String(rawSchemeName || "").trim();
  if (!key) return "";
  return DEFAULT_OFFICE_SCHEME_COLORS[key] || "";
}

function extractShapeStyleRefColor(shapeNode, refLocalName) {
  if (!shapeNode || typeof shapeNode !== "object") return "";
  const style = getFirstChild(shapeNode, "style");
  if (!style) return "";
  const refNode = getFirstChild(style, String(refLocalName || "").trim());
  if (!refNode) return "";
  const schemeClr = getFirstChild(refNode, "schemeClr");
  if (!schemeClr) return "";
  const schemeName = getAttributeLocal(schemeClr, "val");
  return readDefaultOfficeSchemeColor(schemeName);
}

function buildClrMapLookup(mapNode) {
  if (!mapNode || typeof mapNode !== "object") return {};
  const out = {};
  Object.entries(mapNode).forEach(([key, value]) => {
    if (!String(key).startsWith("@_")) return;
    const mappedKey = localName(String(key).slice(2));
    if (!mappedKey) return;
    out[mappedKey] = String(value || "").trim();
  });
  return out;
}

function mapSchemeName(rawName, overrideMap, masterMap) {
  const name = String(rawName || "").trim();
  if (!name) return "";
  if (overrideMap && overrideMap[name]) return overrideMap[name];
  if (masterMap && masterMap[name]) return masterMap[name];
  return name;
}

function readThemeSchemeColor(themeDoc, schemeName) {
  if (!themeDoc || !schemeName) return "";

  const themeNode = findNodeByLocalName(themeDoc, "theme");
  const themeElements = themeNode
    ? getFirstChild(themeNode, "themeElements")
    : null;
  const clrScheme = themeElements
    ? getFirstChild(themeElements, "clrScheme")
    : null;
  if (!clrScheme) return "";

  const schemeNode = getFirstChild(clrScheme, String(schemeName));
  if (!schemeNode) return "";

  const srgb = getFirstChild(schemeNode, "srgbClr");
  if (srgb) {
    return normalizeHexColor(getAttributeLocal(srgb, "val"));
  }

  const sys = getFirstChild(schemeNode, "sysClr");
  if (sys) {
    return normalizeHexColor(getAttributeLocal(sys, "lastClr"));
  }

  return "";
}

function resolveColorFromSolidFill(solidFillNode, context) {
  if (!solidFillNode || typeof solidFillNode !== "object") return "";

  const srgb = getFirstChild(solidFillNode, "srgbClr");
  if (srgb) {
    return normalizeHexColor(getAttributeLocal(srgb, "val"));
  }

  const sys = getFirstChild(solidFillNode, "sysClr");
  if (sys) {
    return normalizeHexColor(getAttributeLocal(sys, "lastClr"));
  }

  const scheme = getFirstChild(solidFillNode, "schemeClr");
  if (scheme) {
    const original = getAttributeLocal(scheme, "val");
    const mapped = mapSchemeName(
      original,
      context?.slideClrMapOverride,
      context?.masterClrMap,
    );
    return readThemeSchemeColor(context?.themeDoc, mapped);
  }

  return "";
}

function extractBackgroundColorFromCommonSlide(cSldNode, context) {
  if (!cSldNode || typeof cSldNode !== "object") return "";
  const bgNode = getFirstChild(cSldNode, "bg");
  if (!bgNode) return "";

  const bgPr = getFirstChild(bgNode, "bgPr");
  if (bgPr) {
    const solidFill = getFirstChild(bgPr, "solidFill");
    const resolved = resolveColorFromSolidFill(solidFill, context);
    if (resolved) return resolved;
  }

  const bgRef = getFirstChild(bgNode, "bgRef");
  if (bgRef) {
    const scheme = getFirstChild(bgRef, "schemeClr");
    if (scheme) {
      const original = getAttributeLocal(scheme, "val");
      const mapped = mapSchemeName(
        original,
        context?.slideClrMapOverride,
        context?.masterClrMap,
      );
      return readThemeSchemeColor(context?.themeDoc, mapped);
    }
  }

  return "";
}

async function resolveInheritedSlideBackgroundColor({
  zip,
  parser,
  slidePath,
  slideDoc,
  slideRels,
  warnings,
}) {
  const slideNode = findNodeByLocalName(slideDoc, "sld");
  const slideCSld = slideNode ? getFirstChild(slideNode, "cSld") : null;

  const slideClrMapOverrideNode = slideNode
    ? getDescendantsByLocalName(slideNode, "overrideClrMapping")[0] || null
    : null;
  const slideClrMapOverride = buildClrMapLookup(slideClrMapOverrideNode);

  const layoutRel = Array.from(slideRels.values()).find((entry) =>
    String(entry?.type || "").includes("/slideLayout"),
  );
  const layoutPath = layoutRel
    ? joinRelTarget(slidePath, layoutRel.target)
    : "";
  const layoutDoc = layoutPath
    ? await parseXmlFromZip(zip, layoutPath, parser)
    : null;
  const layoutNode = layoutDoc
    ? findNodeByLocalName(layoutDoc, "sldLayout")
    : null;
  const layoutCSld = layoutNode ? getFirstChild(layoutNode, "cSld") : null;

  let masterDoc;
  let masterNode;
  let masterCSld = null;
  let masterClrMap = {};
  let themeDoc = null;

  if (layoutPath) {
    const layoutRelsPath = joinRelTarget(
      layoutPath,
      `_rels/${path.posix.basename(layoutPath)}.rels`,
    );
    const layoutRels = await parseRelationships(zip, layoutRelsPath, parser);
    const masterRel = Array.from(layoutRels.values()).find((entry) =>
      String(entry?.type || "").includes("/slideMaster"),
    );

    if (masterRel) {
      const masterPath = joinRelTarget(layoutPath, masterRel.target);
      masterDoc = await parseXmlFromZip(zip, masterPath, parser);
      masterNode = masterDoc
        ? findNodeByLocalName(masterDoc, "sldMaster")
        : null;
      masterCSld = masterNode ? getFirstChild(masterNode, "cSld") : null;
      const clrMapNode = masterNode
        ? getFirstChild(masterNode, "clrMap")
        : null;
      masterClrMap = buildClrMapLookup(clrMapNode);

      const masterRelsPath = joinRelTarget(
        masterPath,
        `_rels/${path.posix.basename(masterPath)}.rels`,
      );
      const masterRels = await parseRelationships(zip, masterRelsPath, parser);
      const themeRel = Array.from(masterRels.values()).find((entry) =>
        String(entry?.type || "").includes("/theme"),
      );

      if (themeRel) {
        const themePath = joinRelTarget(masterPath, themeRel.target);
        themeDoc = await parseXmlFromZip(zip, themePath, parser);
      }
    }
  }

  const context = { slideClrMapOverride, masterClrMap, themeDoc };

  const fromSlide = extractBackgroundColorFromCommonSlide(slideCSld, context);
  if (fromSlide) return fromSlide;

  const fromLayout = extractBackgroundColorFromCommonSlide(layoutCSld, context);
  if (fromLayout) return fromLayout;

  const fromMaster = extractBackgroundColorFromCommonSlide(masterCSld, context);
  if (fromMaster) return fromMaster;

  if (!themeDoc && warnings) {
    warnings.push(`Tema nao encontrado para ${slidePath}.`);
  }

  return "";
}

export {
  normalizeHexColor,
  toFiniteNumber,
  extractNodeBounds,
  extractShapeSolidFillColor,
  extractShapeTextHighlightColor,
  extractShapeGeometryType,
  extractShapeLineColor,
  extractShapeLineWidthPx,
  DEFAULT_OFFICE_SCHEME_COLORS,
  readDefaultOfficeSchemeColor,
  extractShapeStyleRefColor,
  buildClrMapLookup,
  mapSchemeName,
  readThemeSchemeColor,
  resolveColorFromSolidFill,
  extractBackgroundColorFromCommonSlide,
  resolveInheritedSlideBackgroundColor,
};
