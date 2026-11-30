// OMML ordered parser: helpers for fast-xml-parser preserveOrder trees and
// conversion of OMML nodes to LaTeX. Discovery of oMath entries lives here.

import { asArray, localName } from "./xml-utils.js";
import { emit as emitDiagnostic } from "../../shared/diagnostics.js";
import { normalizeMathText } from "./omml-text.js";

// ─── Ordered-format helpers (preserveOrder: true trees) ───────────────────

function oName(entry) {
  if (!entry || typeof entry !== "object") return "";
  for (const k of Object.keys(entry)) {
    if (k !== ":@" && k !== "#text") return k;
  }
  return "";
}
function oLocalName(entry) {
  const n = oName(entry);
  return n ? n.split(":").pop() : "";
}
function oChildren(entry) {
  const n = oName(entry);
  return n ? asArray(entry[n]) : [];
}
function oAttr(entry, attrLocalName) {
  const a = entry && entry[":@"];
  if (!a) return undefined;
  for (const [k, v] of Object.entries(a)) {
    if (!k.startsWith("@_")) continue;
    const raw = k.slice(2);
    if (localName(raw) === attrLocalName) return String(v ?? "");
  }
  return undefined;
}
function oFirstChild(entry, childLN) {
  return oChildren(entry).find((c) => oLocalName(c) === childLN) || null;
}
function oGetChildren(entry, childLN) {
  return oChildren(entry).filter((c) => oLocalName(c) === childLN);
}
function oFlattenText(entry) {
  if (!entry || typeof entry !== "object") return "";
  if (entry["#text"] !== undefined) return String(entry["#text"]);
  let out = "";
  for (const child of oChildren(entry)) out += oFlattenText(child);
  return out;
}

// ─── OMML ordered parser ───────────────────────────────────────────────────

function parseOmmlOrdered(entry, ctx) {
  if (!entry || typeof entry !== "object") return "";
  const tag = oLocalName(entry);

  const childrenLatex = () =>
    oChildren(entry)
      .map((c) => parseOmmlOrdered(c, ctx))
      .join("");

  switch (tag) {
    case "oMath":
    case "oMathPara":
    case "e":
    case "num":
    case "den":
    case "sub":
    case "sup":
    case "fName":
    case "lim":
    case "deg":
      return childrenLatex();

    case "r": {
      const t = oFirstChild(entry, "t");
      const text = t ? oFlattenText(t) : "";
      return normalizeMathText(text);
    }

    case "f": {
      const fPr = oFirstChild(entry, "fPr");
      const typeVal = oAttr(oFirstChild(fPr || entry, "type"), "val");
      const num = parseOmmlOrdered(oFirstChild(entry, "num"), ctx);
      const den = parseOmmlOrdered(oFirstChild(entry, "den"), ctx);
      if (typeVal === "noBar") return `\\binom{${num}}{${den}}`;
      if (typeVal === "skw") return `\\frac{${num}}{${den}}`;
      return `\\frac{${num}}{${den}}`;
    }

    case "sSup":
      return `{${parseOmmlOrdered(oFirstChild(entry, "e"), ctx)}}^{${parseOmmlOrdered(oFirstChild(entry, "sup"), ctx)}}`;

    case "sSub":
      return `{${parseOmmlOrdered(oFirstChild(entry, "e"), ctx)}}_{${parseOmmlOrdered(oFirstChild(entry, "sub"), ctx)}}`;

    case "sSubSup":
      return `{${parseOmmlOrdered(oFirstChild(entry, "e"), ctx)}}_{${parseOmmlOrdered(oFirstChild(entry, "sub"), ctx)}}^{${parseOmmlOrdered(oFirstChild(entry, "sup"), ctx)}}`;

    case "sPre":
      return `{ }_{${parseOmmlOrdered(oFirstChild(entry, "sub"), ctx)}}^{${parseOmmlOrdered(oFirstChild(entry, "sup"), ctx)}}${parseOmmlOrdered(oFirstChild(entry, "e"), ctx)}`;

    case "nary": {
      const pr = oFirstChild(entry, "naryPr");
      const chr = oAttr(oFirstChild(pr || entry, "chr"), "val") || "∑";
      const map = {
        "∑": "\\sum",
        "∏": "\\prod",
        "∫": "\\int",
        "∬": "\\iint",
        "∭": "\\iiint",
        "∮": "\\oint",
        "⋃": "\\bigcup",
        "⋂": "\\bigcap",
      };
      const sym = map[chr] || normalizeMathText(chr) || "\\sum";
      const sub = parseOmmlOrdered(oFirstChild(entry, "sub"), ctx);
      const sup = parseOmmlOrdered(oFirstChild(entry, "sup"), ctx);
      const body = parseOmmlOrdered(oFirstChild(entry, "e"), ctx);
      return `${sym}${sub ? `_{${sub}}` : ""}${sup ? `^{${sup}}` : ""}${body}`;
    }

    case "d": {
      const pr = oFirstChild(entry, "dPr");
      const begChrNode = oFirstChild(pr || entry, "begChr");
      const endChrNode = oFirstChild(pr || entry, "endChr");
      const begChar = begChrNode ? (oAttr(begChrNode, "val") ?? "(") : "(";
      const endChar = endChrNode ? (oAttr(endChrNode, "val") ?? ")") : ")";
      const eNodes = oGetChildren(entry, "e");

      if (begChar === "(" && endChar === ")" && eNodes.length === 1) {
        const fNode = oFirstChild(eNodes[0], "f");
        const fPr = oFirstChild(fNode || entry, "fPr");
        const typeVal = oAttr(oFirstChild(fPr || entry, "type"), "val");
        if (fNode && typeVal === "noBar") {
          const num = parseOmmlOrdered(oFirstChild(fNode, "num"), ctx);
          const den = parseOmmlOrdered(oFirstChild(fNode, "den"), ctx);
          return `\\binom{${num}}{${den}}`;
        }
      }

      const delimMap = {
        "(": "(",
        ")": ")",
        "[": "[",
        "]": "]",
        "{": "\\{",
        "}": "\\}",
        "|": "|",
        "‖": "\\|",
        "⌈": "\\lceil",
        "⌉": "\\rceil",
        "⌊": "\\lfloor",
        "⌋": "\\rfloor",
        "": ".",
      };
      const lb = delimMap[begChar] !== undefined ? delimMap[begChar] : begChar;
      const rb = delimMap[endChar] !== undefined ? delimMap[endChar] : endChar;
      const inner = eNodes.map((c) => parseOmmlOrdered(c, ctx)).join(", ");
      return `\\left${lb}${inner}\\right${rb}`;
    }

    case "rad": {
      const radPr = oFirstChild(entry, "radPr");
      const degHide = oAttr(oFirstChild(radPr || entry, "degHide"), "val");
      const deg = parseOmmlOrdered(oFirstChild(entry, "deg"), ctx);
      const body = parseOmmlOrdered(oFirstChild(entry, "e"), ctx);
      if (degHide === "1" || degHide === "on" || !deg) return `\\sqrt{${body}}`;
      return `\\sqrt[${deg}]{${body}}`;
    }

    case "func":
      return `${parseOmmlOrdered(oFirstChild(entry, "fName"), ctx)}{${parseOmmlOrdered(oFirstChild(entry, "e"), ctx)}}`;

    case "limLow":
      return `${parseOmmlOrdered(oFirstChild(entry, "e"), ctx)}_{${parseOmmlOrdered(oFirstChild(entry, "lim"), ctx)}}`;

    case "limUpp":
      return `${parseOmmlOrdered(oFirstChild(entry, "e"), ctx)}^{${parseOmmlOrdered(oFirstChild(entry, "lim"), ctx)}}`;

    case "acc": {
      const accPr = oFirstChild(entry, "accPr");
      const chr = oAttr(oFirstChild(accPr || entry, "chr"), "val") || "^";
      const e = parseOmmlOrdered(oFirstChild(entry, "e"), ctx);
      const accMap = {
        "^": "\\hat",
        "\u0302": "\\hat",
        "\u0303": "\\tilde",
        "\u0304": "\\bar",
        "\u20D7": "\\vec",
        "\u0307": "\\dot",
        "\u0308": "\\ddot",
        "\u20DB": "\\dddot",
        "\u0306": "\\breve",
        "\u030C": "\\check",
      };
      return `${accMap[chr] || "\\hat"}{${e}}`;
    }

    case "groupChr": {
      const gPr = oFirstChild(entry, "groupChrPr");
      const chr = oAttr(oFirstChild(gPr || entry, "chr"), "val") || "";
      const pos = oAttr(oFirstChild(gPr || entry, "pos"), "val") || "bot";
      const e = parseOmmlOrdered(oFirstChild(entry, "e"), ctx);
      if (chr === "⏞" || (pos === "top" && chr === ""))
        return `\\overbrace{${e}}`;
      if (chr === "⏟" || (pos === "bot" && chr === ""))
        return `\\underbrace{${e}}`;
      return e;
    }

    case "bar": {
      const top =
        oAttr(
          oFirstChild(oFirstChild(entry, "barPr") || entry, "pos"),
          "val",
        ) === "top";
      const e = parseOmmlOrdered(oFirstChild(entry, "e"), ctx);
      return top ? `\\overline{${e}}` : `\\underline{${e}}`;
    }

    case "borderBox":
      return `\\boxed{${parseOmmlOrdered(oFirstChild(entry, "e"), ctx)}}`;
    case "box":
      return parseOmmlOrdered(oFirstChild(entry, "e"), ctx);
    case "phant":
      return `\\phantom{${parseOmmlOrdered(oFirstChild(entry, "e"), ctx)}}`;

    case "m": {
      const rows = oGetChildren(entry, "mr").map((row) =>
        oGetChildren(row, "e")
          .map((c) => parseOmmlOrdered(c, ctx))
          .join(" & "),
      );
      return `\\begin{matrix}${rows.join(" \\\\ ")}\\end{matrix}`;
    }

    case "eqArr": {
      const lines = oGetChildren(entry, "e").map((c) =>
        parseOmmlOrdered(c, ctx),
      );
      return `\\begin{aligned}${lines.join(" \\\\ ")}\\end{aligned}`;
    }

    case "rPr":
    case "ctrlPr":
    case "sSupPr":
    case "sSubPr":
    case "sSubSupPr":
    case "sPrePr":
    case "naryPr":
    case "dPr":
    case "fPr":
    case "radPr":
    case "funcPr":
    case "accPr":
    case "groupChrPr":
    case "barPr":
    case "boxPr":
    case "borderBoxPr":
    case "phantPr":
    case "mPr":
    case "eqArrPr":
    case "limLowPr":
    case "limUppPr":
      return "";

    default:
      if (
        ctx &&
        tag &&
        !tag.startsWith("?") &&
        tag !== "#text" &&
        tag !== ":@"
      ) {
        emitDiagnostic(ctx, {
          code: "E_OMML_UNSUPPORTED_TAG",
          severity: "warning",
          message: `Element '${tag}' rendered as plain text`,
          hint: `Element '${tag}' rendered as plain text`,
        });
      }
      return childrenLatex();
  }
}

function findOmathEntries(entries, results) {
  if (!Array.isArray(entries)) return;
  for (const entry of entries) {
    const ln = oLocalName(entry);
    if (ln === "oMath") {
      results.push(entry);
    }
    if (ln !== "oMath") {
      const children = oChildren(entry);
      if (children.length) findOmathEntries(children, results);
    }
  }
}

export {
  oLocalName,
  oChildren,
  oAttr,
  oGetChildren,
  parseOmmlOrdered,
  findOmathEntries,
};
