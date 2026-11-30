import { describe, expect, it } from "vitest";

import { parseBeamerToSlides } from "../parsers/formats/beamer/beamer-server-parser.js";
import { compileMarkdownToHtmlAsync } from "../parsers/formats/markdown/markdown-compiler.js";

/**
 * Regressão: o rodapé de referências aparecia como
 * `[Silva &amp;amp; Souza, 2024]` no slide. O `cite-resolver` já devolvia o
 * texto escapado e o bloco HTML do rodapé é compilado como markdown — os nós
 * de texto passam por `escapeHtml` de novo —, produzindo escape duplo.
 *
 * O contrato agora é: o builder devolve TEXTO CRU e o compilador escapa uma
 * única vez (o `sanitize-html` do fim do compilador neutraliza markup vindo
 * do `.bib`).
 */
describe("rodapé de referências do Beamer — escape único de HTML", () => {
  async function compileFirstSlide(tex, bibContent) {
    const [slide] = parseBeamerToSlides(tex, {
      filename: "rede.tex",
      bibContent,
    });
    return compileMarkdownToHtmlAsync(slide.content, undefined, {
      softBreaks: false,
    });
  }

  it("escapa o & uma única vez no rótulo e no corpo da referência", async () => {
    const tex = [
      "\\documentclass{beamer}",
      "\\usepackage[round]{natbib}",
      "\\bibliographystyle{plainnat}",
      "\\begin{document}",
      "\\begin{frame}{Rede}",
      "Veja \\citep{silva2024jatos}.",
      "\\end{frame}",
      "\\end{document}",
    ].join("\n");
    const bibContent = [
      "@article{silva2024jatos,",
      "  author = {Silva, Rafael M. and Souza, Taina A.},",
      "  title = {Pesquisa & desenvolvimento},",
      "  year = {2024}",
      "}",
    ].join("\n");

    const html = await compileFirstSlide(tex, bibContent);

    expect(html).toContain("slide-ref-bar");
    // Rótulo montado por formatInlineAuthors ("Silva & Souza").
    expect(html).toContain("[Silva &amp; Souza, 2024]");
    // Campo do .bib com `&` literal.
    expect(html).toContain("Pesquisa &amp; desenvolvimento");
    // Escape duplo era o sintoma visível no slide.
    expect(html).not.toContain("&amp;amp;");
  });

  it("neutraliza markup vindo do .bib em vez de injetá-lo no slide", async () => {
    const tex = [
      "\\documentclass{beamer}",
      "\\begin{document}",
      "\\begin{frame}{Rede}",
      "Veja \\cite{malicioso}.",
      "\\end{frame}",
      "\\end{document}",
    ].join("\n");
    const bibContent = [
      "@article{malicioso,",
      "  author = {Silva, Ana},",
      "  title = {<script>alert(1)</script> & <b>negrito</b>},",
      "  year = {2024}",
      "}",
    ].join("\n");

    const html = await compileFirstSlide(tex, bibContent);

    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("&amp;");
  });
});
