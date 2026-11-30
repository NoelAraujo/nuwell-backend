import { describe, expect, it } from "vitest";

import {
  _buildBeamerTocMarkdown,
  _extractBeamerOutline,
  _extractBeamerOutlineCommands,
  _extractLatexDocumentBody,
  _getBeamerOutlineContextAt,
  _normalizeOldStyleFrames,
  _stripNonTextFrontMatterContent,
  extractBeamerFrontMatter,
  parseBeamerToSlides,
} from "../parsers/formats/beamer/beamer-server-parser.js";

describe("Beamer server parser helpers", () => {
  it("strips non-text layout and media fragments from front matter content", () => {
    const cleaned = _stripNonTextFrontMatterContent(
      [
        "Universidade X",
        "\\hfill",
        "\\includegraphics[width=2cm]{logo.png}",
        "\\begin{minipage}{0.2\\textwidth}",
        "Conteudo visual",
        "\\end{minipage}",
        "\\begin{figure}",
        "\\centering",
        "\\includegraphics{marca.pdf}",
        "\\end{figure}",
        "Programa Y",
      ].join("\n"),
    );

    expect(cleaned).toContain("Universidade X");
    expect(cleaned).toContain("Programa Y");
    expect(cleaned).not.toContain("includegraphics");
    expect(cleaned).not.toContain("minipage");
    expect(cleaned).not.toContain("figure");
    expect(cleaned).not.toContain("\\hfill");
    expect(cleaned).not.toContain("\\centering");
  });

  it("extracts sanitized front matter without leaking figures into institute metadata", () => {
    const frontMatter = extractBeamerFrontMatter(
      [
        "\\title{Curso de Algebra}",
        "\\author{Prof. Ana Souza}",
        "\\institute{Universidade X \\hfill \\includegraphics{logo.png} \\begin{figure}\\centering\\includegraphics{marca.pdf}\\end{figure} Programa Y}",
        "\\date{2026}",
      ].join("\n"),
    );

    expect(frontMatter).toEqual({
      title: "Curso de Algebra",
      author: "Prof. Ana Souza",
      institute: "Universidade X Programa Y",
      date: "2026",
    });
  });

  it("normalizes old-style frame shorthand while preserving options and nested braces", () => {
    const normalized = _normalizeOldStyleFrames(
      [
        "Antes",
        "\\frame[fragile]{\\frametitle{Demo} Texto {interno}}",
        "Depois",
      ].join("\n"),
    );

    expect(normalized).toContain("\\begin{frame}[fragile]");
    expect(normalized).toContain("\\frametitle{Demo} Texto {interno}");
    expect(normalized).toContain("\\end{frame}");
    expect(normalized).toContain("Antes");
    expect(normalized).toContain("Depois");
  });

  it("extracts outline groups and creates a synthetic top-level section for leading subsections", () => {
    const outline = _extractBeamerOutline(
      [
        "\\subsection{Prévia}",
        "\\section{Introdução}",
        "\\subsection{Motivação}",
        "\\section{Métodos}",
        "\\subsection{Experimentos}",
      ].join("\n"),
    );

    expect(outline).toEqual([
      { title: "Tópicos", subsections: ["Prévia"] },
      { title: "Introdução", subsections: ["Motivação"] },
      { title: "Métodos", subsections: ["Experimentos"] },
    ]);
  });

  it("extracts outline commands with offsets and resolves the active context by source position", () => {
    const source = [
      "\\subsection{Prévia}",
      "Texto inicial",
      "\\section{Introdução}",
      "Mais texto",
      "\\subsection{Motivação}",
      "\\begin{frame}{Demo}",
      "Conteúdo",
      "\\end{frame}",
    ].join("\n");

    const commands = _extractBeamerOutlineCommands(source);

    expect(
      commands.map((command) => ({ type: command.type, title: command.title })),
    ).toEqual([
      { type: "subsection", title: "Prévia" },
      { type: "section", title: "Introdução" },
      { type: "subsection", title: "Motivação" },
    ]);
    expect(_getBeamerOutlineContextAt(commands, commands[0].index)).toEqual({
      section: "Tópicos",
      subsection: "Prévia",
    });
    expect(_getBeamerOutlineContextAt(commands, commands[1].index)).toEqual({
      section: "Introdução",
      subsection: "",
    });
    expect(
      _getBeamerOutlineContextAt(commands, source.indexOf("Conteúdo")),
    ).toEqual({
      section: "Introdução",
      subsection: "Motivação",
    });
  });

  it("builds canonical TOC markdown with normalized slugs", () => {
    const tocMarkdown = _buildBeamerTocMarkdown(
      [
        "\\section{Álgebra Linear}",
        "\\subsection{Vetores e Matrizes}",
        "\\section{Métodos Numéricos}",
      ].join("\n"),
    );

    expect(tocMarkdown).toBe(
      [
        "- [Álgebra Linear](/beamer-toc/section/algebra-linear)",
        "  - [Vetores e Matrizes](/beamer-toc/subsection/algebra-linear/vetores-e-matrizes)",
        "- [Métodos Numéricos](/beamer-toc/section/metodos-numericos)",
      ].join("\n"),
    );
  });

  it("parses standalone TikZ document by wrapping in a tikz block fallback slide", () => {
    const standaloneTikz = [
      "\\documentclass{standalone}",
      "\\usepackage{pgfplots}",
      "\\begin{document}",
      "\\begin{tikzpicture}",
      "  \\draw (0,0) -- (1,1);",
      "\\end{tikzpicture}",
      "\\end{document}",
    ].join("\n");

    const slides = parseBeamerToSlides(standaloneTikz, { filename: "New.tex" });
    expect(slides).toHaveLength(1);
    expect(slides[0].content).toContain("```tikz");
    expect(slides[0].content).toContain("\\begin{tikzpicture}");
    expect(slides[0].content).toContain("\\end{tikzpicture}");
    // The TikZ branch keeps the preamble on purpose — LaTeX needs it to compile.
    expect(slides[0].content).toContain("\\documentclass{standalone}");
    expect(slides[0].content).toContain("\\usepackage{pgfplots}");
  });

  it("drops the preamble from a frameless LaTeX document", () => {
    const article = [
      "\\documentclass{article}",
      "\\usepackage[utf8]{inputenc}",
      "\\usepackage{amsmath}",
      "",
      "\\begin{document}",
      "",
      "\\begin{equation*}",
      "x_1 + x_2 \\le 4",
      "\\end{equation*}",
      "",
      "\\end{document}",
    ].join("\n");

    const slides = parseBeamerToSlides(article, {
      filename: "Modelo_Teste.tex",
    });
    expect(slides).toHaveLength(1);

    // Without the preamble cut, cleanupBeamerText's generic \cmd{arg} rules
    // leak the package names as body text.
    expect(slides[0].content).not.toContain("article");
    expect(slides[0].content).not.toContain("[utf8]inputenc");
    expect(slides[0].content).not.toContain("amsmath");

    // The body survives.
    expect(slides[0].content).toContain("x_1 + x_2");
  });

  describe("extractLatexDocumentBody", () => {
    it("returns the source untouched when there is no document environment", () => {
      const fragment = "\\textbf{ola} mundo";
      expect(_extractLatexDocumentBody(fragment)).toBe(fragment);
    });

    it("keeps the source when the document body is empty", () => {
      const empty =
        "\\documentclass{article}\n\\begin{document}\n\\end{document}";
      expect(_extractLatexDocumentBody(empty)).toBe(empty);
    });

    it("takes everything after begin{document} when end{document} is missing", () => {
      const unterminated =
        "\\documentclass{article}\n\\begin{document}\nconteudo";
      expect(_extractLatexDocumentBody(unterminated).trim()).toBe("conteudo");
    });
  });
});

describe("Beamer frame titles documenting LaTeX syntax", () => {
  // Regression: `\begin{frame}{Título}` was read with a flat `[^{}\n]+` regex.
  // Titles that document LaTeX syntax embed escaped braces, so the regex failed
  // to match and the frame silently fell back to "<file> (Frame N)".
  // See exemplo_sintaxes_simplex.tex ("Sintaxe 2", "Sintaxe 3", "Sintaxe 4", "Sintaxe 6").
  function titleOf(frameHead) {
    const doc = [
      "\\documentclass{beamer}",
      "\\begin{document}",
      frameHead,
      "  \\small",
      "  corpo do slide",
      "\\end{frame}",
      "\\end{document}",
    ].join("\n");
    const { slides } = parseBeamerToSlides(doc, {
      filename: "exemplo.tex",
      returnDiagnostics: true,
    });
    return slides[0].title;
  }

  it("recovers a title containing \\textbackslash and escaped braces", () => {
    expect(
      titleOf(
        "\\begin{frame}{Sintaxe 2: Com \\textbackslash text\\{Max \\} e \\textbackslash text\\{sujeito a\\}}",
      ),
    ).toBe("Sintaxe 2: Com \\text{Max } e \\text{sujeito a}");
  });

  it("recovers a title mixing \\textbf, commas and escaped braces", () => {
    expect(
      titleOf(
        "\\begin{frame}{Sintaxe 6: Com \\textbackslash textbf\\{Max \\} e \\textbackslash text\\{sob as restrições:\\}}",
      ),
    ).toBe("Sintaxe 6: Com \\textbf{Max } e \\text{sob as restrições:}");
  });

  it("keeps the escaped operator name in the title", () => {
    expect(
      titleOf(
        "\\begin{frame}{Sintaxe 4: Com \\textbackslash text\\{Maximizar \\}, \\textbackslash text\\{s.t.\\} e operador \\textbackslash leq}",
      ),
    ).toBe("Sintaxe 4: Com \\text{Maximizar }, \\text{s.t.} e operador \\leq");
  });

  it("still handles plain titles and nested groups", () => {
    expect(titleOf("\\begin{frame}{Sintaxe 1: Padrão Atual}")).toBe(
      "Sintaxe 1: Padrão Atual",
    );
    expect(titleOf("\\begin{frame}{Título com {grupo} aninhado}")).toBe(
      "Título com grupo aninhado",
    );
  });

  it("does not swallow the slide body when the title brace is unclosed", () => {
    const doc = [
      "\\documentclass{beamer}",
      "\\begin{document}",
      "\\begin{frame}{Titulo sem fechamento",
      "  corpo do slide",
      "\\end{frame}",
      "\\end{document}",
    ].join("\n");
    const { slides } = parseBeamerToSlides(doc, {
      filename: "exemplo.tex",
      returnDiagnostics: true,
    });
    expect(slides[0].content).toContain("corpo do slide");
  });
});

describe("Beamer: seletores de estilo, escapes e colunas", () => {
  function bodyOfFrame(frameBody) {
    const doc = [
      "\\documentclass{beamer}",
      "\\begin{document}",
      "\\begin{frame}",
      frameBody,
      "\\end{frame}",
      "\\end{document}",
    ].join("\n");
    return parseBeamerToSlides(doc, { filename: "exemplo.tex" })[0].content;
  }

  it("não vaza \\usebeamerfont/\\usebeamercolor no corpo (capa montada à mão)", () => {
    // Sem a remoção explícita, `\usebeamercolor[fg]{title}` virava
    // "title[fg]title" e as regras genéricas de `\cmd{...}` transformavam os
    // argumentos em texto solto.
    const content = bodyOfFrame(
      [
        "\\begin{columns}[c]",
        "\\begin{column}{0.58\\linewidth}",
        "{\\usebeamerfont{title}\\usebeamercolor[fg]{title}\\bfseries",
        "Teoria dos Grafos e Emissões de CO\\textsubscript{2}\\par}",
        "\\end{column}",
        "\\end{columns}",
      ].join("\n"),
    );

    expect(content).toContain("Teoria dos Grafos e Emissões de CO2");
    expect(content).not.toContain("title[fg]title");
    expect(content).not.toContain("[fg]");
    expect(content).not.toContain("usebeamer");
  });

  it("preserva \\% no meio da frase mesmo quando a linha do item quebra", () => {
    // O corpo do frame passa por cleanupBeamerText mais de uma vez (o itemize
    // limpa o item e o cleanup final limpa o frame). Na segunda passada o `\%`
    // já virou `%` literal — tratá-lo como comentário comia "da malha: 555,1 t
    // de" e o slide perdia o texto.
    const content = bodyOfFrame(
      [
        "\\begin{itemize}",
        "  \\item respondem por \\textbf{50\\%} da malha: 555,1 t de",
        "        1.101,0 t.",
        "\\end{itemize}",
      ].join("\n"),
    );

    expect(content).toContain("**50%** da malha: 555,1 t de");
    expect(content).toContain("1.101,0 t.");
  });

  it("mantém as colunas lado a lado (md-columns) mesmo com matemática", () => {
    // A regra antiga degradava para blocos empilhados quando havia `$...$`
    // dentro das colunas, e a slide deixava de ocupar a largura toda.
    const content = bodyOfFrame(
      [
        "\\begin{columns}[T]",
        "\\begin{column}{0.45\\linewidth}",
        "\\includegraphics{img/x.png}",
        "\\end{column}",
        "\\begin{column}{0.55\\linewidth}",
        "Ciclo $C_{10}$ mais duas cordas.",
        "\\end{column}",
        "\\end{columns}",
      ].join("\n"),
    );

    expect(content).toContain('class="md-columns"');
    expect(content).toContain("$C_{10}$");
    // Duas células (.md-column) dentro da grade.
    expect(content.match(/class="md-column"/g)).toHaveLength(2);
  });
});
