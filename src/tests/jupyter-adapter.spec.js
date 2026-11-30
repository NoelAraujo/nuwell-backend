import { describe, expect, it } from "vitest";

import { markdownAdapter } from "../parsers/formats/markdown/markdown-adapter.js";
import {
  jupyterAdapter,
  jupyterAdapterTestUtils,
} from "../parsers/formats/jupyter/jupyter-adapter.js";

const {
  parseNotebookSource,
  normalizeNotebookOutputData,
  normalizeNotebookImageBase64,
  extensionFromMimeType,
  normalizeLanguageName,
  detectNotebookLanguage,
  deriveNotebookTitle,
  deriveTitleFromMarkdown,
  sanitizeNotebookOutputFilename,
  buildCodeCellBlock,
  collectDirectiveSourceRefs,
  dedupeAssets,
  parseNotebookToMarkdown,
} = jupyterAdapterTestUtils;

function createNotebook(cells, metadata = {}) {
  return JSON.stringify({
    cells,
    metadata,
    nbformat: 4,
    nbformat_minor: 5,
  });
}

describe("jupyterAdapterTestUtils", () => {
  it("parseNotebookSource joins line fragments and normalizes CRLF to LF", () => {
    expect(parseNotebookSource(["print(1)\r\n", "print(2)"])).toBe(
      "print(1)\nprint(2)",
    );
    expect(parseNotebookSource(null)).toBe("");
  });

  it("normalizeNotebookOutputData flattens arrays and nullish values", () => {
    expect(normalizeNotebookOutputData(["ab", "cd"])).toBe("abcd");
    expect(normalizeNotebookOutputData(undefined)).toBe("");
  });

  it("normalizeNotebookImageBase64 strips whitespace from raster payloads", () => {
    expect(normalizeNotebookImageBase64("image/png", ["YW", " Jj\nZA=="])).toBe(
      "YWJjZA==",
    );
  });

  it("normalizeNotebookImageBase64 encodes raw svg markup into base64", () => {
    const svg = '<svg><rect width="10" height="10" /></svg>';
    expect(normalizeNotebookImageBase64("image/svg+xml", svg)).toBe(
      Buffer.from(svg, "utf8").toString("base64"),
    );
  });

  it("extensionFromMimeType maps known image types and falls back to img", () => {
    expect(extensionFromMimeType("image/png")).toBe("png");
    expect(extensionFromMimeType("image/jpeg")).toBe("jpg");
    expect(extensionFromMimeType("image/svg+xml")).toBe("svg");
    expect(extensionFromMimeType("application/octet-stream")).toBe("img");
  });

  it("normalizeLanguageName maps common notebook language aliases to fence tokens", () => {
    expect(normalizeLanguageName("language-python")).toBe("python");
    expect(normalizeLanguageName(".ts")).toBe("typescript");
    expect(normalizeLanguageName("Node.js")).toBe("javascript");
    expect(normalizeLanguageName("shell script")).toBe("bash");
    expect(normalizeLanguageName(null)).toBe("");
  });

  it("detectNotebookLanguage picks the first supported metadata hint", () => {
    expect(
      detectNotebookLanguage({
        metadata: {
          language_info: { name: "Python 3" },
          kernelspec: { language: "javascript" },
        },
      }),
    ).toBe("python");

    expect(
      detectNotebookLanguage({
        metadata: {
          kernelspec: { language: "bash" },
        },
      }),
    ).toBe("bash");
  });

  it("deriveNotebookTitle strips extension and trims whitespace", () => {
    expect(deriveNotebookTitle({ originalName: "  aula-final.ipynb  " })).toBe(
      "aula-final",
    );
    expect(deriveNotebookTitle({})).toBe("Notebook");
  });

  it("deriveTitleFromMarkdown returns first heading text or fallback", () => {
    expect(
      deriveTitleFromMarkdown("texto\n# Aula 1\nconteudo", "Fallback"),
    ).toBe("Aula 1");
    expect(deriveTitleFromMarkdown("sem titulo", "Fallback")).toBe("Fallback");
  });

  it("sanitizeNotebookOutputFilename converts arbitrary titles into safe file prefixes", () => {
    expect(sanitizeNotebookOutputFilename(" Orbitas de Kepler / 2026 ")).toBe(
      "Orbitas-de-Kepler-2026",
    );
    expect(sanitizeNotebookOutputFilename("***")).toBe("notebook");
  });

  it("buildCodeCellBlock renders fenced code and inline outputs, sem título sintético", () => {
    expect(
      buildCodeCellBlock({
        language: "python",
        codeContent: "print(42)",
        outputMarkdownBlocks: ["![saida](saida.png)"],
      }),
    ).toBe(["```python\nprint(42)\n```", "![saida](saida.png)"].join("\n\n"));
  });

  it("collectDirectiveSourceRefs extracts and deduplicates directive source references", () => {
    const markdown = [
      ':::table source="dados.csv"',
      ":::",
      "",
      ":::video",
      "source: clip.mp4",
      "src: clip.mp4",
      ":::",
    ].join("\n");

    expect(collectDirectiveSourceRefs(markdown)).toEqual([
      "dados.csv",
      "clip.mp4",
    ]);
  });

  it("dedupeAssets removes repeated name and resolvedUrl pairs while preserving order", () => {
    expect(
      dedupeAssets([
        { name: "grafico.png", resolvedUrl: "data:image/png;base64,abc" },
        { name: "grafico.png", resolvedUrl: "data:image/png;base64,abc" },
        { name: "dados.csv" },
        { name: "dados.csv" },
      ]),
    ).toEqual([
      { name: "grafico.png", resolvedUrl: "data:image/png;base64,abc" },
      { name: "dados.csv" },
    ]);
  });

  it("parseNotebookToMarkdown converts markdown and code cells into canonical markdown with generated assets", () => {
    const notebook = createNotebook(
      [
        {
          cell_type: "markdown",
          metadata: { id: "cell-1", language: "markdown" },
          source: ["# Orbitas de Kepler"],
        },
        {
          cell_type: "code",
          metadata: { id: "cell-2", language: "python" },
          source: ["print(42)"],
          outputs: [{ data: { "image/png": ["YWJjZA=="] } }],
        },
      ],
      {
        language_info: { name: "python" },
      },
    );

    const parsed = parseNotebookToMarkdown(
      notebook,
      { originalName: "aula.ipynb" },
      {},
    );

    // O H1 vira o título da capa, então sai do primeiro slide; o texto é
    // absorvido pelo slide do código e nenhum `## Codigo 2` é inventado.
    expect(parsed.notebookTitle).toBe("Orbitas de Kepler");
    expect(parsed.markdownContent).not.toContain("# Orbitas de Kepler");
    expect(parsed.markdownContent).not.toContain("## Codigo 2");
    expect(parsed.markdownContent).toContain("```python\nprint(42)\n```");
    expect(parsed.markdownContent).toContain(
      "![Saida de imagem da celula 2](aula-cell-2-output-1.png)",
    );
    expect(parsed.generatedAssets).toEqual([
      expect.objectContaining({
        name: "aula-cell-2-output-1.png",
        mimeType: "image/png",
        resolvedUrl: "data:image/png;base64,YWJjZA==",
      }),
    ]);
  });

  it("parseNotebookToMarkdown emite localOnly quando o output é uma referência local", () => {
    // Frontend trocou o base64 por `localasset://<uuid>`: os bytes ficaram no
    // IndexedDB e NÃO podem virar data URL nem `/api/assets/…`.
    const uuid = "11111111-1111-4111-8111-111111111111";
    const ref = `localasset://${uuid}`;
    const notebook = createNotebook(
      [
        {
          cell_type: "code",
          source: ["plot()"],
          outputs: [{ data: { "image/png": [ref] } }],
        },
      ],
      { language_info: { name: "python" } },
    );

    const parsed = parseNotebookToMarkdown(
      notebook,
      { originalName: "aula.ipynb" },
      {},
    );

    expect(parsed.generatedAssets).toEqual([
      expect.objectContaining({
        name: "aula-cell-1-output-1.png",
        mimeType: "image/png",
        resolvedUrl: ref,
        status: "resolved",
        localOnly: true,
      }),
    ]);
    // A referência não pode ser mexida (não é base64).
    expect(normalizeNotebookImageBase64("image/png", ref)).toBe(ref);
  });

  it("parseNotebookToMarkdown omits inline output images when setting disables them", () => {
    const notebook = createNotebook(
      [
        {
          cell_type: "code",
          metadata: { id: "cell-1", language: "python" },
          source: ["print(42)"],
          outputs: [{ data: { "image/png": ["YWJjZA=="] } }],
        },
      ],
      {
        language_info: { name: "python" },
      },
    );

    const parsed = parseNotebookToMarkdown(
      notebook,
      { originalName: "aula.ipynb" },
      { inlineNotebookOutputs: false },
    );

    expect(parsed.markdownContent).toContain("```python\nprint(42)\n```");
    expect(parsed.markdownContent).not.toContain("![Saida de imagem");
    expect(parsed.generatedAssets).toEqual([]);
  });
  it("parseNotebookToMarkdown leva stdout, tabela HTML e imagem para o slide, na ordem", () => {
    const notebook = createNotebook(
      [
        {
          cell_type: "code",
          source: ["println(size(df))\nfirst(df, 2)"],
          outputs: [
            { output_type: "stream", name: "stdout", text: ["(200, 7)\n"] },
            {
              output_type: "execute_result",
              data: {
                "text/html": [
                  '<div><span>2×2 DataFrame</span></div><table class="data-frame">' +
                    "<thead><tr><th>Row</th><th>preco_brl</th></tr></thead>" +
                    '<tbody><tr><td class="rowLabel">1</td><td>691.78</td></tr>' +
                    '<tr><td class="rowLabel">2</td><td>722.31</td></tr></tbody></table>',
                ],
                "text/plain": ["2×2 DataFrame"],
              },
            },
          ],
        },
        {
          cell_type: "code",
          source: ["histogram(df.preco_brl)"],
          outputs: [
            {
              output_type: "display_data",
              data: { "image/png": ["YWJjZA=="] },
            },
          ],
        },
      ],
      { language_info: { name: "julia" } },
    );

    const parsed = parseNotebookToMarkdown(
      notebook,
      { originalName: "aula.ipynb" },
      {},
    );

    // O `print` da célula e a tabela do `first(df, 2)` ficam no MESMO bloco do
    // código, na ordem em que o kernel produziu.
    const [codeSlide] = parsed.markdownContent.split("\n\n---\n\n");
    expect(codeSlide).toContain("```julia");
    expect(codeSlide).toContain("```text\n(200, 7)\n```");
    expect(codeSlide).toContain("*2×2 DataFrame*");
    expect(codeSlide).toContain("| Row | preco_brl |");
    expect(codeSlide).toContain("| 1 | 691.78 |");
    expect(codeSlide.indexOf("(200, 7)")).toBeLessThan(
      codeSlide.indexOf("| Row | preco_brl |"),
    );

    expect(parsed.markdownContent).toContain(
      "![Saida de imagem da celula 2](aula-cell-2-output-1.png)",
    );
    expect(parsed.generatedAssets).toHaveLength(1);
  });

  describe("aglutinação texto → código", () => {
    const build = (...kinds) =>
      createNotebook(
        kinds.map((kind, index) => {
          if (kind === "md") {
            return { cell_type: "markdown", source: [`## Texto ${index + 1}`] };
          }
          if (kind === "vazia") return { cell_type: "markdown", source: [""] };
          if (kind === "raw") return { cell_type: "raw", source: ["bruto"] };
          return {
            cell_type: "code",
            source: [`println(${index})`],
            outputs: [{ output_type: "stream", text: [`saida ${index}\n`] }],
          };
        }),
        { language_info: { name: "julia" } },
      );

    const slidesOf = (kinds, settings = {}) =>
      parseNotebookToMarkdown(
        build(...kinds),
        { originalName: "aula.ipynb" },
        settings,
      ).markdownContent.split("\n\n---\n\n");

    const headingsOf = (slides) =>
      slides.map((slide) => {
        const heading = slide
          .split("\n")
          .find((line) => /^#{1,6}\s/.test(line));
        return heading ? heading.replace(/^#{1,6}\s+/, "") : "(sem titulo)";
      });

    it("markdown + markdown + markdown + codigo: só o último texto entra no código", () => {
      const slides = slidesOf(["md", "md", "md", "code"]);

      expect(slides).toHaveLength(3);
      expect(headingsOf(slides)).toEqual(["Texto 1", "Texto 2", "Texto 3"]);
      expect(slides[2]).toContain("println(3)");
      expect(slides[2]).toContain("saida 3");
      expect(slides[0]).not.toContain("println");
    });

    it("codigo + codigo + markdown: texto no fim fica como slide próprio", () => {
      const slides = slidesOf(["code", "code", "md"]);

      expect(slides).toHaveLength(3);
      expect(headingsOf(slides)).toEqual([
        "(sem titulo)",
        "(sem titulo)",
        "Texto 3",
      ]);
      expect(slides[2]).not.toContain("println");
    });

    it("markdown + codigo + markdown + codigo: um slide por passo, com output", () => {
      const slides = slidesOf(["md", "code", "md", "code"]);

      expect(slides).toHaveLength(2);
      expect(headingsOf(slides)).toEqual(["Texto 1", "Texto 3"]);
      expect(slides[0]).toContain("saida 1");
      expect(slides[1]).toContain("saida 3");
      expect(slides[1]).not.toContain("saida 1");
    });

    it("codigo + markdown: o código antes do texto não é afetado", () => {
      const slides = slidesOf(["code", "md"]);

      expect(slides).toHaveLength(2);
      expect(headingsOf(slides)).toEqual(["(sem titulo)", "Texto 2"]);
    });

    it("célula vazia ou raw no meio não quebra a aglutinação", () => {
      expect(slidesOf(["md", "vazia", "code"])).toHaveLength(1);
      expect(slidesOf(["md", "raw", "code"])).toHaveLength(1);
      expect(headingsOf(slidesOf(["md", "vazia", "code"]))).toEqual([
        "Texto 1",
      ]);
    });

    it("não inventa título para o slide do código", () => {
      const notebook = createNotebook(
        [
          { cell_type: "markdown", source: ["Só um comentário solto."] },
          { cell_type: "code", source: ["println(1)"] },
        ],
        { language_info: { name: "julia" } },
      );

      const [slide] = parseNotebookToMarkdown(
        notebook,
        { originalName: "aula.ipynb" },
        {},
      ).markdownContent.split("\n\n---\n\n");

      expect(slide).not.toContain("## Codigo");
      expect(slide).toContain("Só um comentário solto.");
      expect(slide).toContain("println(1)");
    });

    it("mergeNotebookTextWithCode=false volta ao slide de texto separado", () => {
      const slides = slidesOf(["md", "code"], {
        mergeNotebookTextWithCode: false,
      });

      expect(slides).toHaveLength(2);
      expect(headingsOf(slides)).toEqual(["Texto 1", "(sem titulo)"]);
    });

    it("tira o H1 da capa do primeiro slide e mantém o título do deck", () => {
      const notebook = createNotebook(
        [
          {
            cell_type: "markdown",
            source: ["# Aula de Teste\n", "\n", "Intro."],
          },
          { cell_type: "markdown", source: ["## Depois"] },
        ],
        { language_info: { name: "julia" } },
      );

      const parsed = parseNotebookToMarkdown(
        notebook,
        { originalName: "aula.ipynb" },
        {},
      );

      expect(parsed.notebookTitle).toBe("Aula de Teste");
      expect(parsed.markdownContent.startsWith("Intro.")).toBe(true);
      expect(parsed.markdownContent).not.toContain("# Aula de Teste");
      // Um H2 posterior não é tocado.
      expect(parsed.markdownContent).toContain("## Depois");
    });
  });
});

describe("jupyterAdapter", () => {
  const file = {
    fileId: "file-1",
    originalName: "orbitas.ipynb",
    extension: "ipynb",
    mimeType: "application/x-ipynb+json",
  };

  it("probe accepts .ipynb extension and supported MIME types only", async () => {
    await expect(jupyterAdapter.probe({ file })).resolves.toBe(true);
    await expect(
      jupyterAdapter.probe({
        file: { extension: "txt", mimeType: "text/plain" },
      }),
    ).resolves.toBe(false);
  });

  it("ingest decodes UTF-8 notebook buffers and strips BOM", async () => {
    const notebook = createNotebook([], {});
    const ingestion = await jupyterAdapter.ingest({
      buffer: Buffer.from(`\uFEFF${notebook}`, "utf8"),
    });

    expect(ingestion).toEqual({ rawContent: notebook });
  });

  it("parse returns markdown intermediate form, markdown parse result, and generated assets", async () => {
    const notebook = createNotebook(
      [
        {
          cell_type: "markdown",
          metadata: { id: "cell-1", language: "markdown" },
          source: ["# Aula de Chocolate"],
        },
        {
          cell_type: "code",
          metadata: { id: "cell-2", language: "python" },
          source: ["print(42)"],
          outputs: [{ data: { "image/png": ["YWJjZA=="] } }],
        },
      ],
      {
        language_info: { name: "python" },
      },
    );

    const parsed = await jupyterAdapter.parse({
      ingestion: { rawContent: notebook },
      file,
      parseSettings: {},
    });

    expect(parsed.markdownContent).not.toContain("# Aula de Chocolate");
    expect(parsed.notebookTitle).toBe("Aula de Chocolate");
    expect(parsed.markdownParsed).toBeTruthy();
    expect(parsed.generatedAssets).toHaveLength(1);
  });

  it("normalize keeps notebook title derived from first markdown heading", async () => {
    const notebook = createNotebook(
      [
        {
          cell_type: "markdown",
          metadata: { id: "cell-1", language: "markdown" },
          source: ["# Titulo Final"],
        },
        {
          cell_type: "code",
          metadata: { id: "cell-2", language: "python" },
          source: ["print(42)"],
        },
      ],
      {
        language_info: { name: "python" },
      },
    );

    const parsed = await jupyterAdapter.parse({
      ingestion: { rawContent: notebook },
      file,
      parseSettings: {},
    });
    const normalized = await jupyterAdapter.normalize({
      parsed,
      file,
      parseSettings: {},
    });

    expect(normalized.title).toBe("Titulo Final");
    // Texto + código viram UM slide só; o H1 vira o título do deck e sai do slide.
    expect(normalized.slides).toHaveLength(1);
    expect(normalized.slides[0].content).not.toContain("# Titulo Final");
    expect(normalized.slides[0].content).toContain("print(42)");
  });

  it("collectAssets merges generated assets, directive refs, and markdown linked assets", async () => {
    const markdownContent = [
      ":::table source=precos.csv",
      ":::",
      "",
      "![Figura](grafico.png)",
    ].join("\n");
    const markdownParsed = await markdownAdapter.parse({
      ingestion: { rawContent: markdownContent },
    });

    const assets = await jupyterAdapter.collectAssets({
      parsed: {
        markdownContent,
        markdownParsed,
        generatedAssets: [
          {
            name: "saida.png",
            origin: "embedded",
            status: "generated",
            resolvedUrl: "data:image/png;base64,YWJj",
            mimeType: "image/png",
          },
        ],
      },
      file,
    });

    expect(assets).toEqual([
      {
        name: "saida.png",
        origin: "embedded",
        status: "generated",
        resolvedUrl: "data:image/png;base64,YWJj",
        mimeType: "image/png",
        sourceFileId: "file-1",
      },
      { name: "precos.csv" },
      { name: "grafico.png" },
    ]);
  });

  it("collectAssets não duplica como missing o asset gerado citado no markdown", async () => {
    const markdownContent = [
      "## Codigo 1",
      "",
      "```python\nplot()\n```",
      "",
      "![Saida de imagem da celula 1](aula-cell-1-output-1.png)",
    ].join("\n");
    const markdownParsed = await markdownAdapter.parse({
      ingestion: { rawContent: markdownContent },
    });

    const assets = await jupyterAdapter.collectAssets({
      parsed: {
        markdownContent,
        markdownParsed,
        generatedAssets: [
          {
            name: "aula-cell-1-output-1.png",
            origin: "embedded",
            status: "resolved",
            resolvedUrl: "localasset://11111111-1111-4111-8111-111111111111",
            localOnly: true,
            mimeType: "image/png",
          },
        ],
      },
      file,
    });

    expect(assets).toHaveLength(1);
    expect(assets[0]).toEqual(
      expect.objectContaining({
        name: "aula-cell-1-output-1.png",
        status: "resolved",
        localOnly: true,
      }),
    );
  });

  it("emitDiagnostics returns no warnings for non-empty markdown and warning for empty notebooks", async () => {
    await expect(
      jupyterAdapter.emitDiagnostics({
        parsed: { markdownContent: "# Aula" },
        file,
      }),
    ).resolves.toEqual([]);

    await expect(
      jupyterAdapter.emitDiagnostics({
        parsed: { markdownContent: "   " },
        file,
      }),
    ).resolves.toEqual([
      {
        severity: "warning",
        code: "W_EMPTY_JUPYTER",
        message:
          "Notebook orbitas.ipynb has no supported markdown or code cells.",
        fileId: "file-1",
      },
    ]);
  });
});
