// Conversão MathML → LaTeX para fórmulas embutidas em ODP.
//
// No Impress, fórmulas são objetos embutidos (`draw:object xlink:href="Object
// 1"`); o arquivo `Object 1/content.xml` contém um `math:math` (MathML).
// Como os slides do NuWell são markdown com math via KaTeX, convertemos um
// subconjunto pragmático do MathML para LaTeX inline (display math `$$...$$`
// é montado pelo caller).
//
// IMPORTANTE: o MathML é parseado com `preserveOrder: true`. No modo objeto,
// o fast-xml-parser embaralha a ordem de tags repetidas no mesmo nível
// (ex.: `<math:mo>+</math:mo>...<math:mo>=</math:mo>`), o que invalida a
// ordem dos operadores — inaceitável para fórmulas. Com preserveOrder cada
// elemento é um entry `{ tagName: [filhos] }` numa lista em ordem de
// documento, e `":@"` guarda os atributos.
import { XMLParser } from "fast-xml-parser";
import { localName } from "../pptx/xml-utils.js";
import { normalizeMathText } from "../pptx/omml-parser.js";

const ORDERED_XML_OPTIONS = {
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  trimValues: false,
  parseTagValue: false,
  parseAttributeValue: false,
  processEntities: true,
  htmlEntities: true,
};

const ORDERED_PARSER = new XMLParser(ORDERED_XML_OPTIONS);

/** Substitui caracteres reservados do LaTeX dentro de \text{} / \mathrm{}. */
function escapeLatexText(text) {
  return String(text || "").replace(/([#$%&_{}])/g, "\\$1");
}

/** Operadores e símbolos MathML (token `mo`) → LaTeX. */
const OPERATOR_LATEX = {
  "+": "+",
  "−": "-",
  "-": "-",
  "–": "-",
  "×": "\\times",
  "⋅": "\\cdot",
  "·": "\\cdot",
  "÷": "\\div",
  "=": "=",
  "≠": "\\neq",
  "≈": "\\approx",
  "≃": "\\simeq",
  "≅": "\\cong",
  "≡": "\\equiv",
  "∝": "\\propto",
  "∼": "\\sim",
  "±": "\\pm",
  "∓": "\\mp",
  "<": "<",
  ">": ">",
  "≤": "\\leq",
  "≥": "\\geq",
  "≺": "\\prec",
  "≻": "\\succ",
  "∧": "\\land",
  "∨": "\\lor",
  "¬": "\\neg",
  "⊕": "\\oplus",
  "⊗": "\\otimes",
  "⊖": "\\ominus",
  "⊘": "\\oslash",
  "⊙": "\\odot",
  "∗": "\\ast",
  "∘": "\\circ",
  "√": "\\sqrt",
  "∫": "\\int",
  "∮": "\\oint",
  "∑": "\\sum",
  "∏": "\\prod",
  "∞": "\\infty",
  "∂": "\\partial",
  "∇": "\\nabla",
  "∈": "\\in",
  "∉": "\\notin",
  "∋": "\\ni",
  "⊂": "\\subset",
  "⊃": "\\supset",
  "⊆": "\\subseteq",
  "⊇": "\\supseteq",
  "∪": "\\cup",
  "∩": "\\cap",
  "∅": "\\emptyset",
  "∀": "\\forall",
  "∃": "\\exists",
  "∄": "\\nexists",
  "→": "\\to",
  "←": "\\leftarrow",
  "↔": "\\leftrightarrow",
  "⇒": "\\Rightarrow",
  "⇐": "\\Leftarrow",
  "⇔": "\\Leftrightarrow",
  "∠": "\\angle",
  "⊥": "\\perp",
  "∥": "\\|",
  "‖": "\\|",
  "′": "'",
  "″": "''",
  "°": "^{\\circ}",
  "…": "\\dots",
  "⋯": "\\cdots",
  ",": ",",
  ";": ";",
  ":": ":",
  "!": "!",
  "?": "?",
  "(": "(",
  ")": ")",
  "[": "[",
  "]": "]",
  "{": "\\{",
  "}": "\\}",
  "|": "|",
  "/": "/",
};

/** Operadores invisíveis (U+2061..U+2064 e espaços de largura zero). */
const INVISIBLE_OPERATOR_PATTERN =
  /^[\u2061\u2062\u2063\u2064\u200b\u2060\ufeff]+$/;

/**
 * Entidades nomeadas que o fast-xml-parser não decodifica (htmlEntities é
 * limitado) e que aparecem em MathML do LibreOffice. Chaves em minúsculas.
 */
const MATH_ENTITIES = {
  "&invisibletimes;": "",
  "&it;": "",
  "&invisiblecomma;": "",
  "&ic;": "",
  "&applyfunction;": "",
  "&af;": "",
  "&minus;": "−",
  "&plus;": "+",
  "&times;": "×",
  "&div;": "÷",
  "&middot;": "·",
  "&sdot;": "·",
  "&lowast;": "∗",
  "&compfn;": "∘",
  "&plusmn;": "±",
  "&le;": "≤",
  "&geq;": "≥",
  "&ge;": "≥",
  "&ne;": "≠",
  "&equals;": "=",
  "&asymp;": "≈",
  "&ap;": "≈",
  "&cong;": "≅",
  "&sim;": "∼",
  "&equiv;": "≡",
  "&infin;": "∞",
  "&prop;": "∝",
  "&perp;": "⊥",
  "&ang;": "∠",
  "&and;": "∧",
  "&or;": "∨",
  "&not;": "¬",
  "&cap;": "∩",
  "&cup;": "∪",
  "&sub;": "⊂",
  "&sup;": "⊃",
  "&sube;": "⊆",
  "&supe;": "⊇",
  "&nsub;": "⊄",
  "&isin;": "∈",
  "&notin;": "∉",
  "&ni;": "∋",
  "&forall;": "∀",
  "&exist;": "∃",
  "&nexist;": "∄",
  "&empty;": "∅",
  "&sum;": "∑",
  "&prod;": "∏",
  "&int;": "∫",
  "&oint;": "∮",
  "&part;": "∂",
  "&nabla;": "∇",
  "&radic;": "√",
  "&prime;": "′",
  "&Prime;": "″",
  "&deg;": "°",
  "&hellip;": "…",
  "&lt;": "<",
  "&gt;": ">",
  "&larr;": "←",
  "&rarr;": "→",
  "&harr;": "↔",
  "&lArr;": "⇐",
  "&rArr;": "⇒",
  "&hArr;": "⇔",
};

/** Letras gregas básicas (U+03B1..U+03C9 e maiúsculas comuns) → LaTeX. */
const GREEK_LATEX = {
  α: "\\alpha",
  β: "\\beta",
  γ: "\\gamma",
  δ: "\\delta",
  ε: "\\varepsilon",
  ζ: "\\zeta",
  η: "\\eta",
  θ: "\\theta",
  ι: "\\iota",
  κ: "\\kappa",
  λ: "\\lambda",
  μ: "\\mu",
  ν: "\\nu",
  ξ: "\\xi",
  π: "\\pi",
  ρ: "\\rho",
  σ: "\\sigma",
  τ: "\\tau",
  υ: "\\upsilon",
  φ: "\\varphi",
  χ: "\\chi",
  ψ: "\\psi",
  ω: "\\omega",
  Γ: "\\Gamma",
  Δ: "\\Delta",
  Θ: "\\Theta",
  Λ: "\\Lambda",
  Ξ: "\\Xi",
  Π: "\\Pi",
  Σ: "\\Sigma",
  Φ: "\\Phi",
  Ψ: "\\Psi",
  Ω: "\\Omega",
};

/**
 * Tag local de um entry preserveOrder (ex.: "math:mi" → "mi").
 *
 * @param {object} entry
 * @returns {string}
 */
function elementTag(entry) {
  if (!entry || typeof entry !== "object") return "";
  for (const key of Object.keys(entry)) {
    if (key === ":@" || key === "#text") continue;
    return localName(key);
  }
  return "";
}

/**
 * Filhos de um entry preserveOrder (array de entries, em ordem).
 *
 * @param {object} entry
 * @returns {object[]}
 */
function elementChildren(entry) {
  if (!entry || typeof entry !== "object") return [];
  for (const [key, value] of Object.entries(entry)) {
    if (key === ":@" || key === "#text") continue;
    return Array.isArray(value) ? value : [];
  }
  return [];
}

/**
 * Texto de um token MathML (entries `#text` concatenados).
 *
 * @param {object} entry
 * @returns {string}
 */
function textOf(entry) {
  let out = "";
  for (const child of elementChildren(entry)) {
    if (
      child &&
      typeof child === "object" &&
      Object.prototype.hasOwnProperty.call(child, "#text") &&
      typeof child["#text"] === "string"
    ) {
      out += child["#text"];
    }
  }
  return out;
}

/**
 * Atributo de um entry preserveOrder pelo prefixo exato.
 *
 * @param {object} entry
 * @param {string} prefix
 * @param {string} name
 * @returns {string}
 */
function attrOf(entry, prefix, name) {
  const attrs = entry?.[":@"];
  if (!attrs || typeof attrs !== "object") return "";
  return String(attrs[`@_${prefix}:${name}`] ?? "");
}

/** Funções nomeadas comuns → \sin, \log, ... */
const KNOWN_FUNCTIONS = new Set([
  "sin",
  "cos",
  "tan",
  "cot",
  "sec",
  "csc",
  "sinh",
  "cosh",
  "tanh",
  "coth",
  "sech",
  "csch",
  "arcsin",
  "arccos",
  "arctan",
  "log",
  "ln",
  "exp",
  "lim",
  "min",
  "max",
  "det",
  "gcd",
  "inf",
  "sup",
  "arg",
  "dim",
  "mod",
  "ker",
  "deg",
]);

function convertMi(text) {
  let raw = String(text || "").trim();
  if (!raw) return "";
  // Letras gregas diretas (U+03B1...) → comandos LaTeX.
  raw = raw.replace(/[α-ωΑ-Ω]/g, (ch) => GREEK_LATEX[ch] || ch);
  raw = normalizeMathText(raw);
  if (!raw) return "";
  if (/^[a-zA-Z]$/.test(raw)) return raw;
  if (raw.startsWith("\\")) return withCommandSpace(raw); // \alpha, \beta, ...
  if (KNOWN_FUNCTIONS.has(raw.toLowerCase())) {
    return withCommandSpace(`\\${raw.toLowerCase()}`);
  }
  return `\\mathrm{${escapeLatexText(raw)}}`;
}

function convertMn(text) {
  return normalizeMathText(String(text || "").trim());
}

function convertMo(text) {
  let raw = String(text || "").trim();
  if (!raw) return "";

  // Entidades nomeadas não decodificadas pelo parser (ex.: &InvisibleTimes;).
  const lower = raw.toLowerCase();
  if (Object.prototype.hasOwnProperty.call(MATH_ENTITIES, lower)) {
    const mapped = MATH_ENTITIES[lower];
    if (!mapped) return ""; // operador invisível (InvisibleTimes etc.)
    raw = mapped;
  }
  raw = raw.normalize("NFKC");
  if (!raw || INVISIBLE_OPERATOR_PATTERN.test(raw)) return "";

  const known = OPERATOR_LATEX[raw];
  if (known !== undefined) return withCommandSpace(known);

  const mapped = normalizeMathText(raw).trim();
  if (mapped && mapped !== raw) {
    return mapped === " " ? "" : withCommandSpace(mapped);
  }

  // Entidade desconhecida restante: descarta (é metadado, não símbolo).
  if (/^&[a-zA-Z0-9]+;$/.test(raw)) return "";

  return escapeLatexText(raw);
}

/** Adiciona espaço após comandos LaTeX (\cdotb → \cdot b). */
function withCommandSpace(latex) {
  const out = String(latex || "");
  if (out.startsWith("\\") && !out.endsWith(" ")) return `${out} `;
  return out;
}

function convertMspace(entry) {
  const width = String(
    attrOf(entry, "", "width") || attrOf(entry, "math", "width") || "",
  ).trim();
  const match = width.match(/^([\d.]+)\s*(em|ex|pt|px)?$/i);
  if (!match) return "";
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0) return "";
  if ((match[2] || "em").toLowerCase() !== "em") return "\\,";
  if (value < 0.25) return "\\,";
  if (value < 0.6) return "\\;";
  return "\\quad";
}

/**
 * Converte um entry MathML (preserveOrder) em LaTeX.
 *
 * @param {object} entry Entry preserveOrder (ex.: `{ "math:mrow": [...] }`)
 * @param {string} [tag] Tag local do entry
 * @returns {string}
 */
function convertMathNode(entry, tag = "") {
  if (!entry || typeof entry !== "object") return "";
  const currentTag = tag || elementTag(entry);
  const children = elementChildren(entry);

  switch (currentTag) {
    case "math":
    case "semantics":
    case "mstyle":
    case "mpadded":
    case "merror":
    case "menclose": {
      for (const child of children) {
        const childTag = elementTag(child);
        if (childTag === "annotation" || childTag === "xml") continue;
        const converted = convertMathNode(child, childTag);
        if (converted) return converted;
      }
      return "";
    }

    case "mrow":
      return children
        .map((child) => convertMathNode(child, elementTag(child)))
        .join("");

    case "mi":
      return convertMi(textOf(entry));

    case "mn":
      return convertMn(textOf(entry));

    case "mo":
      return convertMo(textOf(entry));

    case "mtext":
      return `\\text{${escapeLatexText(textOf(entry))}}`;

    case "mspace":
      return convertMspace(entry);

    case "mphantom":
      return `\\phantom{${children
        .map((child) => convertMathNode(child, elementTag(child)))
        .join("")}}`;

    case "mfrac": {
      const numEntry = children.find((child) => elementTag(child) !== "mspace");
      const num = numEntry
        ? convertMathNode(numEntry, elementTag(numEntry))
        : "";
      const den = children[children.length - 1]
        ? convertMathNode(
            children[children.length - 1],
            elementTag(children[children.length - 1]),
          )
        : "";
      return num && den ? `\\frac{${num}}{${den}}` : "";
    }

    case "msqrt":
      return `\\sqrt{${children
        .map((child) => convertMathNode(child, elementTag(child)))
        .join("")}}`;

    case "mroot": {
      if (children.length < 2) return "";
      const base = convertMathNode(children[0], elementTag(children[0]));
      const index = convertMathNode(children[1], elementTag(children[1]));
      return base && index ? `\\sqrt[${index}]{${base}}` : "";
    }

    case "msub": {
      if (children.length < 2) return "";
      const base = convertMathNode(children[0], elementTag(children[0]));
      const sub = convertMathNode(children[1], elementTag(children[1]));
      return base ? `{${base}}_{${sub}}` : "";
    }

    case "msup": {
      if (children.length < 2) return "";
      const base = convertMathNode(children[0], elementTag(children[0]));
      const sup = convertMathNode(children[1], elementTag(children[1]));
      return base ? `{${base}}^{${sup}}` : "";
    }

    case "msubsup": {
      if (children.length < 3) return "";
      const base = convertMathNode(children[0], elementTag(children[0]));
      const sub = convertMathNode(children[1], elementTag(children[1]));
      const sup = convertMathNode(children[2], elementTag(children[2]));
      return base ? `{${base}}_{${sub}}^{${sup}}` : "";
    }

    case "munder": {
      if (children.length < 2) return "";
      const base = convertMathNode(children[0], elementTag(children[0]));
      const under = convertMathNode(children[1], elementTag(children[1]));
      return base ? `\\underset{${under}}{${base}}` : "";
    }

    case "mover": {
      if (children.length < 2) return "";
      const base = convertMathNode(children[0], elementTag(children[0]));
      const over = convertMathNode(children[1], elementTag(children[1]));
      return base ? `\\overset{${over}}{${base}}` : "";
    }

    case "munderover": {
      if (children.length < 3) return "";
      const base = convertMathNode(children[0], elementTag(children[0]));
      const under = convertMathNode(children[1], elementTag(children[1]));
      const over = convertMathNode(children[2], elementTag(children[2]));
      return base ? `\\overset{${over}}{\\underset{${under}}{${base}}}` : "";
    }

    case "mfenced": {
      const open = attrOf(entry, "", "open") || "(";
      const close = attrOf(entry, "", "close") || ")";
      const separators = attrOf(entry, "", "separators") || ",";
      const sep = separators.length ? separators[0] : "";
      const inner = children
        .map((child) => convertMathNode(child, elementTag(child)))
        // Exclui separadores explícitos (ex.: <mo>,</mo>) para não duplicar.
        .filter((out) => Boolean(out) && out.trim() !== ",")
        .join(sep);
      return inner ? `\\left${open}${inner}\\right${close}` : "";
    }

    case "mtable": {
      const rows = [];
      for (const child of children) {
        if (elementTag(child) !== "tr") continue;
        const cells = elementChildren(child);
        rows.push(
          cells
            .map((cell) => convertMathNode(cell, elementTag(cell)))
            .join(" & "),
        );
      }
      if (!rows.length) return "";
      return `\\begin{matrix}${rows.join(" \\\\ ")} \\end{matrix}`;
    }

    case "mtr":
      return children
        .map((child) => convertMathNode(child, elementTag(child)))
        .join(" & ");

    case "mtd":
      return children
        .map((child) => convertMathNode(child, elementTag(child)))
        .join("");

    case "maction": {
      const selectionRaw = String(
        attrOf(entry, "", "selection") ||
          attrOf(entry, "math", "selection") ||
          "1",
      ).trim();
      const selection = Math.max(1, Number(selectionRaw) || 1);
      const chosen = children[selection - 1] || children[0];
      return chosen ? convertMathNode(chosen, elementTag(chosen)) : "";
    }

    case "annotation":
    case "xml":
    case "mglyph":
      return "";

    default:
      // Nós desconhecidos: concatena filhos (fail-safe).
      return children
        .map((child) => convertMathNode(child, elementTag(child)))
        .join("");
  }
}

/**
 * Converte o XML de um objeto de fórmula ODP (que contém `math:math`) em
 * LaTeX.
 *
 * @param {string} xmlText Conteúdo de `Object N/content.xml`
 * @returns {string} LaTeX (sem delimitadores $$) ou string vazia
 */
function latexFromMathMlXml(xmlText) {
  if (!String(xmlText || "").trim()) return "";
  const doc = ORDERED_PARSER.parse(xmlText);
  const entries = Array.isArray(doc) ? doc : [doc];
  const mathEntry = entries.find((entry) => elementTag(entry) === "math");
  if (!mathEntry) return "";
  return convertMathNode(mathEntry, "math").replace(/\s+/g, " ").trim();
}

export { latexFromMathMlXml, convertMathNode };
