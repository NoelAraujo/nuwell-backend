// OMML text normalization: Unicode math glyphs to LaTeX-friendly text and
// final cleanup of assembled LaTeX. Pure string transformations, no XML.

// ─── Unicode math → LaTeX character normalization ─────────────────────────

/**
 * Normalizes Unicode math glyphs into latex-friendly text.
 *
 * Input: raw text extracted from OMML runs, potentially containing styled
 * Unicode latin letters, Greek symbols, and math operators.
 * Output: plain ASCII/LaTeX command text suitable for later OMML assembly.
 *
 * @param {string} text
 * @returns {string}
 */
function normalizeMathText(text) {
  const special = {
    "−": "-",
    "∑": "\\sum",
    "∏": "\\prod",
    "∫": "\\int",
    "∞": "\\infty",
    "≤": "\\leq",
    "≥": "\\geq",
    "≠": "\\neq",
    "≈": "\\approx",
    "±": "\\pm",
    "∓": "\\mp",
    "×": "\\times",
    "÷": "\\div",
    "·": "\\cdot",
    "∂": "\\partial",
    "∇": "\\nabla",
    "∆": "\\Delta",
    "∈": "\\in",
    "∉": "\\notin",
    "⊂": "\\subset",
    "⊃": "\\supset",
    "⊆": "\\subseteq",
    "⊇": "\\supseteq",
    "∪": "\\cup",
    "∩": "\\cap",
    "∀": "\\forall",
    "∃": "\\exists",
    "∄": "\\nexists",
    "∅": "\\emptyset",
    "→": "\\to",
    "←": "\\leftarrow",
    "↔": "\\leftrightarrow",
    "⇒": "\\Rightarrow",
    "⇐": "\\Leftarrow",
    "⇔": "\\Leftrightarrow",
    "∝": "\\propto",
    "∼": "\\sim",
    "≅": "\\cong",
    "≡": "\\equiv",
    "⊕": "\\oplus",
    "⊗": "\\otimes",
  };

  let out = "";
  for (const ch of [...String(text || "")]) {
    const cp = ch.codePointAt(0);
    if (cp >= 0x1d44e && cp <= 0x1d467) {
      out += String.fromCharCode("a".charCodeAt(0) + cp - 0x1d44e);
    } else if (cp >= 0x1d434 && cp <= 0x1d44d) {
      out += String.fromCharCode("A".charCodeAt(0) + cp - 0x1d434);
    } else if (cp >= 0x1d482 && cp <= 0x1d49b) {
      out += String.fromCharCode("a".charCodeAt(0) + cp - 0x1d482);
    } else if (cp >= 0x1d468 && cp <= 0x1d481) {
      out += String.fromCharCode("A".charCodeAt(0) + cp - 0x1d468);
    } else if (cp >= 0x1d6e2 && cp <= 0x1d6fa) {
      const greekUpper = [
        "\\Alpha",
        "\\Beta",
        "\\Gamma",
        "\\Delta",
        "\\Epsilon",
        "\\Zeta",
        "\\Eta",
        "\\Theta",
        "\\Iota",
        "\\Kappa",
        "\\Lambda",
        "\\Mu",
        "\\Nu",
        "\\Xi",
        "O",
        "\\Pi",
        "\\Rho",
        "\\varTheta",
        "\\Sigma",
        "\\Tau",
        "\\Upsilon",
        "\\Phi",
        "\\Chi",
        "\\Psi",
        "\\Omega",
      ];
      out += greekUpper[cp - 0x1d6e2] || ch;
    } else if (cp >= 0x1d6fc && cp <= 0x1d714) {
      const greekLower = [
        "\\alpha",
        "\\beta",
        "\\gamma",
        "\\delta",
        "\\varepsilon",
        "\\zeta",
        "\\eta",
        "\\theta",
        "\\iota",
        "\\kappa",
        "\\lambda",
        "\\mu",
        "\\nu",
        "\\xi",
        "o",
        "\\pi",
        "\\rho",
        "\\varsigma",
        "\\sigma",
        "\\tau",
        "\\upsilon",
        "\\varphi",
        "\\chi",
        "\\psi",
        "\\omega",
      ];
      out += greekLower[cp - 0x1d6fc] || ch;
    } else if (cp >= 0x1d6a8 && cp <= 0x1d6c0) {
      const greekUpper = [
        "\\Alpha",
        "\\Beta",
        "\\Gamma",
        "\\Delta",
        "\\Epsilon",
        "\\Zeta",
        "\\Eta",
        "\\Theta",
        "\\Iota",
        "\\Kappa",
        "\\Lambda",
        "\\Mu",
        "\\Nu",
        "\\Xi",
        "O",
        "\\Pi",
        "\\Rho",
        "\\varTheta",
        "\\Sigma",
        "\\Tau",
        "\\Upsilon",
        "\\Phi",
        "\\Chi",
        "\\Psi",
        "\\Omega",
      ];
      out += greekUpper[cp - 0x1d6a8] || ch;
    } else if (cp >= 0x1d6c2 && cp <= 0x1d6da) {
      const greekLower = [
        "\\alpha",
        "\\beta",
        "\\gamma",
        "\\delta",
        "\\varepsilon",
        "\\zeta",
        "\\eta",
        "\\theta",
        "\\iota",
        "\\kappa",
        "\\lambda",
        "\\mu",
        "\\nu",
        "\\xi",
        "o",
        "\\pi",
        "\\rho",
        "\\varsigma",
        "\\sigma",
        "\\tau",
        "\\upsilon",
        "\\varphi",
        "\\chi",
        "\\psi",
        "\\omega",
      ];
      out += greekLower[cp - 0x1d6c2] || ch;
    } else {
      out += special[ch] || ch;
    }
  }

  return out;
}

/**
 * Applies final cleanup rules to generated LaTeX snippets.
 *
 * Input: raw LaTeX-like text assembled from OMML nodes.
 * Output: normalized LaTeX with function names and Greek identifiers promoted
 * to commands and redundant operators/whitespace collapsed.
 *
 * @param {string} latex
 * @returns {string}
 */
function postProcessLatex(latex) {
  const funcs = [
    "arcsin",
    "arccos",
    "arctan",
    "sinh",
    "cosh",
    "tanh",
    "sin",
    "cos",
    "tan",
    "cot",
    "sec",
    "csc",
    "log",
    "ln",
    "exp",
    "lim",
    "max",
    "min",
    "sup",
    "inf",
    "det",
    "ker",
    "dim",
    "gcd",
  ];

  const greek = {
    alpha: "\\alpha",
    beta: "\\beta",
    gamma: "\\gamma",
    delta: "\\delta",
    epsilon: "\\epsilon",
    zeta: "\\zeta",
    eta: "\\eta",
    theta: "\\theta",
    iota: "\\iota",
    kappa: "\\kappa",
    lambda: "\\lambda",
    mu: "\\mu",
    nu: "\\nu",
    xi: "\\xi",
    pi: "\\pi",
    rho: "\\rho",
    sigma: "\\sigma",
    tau: "\\tau",
    upsilon: "\\upsilon",
    phi: "\\phi",
    chi: "\\chi",
    psi: "\\psi",
    omega: "\\omega",
    Gamma: "\\Gamma",
    Delta: "\\Delta",
    Theta: "\\Theta",
    Lambda: "\\Lambda",
    Xi: "\\Xi",
    Pi: "\\Pi",
    Sigma: "\\Sigma",
    Phi: "\\Phi",
    Psi: "\\Psi",
    Omega: "\\Omega",
  };

  let output = String(latex || "");
  funcs.forEach((fn) => {
    output = output.replace(new RegExp(`(?<!\\\\)\\b${fn}\\b`, "g"), `\\${fn}`);
  });

  Object.entries(greek).forEach(([name, command]) => {
    output = output.replace(new RegExp(`(?<!\\\\)\\b${name}\\b`, "g"), command);
  });

  output = output
    .replace(/\\([a-zA-Z]+)\(\)/g, "\\$1")
    .replace(/\+{2,}/g, "+")
    .replace(/-{2,}/g, "-")
    .replace(/=\+/g, "=")
    .replace(/\s{2,}/g, " ")
    .trim();

  return output.trim();
}

export { normalizeMathText, postProcessLatex };
