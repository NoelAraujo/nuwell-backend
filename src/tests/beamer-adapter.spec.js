import { describe, expect, it } from "vitest";

import { beamerAdapter } from "../parsers/formats/beamer/beamer-adapter.js";
import { parseBeamerToSlides } from "../parsers/formats/beamer/beamer-server-parser.js";

// ── Sample fixtures ────────────────────────────────────────────────────────

const TEX_MATH = `
\\documentclass{beamer}
\\begin{document}

\\begin{frame}{Física Clássica}
Seja $E = mc^2$ a equação mais famosa.

\\[
  F = ma
\\]

\\begin{equation}
  \\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}
\\end{equation}
\\end{frame}

\\end{document}
`.trim();

const TEX_CODE = `
\\documentclass{beamer}
\\begin{document}

\\begin{frame}{Algoritmo}
\\begin{lstlisting}[language=Python]
x = 1 + 1
print(x)
\\end{lstlisting}
\\end{frame}

\\end{document}
`.trim();

const TEX_TIKZ = `
\\documentclass{beamer}
\\begin{document}

\\begin{frame}{Diagrama}
\\begin{tikzpicture}
  \\draw (0,0) -- (1,1);
\\end{tikzpicture}
\\end{frame}

\\end{document}
`.trim();

const TEX_FRONTMATTER = `
\\documentclass{beamer}
\\title{Mecânica Quântica}
\\author{Prof. Maria Silva}
\\institute{UFMG}
\\date{2026}
\\begin{document}

\\section{Introdução}

\\begin{frame}{Postulados}
Todo sistema quântico é descrito por um vetor de estado.
\\end{frame}

\\subsection{Histórico}

\\begin{frame}{Breve histórico}
Planck, Einstein, Bohr.
\\end{frame}

\\end{document}
`.trim();

const TEX_BLOCKS = `
\\documentclass{beamer}
\\begin{document}

\\begin{frame}{Tipos de bloco}
\\begin{block}{Definição}
Conceito principal aqui.
\\end{block}

\\begin{alertblock}{Atenção}
Isso é importante!
\\end{alertblock}

\\begin{exampleblock}{Exemplo}
Um exemplo prático.
\\end{exampleblock}
\\end{frame}

\\end{document}
`.trim();

const TEX_FIGURES_AND_CITATIONS = `
\\documentclass{beamer}
\\begin{document}

\\begin{frame}{Terra com citacao no texto}
A imagem do Terra usada neste slide aparece na Figure 1.

\\begin{figure}
\\centering
\\includegraphics[width=0.62\\textwidth]{terra.jpg}
\\caption{Desenho do Terra usado como exemplo (\\cite{terraImage}).}
\\label{fig:terra}
{\\footnotesize Fonte: \\cite{terraImage}}
\\end{figure}
\\end{frame}

\\begin{frame}{Referencias}
\\footnotesize
\\bibliographystyle{unsrt}
\\bibliography{referencias}
\\end{frame}

\\end{document}
`.trim();

const BIB_REFERENCES = `
@misc{terraImage,
  author       = {{NASA}},
  title        = {Terra vista do espaco},
  year         = {2012},
  howpublished = {NASA ID PIA18033},
}
`.trim();

/**
 * Returns true if `text` contains any unreplaced @@ token placeholder,
 * e.g. @@MATH_0@@, @@TIKZ_1@@, @@LSTCODE_2@@, @@HTMLBLOCK_0@@.
 */
const TOKEN_RE = /@@[A-Z][A-Z0-9_]*_\d+@@/;

function hasTokenLeak(text) {
  return TOKEN_RE.test(String(text || ""));
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe("beamerAdapter — Phase C: token placeholder cleanup", () => {
  const file = {
    originalName: "aula.tex",
    extension: "tex",
    mimeType: "application/x-latex",
  };

  it("probe returns true for .tex files", async () => {
    expect(await beamerAdapter.probe({ file })).toBe(true);
  });

  it("emits no @@ token markers in math-heavy slide content", async () => {
    const ingestion = await beamerAdapter.ingest({
      buffer: Buffer.from(TEX_MATH),
    });
    const parsed = await beamerAdapter.parse({ ingestion });
    const normalized = await beamerAdapter.normalize({ parsed, file });

    expect(normalized.slides.length).toBeGreaterThan(0);
    expect(normalized.slides.every((slide) => slide.type === "markdown")).toBe(
      true,
    );

    for (const slide of normalized.slides) {
      expect(hasTokenLeak(slide.content)).toBe(false);
    }

    // Math must survive in KaTeX-compatible form (not stripped)
    const content = normalized.slides[0].content;
    expect(content).toMatch(/\$.*E\s*=\s*mc\^2.*\$/); // inline math preserved
    expect(content).toContain("$$"); // display math preserved
  });

  it("emits canonical beamer markdown for headings, emphasis and code fences", async () => {
    const tex = `
\\documentclass{beamer}
\\begin{document}
\\begin{frame}{Simplex}
\\textbf{Deve ativar quando todo o problema está no mesmo bloco.}

\\begin{lstlisting}[language=Python]
print("ok")
\\end{lstlisting}
\\end{frame}
\\end{document}
`.trim();

    const ingestion = await beamerAdapter.ingest({ buffer: Buffer.from(tex) });
    const parsed = await beamerAdapter.parse({ ingestion });
    const normalized = await beamerAdapter.normalize({ parsed, file });

    expect(normalized.slides[0].content).toContain("# Simplex");
    expect(normalized.slides[0].content).toContain(
      "**Deve ativar quando todo o problema está no mesmo bloco.**",
    );
    expect(normalized.slides[0].content).toMatch(
      /```python[\s\S]*print\("ok"\)/,
    );
  });

  it("does not serialize markdown emphasis markers inside dynamic tabular widgets", async () => {
    const tex = `
\\documentclass{beamer}
\\begin{document}
\\begin{frame}{Tabela formatada}
\\begin{tabular}{ll}
\\textbf{Nome} & \\textbf{Valor} \\\\
\\textbf{Total} & \\textbf{42} \\\\
\\end{tabular}
\\end{frame}
\\end{document}
`.trim();

    const slides = parseBeamerToSlides(tex, { language: "pt-BR" });
    const match = String(slides[0]?.content || "").match(
      /data-csv-table-content-b64="([^"]+)"/,
    );

    expect(match).toBeTruthy();
    const decoded = Buffer.from(String(match?.[1] || ""), "base64").toString(
      "utf8",
    );
    expect(decoded).toBe("Nome,Valor\nTotal,42");
    expect(decoded).not.toContain("**");
  });

  it("emits no @@ token markers in lstlisting slide content", async () => {
    const ingestion = await beamerAdapter.ingest({
      buffer: Buffer.from(TEX_CODE),
    });
    const parsed = await beamerAdapter.parse({ ingestion });
    const normalized = await beamerAdapter.normalize({ parsed, file });

    expect(normalized.slides.length).toBeGreaterThan(0);

    for (const slide of normalized.slides) {
      expect(hasTokenLeak(slide.content)).toBe(false);
    }

    // Code must survive as a fenced code block
    expect(normalized.slides[0].content).toContain("```");
  });

  it("emits no @@ token markers in TikZ slide content", async () => {
    const ingestion = await beamerAdapter.ingest({
      buffer: Buffer.from(TEX_TIKZ),
    });
    const parsed = await beamerAdapter.parse({ ingestion });
    const normalized = await beamerAdapter.normalize({ parsed, file });

    expect(normalized.slides.length).toBeGreaterThan(0);

    for (const slide of normalized.slides) {
      expect(hasTokenLeak(slide.content)).toBe(false);
    }

    // TikZ must survive as a ```tikz fenced block
    expect(normalized.slides[0].content).toContain("```tikz");
  });

  it("preserves frontmatter metadata in beamerMeta for each slide", async () => {
    const ingestion = await beamerAdapter.ingest({
      buffer: Buffer.from(TEX_FRONTMATTER),
    });
    const parsed = await beamerAdapter.parse({ ingestion });
    const normalized = await beamerAdapter.normalize({ parsed, file });

    expect(normalized.slides.length).toBeGreaterThanOrEqual(2);

    // Every slide must carry the presentation-level author/institute/date
    for (const slide of normalized.slides) {
      expect(slide.beamerMeta).toBeDefined();
      expect(slide.beamerMeta.author).toBe("Prof. Maria Silva");
      expect(slide.beamerMeta.institute).toBe("UFMG");
      expect(slide.beamerMeta.date).toBe("2026");
      expect(slide.beamerMeta.presentationTitle).toBe("Mecânica Quântica");
    }

    // TOC slugs must be mapped from the section/subsection commands
    const [slide1, slide2] = normalized.slides;
    expect(slide1.beamerMeta.tocSectionSlug).toBe("introducao");
    expect(slide2.beamerMeta.tocSubsectionSlug).toBe("historico");
  });

  it("preserves block/alertblock/exampleblock as semantic HTML with data-block-type", async () => {
    const ingestion = await beamerAdapter.ingest({
      buffer: Buffer.from(TEX_BLOCKS),
    });
    const parsed = await beamerAdapter.parse({ ingestion });
    const normalized = await beamerAdapter.normalize({ parsed, file });

    expect(normalized.slides.length).toBeGreaterThan(0);
    const content = normalized.slides[0].content;

    // Each Beamer block type must be represented as a .beamer-block div with
    // a data-block-type attribute so the renderer can apply the right style.
    expect(content).toContain('data-block-type="block"');
    expect(content).toContain('data-block-type="alertblock"');
    expect(content).toContain('data-block-type="exampleblock"');

    // Block titles must be preserved in a .beamer-block__title element
    expect(content).toContain("Definição");
    expect(content).toContain("Atenção");
    expect(content).toContain("Exemplo");

    // Block bodies must be preserved
    expect(content).toContain("Conceito principal");
    expect(content).toContain("importante");
    expect(content).toContain("prático");
  });

  it("sanitizes includegraphics paths against attribute injection in src", async () => {
    // A path containing " or < must not break out of the src="" attribute.
    const TEX_MALICIOUS_IMG = `
\\documentclass{beamer}
\\begin{document}
\\begin{frame}{Imagem}
\\includegraphics[width=0.5\\textwidth]{img/" onerror="alert(1)}
\\end{frame}
\\end{document}
`.trim();

    const ingestion = await beamerAdapter.ingest({
      buffer: Buffer.from(TEX_MALICIOUS_IMG),
    });
    const parsed = await beamerAdapter.parse({ ingestion });
    const normalized = await beamerAdapter.normalize({ parsed, file });

    const content = normalized.slides[0].content;
    // Raw unescaped quote must NOT appear in attribute position
    expect(content).not.toContain(`src="img/" onerror`);
    // The escaped form (or the full escaped path) must be present instead
    expect(content).toContain("&quot;");
  });

  it("emitDiagnostics reports external image paths referenced by the presentation", async () => {
    const TEX_WITH_IMAGES = `
\\documentclass{beamer}
\\begin{document}
\\begin{frame}{Slide 1}
\\includegraphics[width=\\textwidth]{figures/diagram.png}
\\end{frame}
\\begin{frame}{Slide 2}
\\includegraphics{images/photo.jpg}
\\end{frame}
\\end{document}
`.trim();

    const ingestion = await beamerAdapter.ingest({
      buffer: Buffer.from(TEX_WITH_IMAGES),
    });
    const parsed = await beamerAdapter.parse({ ingestion });
    const diagnostics = await beamerAdapter.emitDiagnostics({ parsed });

    const imageDiag = diagnostics.find(
      (d) => d.code === "BEAMER_EXTERNAL_IMAGES",
    );
    expect(imageDiag).toBeDefined();
    expect(imageDiag.level).toBe("info");
    expect(imageDiag.data.paths).toEqual(
      expect.arrayContaining(["figures/diagram.png", "images/photo.jpg"]),
    );
  });

  it("drops bibliography placeholder frames and centers Beamer figure caption/source metadata", () => {
    const slides = parseBeamerToSlides(TEX_FIGURES_AND_CITATIONS, {
      filename: "exemplo-figuras-citacoes.tex",
      bibContent: BIB_REFERENCES,
      perSlideRefs: true,
      uiLanguage: "pt-br",
    });

    expect(slides).toHaveLength(1);
    expect(slides[0].title).toBe("Terra com citacao no texto");
    expect(slides[0].content).toContain('class="md-figure"');
    expect(slides[0].content).toContain('id="fig:terra"');
    expect(slides[0].content).toContain('class="md-figure-caption"');
    expect(slides[0].content).toContain('class="md-figure-source"');
    // Left-aligned caption block: the layout is now identical whichever format
    // the lesson came from, so this must not drift back to the centred one.
    expect(slides[0].content).toContain("text-align:left;");
    expect(slides[0].content).not.toContain("text-align:center;");
    expect(slides[0].content).not.toContain("# Referencias");
  });
});
