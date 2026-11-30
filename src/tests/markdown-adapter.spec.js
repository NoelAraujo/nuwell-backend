import { describe, it, expect } from "vitest";

import { markdownAdapter } from "../parsers/formats/markdown/markdown-adapter.js";

describe("markdownAdapter", () => {
  it("parses markdown slides as canonical markdown and collects linked assets", async () => {
    const file = {
      originalName: "aula.md",
      extension: "md",
      mimeType: "text/markdown",
    };
    const buffer = Buffer.from(
      "# Slide 1\n![Figura](grafico.webp)\n\n---\n\n## Slide 2",
    );

    const probeResult = await markdownAdapter.probe({ file });
    const ingestion = await markdownAdapter.ingest({ buffer });
    const parsed = await markdownAdapter.parse({ ingestion });
    const normalized = await markdownAdapter.normalize({ parsed, file });
    const assets = await markdownAdapter.collectAssets({ parsed });

    expect(probeResult).toBe(true);
    expect(normalized.slides).toHaveLength(2);
    expect(normalized.slides[0].content).toContain("# Slide 1");
    expect(normalized.slides[0].content).toContain("grafico.webp");
    expect(assets).toEqual([{ name: "grafico.webp" }]);
  });

  it("preserves TeX display math delimiters in canonical markdown content", async () => {
    const file = {
      originalName: "determinantes.md",
      extension: "md",
      mimeType: "text/markdown",
    };
    const buffer = Buffer.from(
      [
        "# Determinantes",
        "",
        "\\[",
        "\\begin{vmatrix}",
        "3 & 2 \\\\",
        "1 & 4",
        "\\end{vmatrix}",
        "\\]",
      ].join("\n"),
    );

    const ingestion = await markdownAdapter.ingest({ buffer });
    const parsed = await markdownAdapter.parse({ ingestion });
    const normalized = await markdownAdapter.normalize({ parsed, file });
    const [slide] = normalized.slides;

    expect(slide.content).toContain("\\[");
    expect(slide.content).toContain("\\begin{vmatrix}");
    expect(slide.content).toContain("\\]");
  });

  it("não quebra slide em `---` que está dentro de um bloco cercado", async () => {
    const file = {
      originalName: "saida.md",
      extension: "md",
      mimeType: "text/markdown",
    };
    const buffer = Buffer.from(
      [
        "# Saída de console",
        "",
        "```text",
        "inicio",
        "---",
        "fim",
        "```",
        "",
        "---",
        "",
        "## Slide 2",
      ].join("\n"),
    );

    const ingestion = await markdownAdapter.ingest({ buffer });
    const parsed = await markdownAdapter.parse({ ingestion });
    const normalized = await markdownAdapter.normalize({ parsed, file });

    expect(normalized.slides).toHaveLength(2);
    expect(normalized.slides[0].content).toContain("---");
    expect(normalized.slides[0].content).toContain("fim");
    expect(normalized.slides[1].content).toContain("## Slide 2");
  });
});

describe("markdownAdapter sourceRange", () => {
  const parse = async (raw) => {
    const ingestion = await markdownAdapter.ingest({
      buffer: Buffer.from(raw, "utf8"),
    });
    return markdownAdapter.parse({ ingestion });
  };

  it("emite ranges distintos para duas partes separadas por ---", async () => {
    const raw = "# Slide 1\n![Figura](grafico.webp)\n\n---\n\n## Slide 2";
    const parsed = await parse(raw);
    const [first, second] = parsed.parts;

    expect(first.content).toBe("# Slide 1\n![Figura](grafico.webp)");
    expect(second.content).toBe("## Slide 2");
    expect(first.sourceRange).toEqual({
      startOffset: 0,
      endOffset: 34,
      startLine: 0,
      startColumn: 0,
      endLine: 2,
      endColumn: 0,
    });
    expect(second.sourceRange).toEqual({
      startOffset: 39,
      endOffset: 50,
      startLine: 4,
      startColumn: 0,
      endLine: 5,
      endColumn: 10,
    });

    // Ranges são distintos, meio-abertos e fatiam o documento ORIGINAL.
    expect(second.sourceRange.startOffset).toBeGreaterThan(
      first.sourceRange.endOffset,
    );
    expect(
      raw.slice(first.sourceRange.startOffset, first.sourceRange.endOffset),
    ).toBe("# Slide 1\n![Figura](grafico.webp)\n");
    expect(
      raw.slice(second.sourceRange.startOffset, second.sourceRange.endOffset),
    ).toBe("\n## Slide 2");

    // Parte markdown simples 1:1 propaga o range ao slide, preservando
    // content/ordem.
    const normalized = await markdownAdapter.normalize({
      parsed,
      file: { originalName: "aula.md" },
    });
    expect(normalized.slides.map((slide) => slide.type)).toEqual([
      "markdown",
      "markdown",
    ]);
    expect(normalized.slides[0].content).toContain("# Slide 1");
    expect(normalized.slides[0].sourceRange).toEqual(first.sourceRange);
    expect(normalized.slides[1].sourceRange).toEqual(second.sourceRange);
  });

  it("emite range para separador vertical -- marcando subtopic", async () => {
    const raw = "# A\n--\n## B";
    const parsed = await parse(raw);

    expect(parsed.parts).toHaveLength(2);
    expect(parsed.parts[0].isSubtopic).toBe(false);
    expect(parsed.parts[1].isSubtopic).toBe(true);
    expect(parsed.parts[0].sourceRange).toEqual({
      startOffset: 0,
      endOffset: 3,
      startLine: 0,
      startColumn: 0,
      endLine: 0,
      endColumn: 3,
    });
    expect(parsed.parts[1].sourceRange).toEqual({
      startOffset: 7,
      endOffset: 11,
      startLine: 2,
      startColumn: 0,
      endLine: 2,
      endColumn: 4,
    });
    expect(raw.slice(7, 11)).toBe("## B");

    const normalized = await markdownAdapter.normalize({
      parsed,
      file: { originalName: "aula.md" },
    });
    expect(normalized.slides[1].isSubtopic).toBe(true);
    expect(normalized.slides[1].sourceRange).toEqual(
      parsed.parts[1].sourceRange,
    );
  });

  it("range da parte com --- dentro de fence cobre o fence inteiro", async () => {
    const raw = [
      "# Saída de console",
      "",
      "```text",
      "inicio",
      "---",
      "fim",
      "```",
      "",
      "---",
      "",
      "## Slide 2",
    ].join("\n");
    const parsed = await parse(raw);

    // O --- do fence não partiu o slide: a parte 0 vai até o separador real.
    expect(parsed.parts).toHaveLength(2);
    expect(parsed.parts[0].content).toContain("---");
    expect(parsed.parts[0].sourceRange).toEqual({
      startOffset: 0,
      endOffset: 47,
      startLine: 0,
      startColumn: 0,
      endLine: 7,
      endColumn: 0,
    });
    expect(raw.slice(0, 47)).toBe(
      "# Saída de console\n\n```text\ninicio\n---\nfim\n```\n",
    );

    const normalized = await markdownAdapter.normalize({
      parsed,
      file: { originalName: "saida.md" },
    });
    expect(normalized.slides).toHaveLength(2);
    expect(normalized.slides[0].sourceRange).toEqual(
      parsed.parts[0].sourceRange,
    );
  });

  it("mede offsets com CRLF preservado na string original", async () => {
    const raw = "# A\r\n---\r\n## B\r\n";
    const parsed = await parse(raw);
    const [first, second] = parsed.parts;

    // Comportamento do content não muda: sem \r sobrando.
    expect(first.content).toBe("# A");
    expect(second.content).toBe("## B");

    // O \r do CRLF fica fora do fim do range (contentEnd da linha).
    expect(first.sourceRange).toEqual({
      startOffset: 0,
      endOffset: 3,
      startLine: 0,
      startColumn: 0,
      endLine: 0,
      endColumn: 3,
    });
    expect(raw.slice(0, 3)).toBe("# A");

    // Prova de que offsets NÃO foram normalizados: com CRLF preservado a
    // segunda parte começa em 10; normalizando \r\n -> \n começaria em 8.
    expect(second.sourceRange).toEqual({
      startOffset: 10,
      endOffset: 16,
      startLine: 2,
      startColumn: 0,
      endLine: 3,
      endColumn: 0,
    });
    expect(raw.slice(10, 16)).toBe("## B\r\n");
  });

  it("conta surrogate pairs como 2 unidades UTF-16 nos offsets e colunas", async () => {
    const raw = "# Título 🎉\n---\n## Fim 🚀";
    expect(raw.length).toBe(25); // 🎉 e 🚀 valem 2 unidades cada
    const parsed = await parse(raw);
    const [first, second] = parsed.parts;

    expect(first.sourceRange.endOffset).toBe(11); // 🎉 conta como 2 (não 10)
    expect(first.sourceRange.endColumn).toBe(11);
    expect(second.sourceRange.startOffset).toBe(16);
    expect(second.sourceRange.endOffset).toBe(25);
    expect(second.sourceRange.endColumn).toBe(9); // "## Fim 🚀" = 9 unidades
    expect(raw.slice(16, 25)).toBe("## Fim 🚀");

    const normalized = await markdownAdapter.normalize({
      parsed,
      file: { originalName: "aula.md" },
    });
    expect(normalized.slides[1].sourceRange).toEqual(second.sourceRange);
  });

  it("não emite range para parte vazia entre separadores e mantém ranges distintos nas vizinhas", async () => {
    const raw = "foo\n---\n---\nbar";
    const parsed = await parse(raw);

    expect(parsed.parts).toHaveLength(3);
    expect(parsed.parts[1].content).toBe("");
    // Parte vazia: não existe fatia original que a gerou.
    expect("sourceRange" in parsed.parts[1]).toBe(false);
    expect(parsed.parts[0].sourceRange).toEqual({
      startOffset: 0,
      endOffset: 3,
      startLine: 0,
      startColumn: 0,
      endLine: 0,
      endColumn: 3,
    });
    expect(parsed.parts[2].sourceRange).toEqual({
      startOffset: 12,
      endOffset: 15,
      startLine: 3,
      startColumn: 0,
      endLine: 3,
      endColumn: 3,
    });
    expect(parsed.parts[0].sourceRange).not.toEqual(
      parsed.parts[2].sourceRange,
    );

    const normalized = await markdownAdapter.normalize({
      parsed,
      file: { originalName: "aula.md" },
    });
    // A parte vazia é pulada; os slides restantes carregam os ranges das
    // próprias partes.
    expect(normalized.slides).toHaveLength(2);
    expect(normalized.slides[0].sourceRange).toEqual(
      parsed.parts[0].sourceRange,
    );
    expect(normalized.slides[1].sourceRange).toEqual(
      parsed.parts[2].sourceRange,
    );
  });

  it("não propaga range para slide sintético de diretiva nem quando a parte gera mais de um slide", async () => {
    // Parte que gera SÓ slide sintético: range existe no nível de parse, mas
    // o slide clock não o recebe.
    const clockOnly = await parse(":::clock\nDuração: 5\n:::");
    expect("sourceRange" in clockOnly.parts[0]).toBe(true);
    const clockNormalized = await markdownAdapter.normalize({
      parsed: clockOnly,
      file: { originalName: "aula.md" },
    });
    expect(clockNormalized.slides).toHaveLength(1);
    expect(clockNormalized.slides[0].type).toBe("clock");
    expect("sourceRange" in clockNormalized.slides[0]).toBe(false);

    // Parte com markdown + diretiva: dois slides, nenhum com range.
    const mixedRaw = "# Diretiva\n\n:::clock\nDuração: 5\n:::\n";
    const mixed = await parse(mixedRaw);
    const mixedNormalized = await markdownAdapter.normalize({
      parsed: mixed,
      file: { originalName: "aula.md" },
    });
    expect(mixedNormalized.slides.map((slide) => slide.type)).toEqual([
      "markdown",
      "clock",
    ]);
    expect("sourceRange" in mixedNormalized.slides[0]).toBe(false);
    expect("sourceRange" in mixedNormalized.slides[1]).toBe(false);
  });
});
