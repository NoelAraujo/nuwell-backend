import { describe, expect, it } from "vitest";

import { parseQuizBlock } from "../parsers/blocks/quiz.js";
import { parsePoolBlock } from "../parsers/blocks/pool.js";
import { parseOpenResponseBlock } from "../parsers/blocks/open-response.js";
import { parseFigureBlock } from "../parsers/blocks/figure.js";
import { parseClockBlock } from "../parsers/blocks/clock.js";
import { parseStructuredBlocks } from "../parsers/structured-blocks.js";
import {
  detectLanguage,
  stripCommentsForTyping,
} from "../utils/comment-filter.js";
import {
  buildContentHash,
  buildInternalStorageName,
  sanitizeBaseFilename,
} from "../utils/file-utils.js";
import { OPEN_RESPONSE_DEFAULT_MAX_LENGTH } from "../utils/live-activity-defaults.js";

describe("Phase 3 backend extractions", () => {
  it("ports :::quiz parsing into structured V2 block payload", () => {
    const lines = [
      ":::quiz",
      "Qual e a capital do Brasil?",
      "- [x] Brasilia",
      "- [ ] Rio de Janeiro",
      "- [ ] Sao Paulo",
      ":::",
      "# Proximo",
    ];

    const result = parseQuizBlock(lines, 0);

    expect(result.nextIndex).toBe(6);
    expect(result.block.question).toBe("Qual e a capital do Brasil?");
    expect(result.block.options).toEqual([
      { id: "a", text: "Brasilia", correct: true },
      { id: "b", text: "Rio de Janeiro", correct: false },
      { id: "c", text: "Sao Paulo", correct: false },
    ]);
  });

  it("ports :::open-response parsing into structured V2 open-response payload", () => {
    const lines = [
      ":::open-response",
      "Explique por que a derivada representa taxa de variacao.",
      "Use um exemplo fisico.",
      ":::",
      "# Proximo",
    ];

    const result = parseOpenResponseBlock(lines, 0);

    expect(result.nextIndex).toBe(4);
    expect(result.block).toEqual({
      type: "open-response",
      raw: "Explique por que a derivada representa taxa de variacao.\nUse um exemplo fisico.",
      prompt:
        "Explique por que a derivada representa taxa de variacao.\nUse um exemplo fisico.",
      inputType: "text",
      maxLength: OPEN_RESPONSE_DEFAULT_MAX_LENGTH,
    });
  });

  it("keeps canonical open-response authoring in structured block output", () => {
    const blocks = parseStructuredBlocks(
      [":::open-response", "Explique a etapa principal.", ":::"].join("\n"),
    );

    expect(blocks).toEqual([
      expect.objectContaining({
        type: "open-response",
        prompt: "Explique a etapa principal.",
        rawContent: ":::open-response\nExplique a etapa principal.\n:::",
      }),
    ]);
  });

  it("ports :::figure parsing including directive id and source metadata", () => {
    const lines = [
      ":::figure {#fig:terra-webp}",
      "![Terra vista do espaço](terra.webp)",
      "**Figura 1** - Exemplo de legenda",
      "Fonte: NASA",
      ":::",
    ];

    const result = parseFigureBlock(lines, 0);

    expect(result.block.id).toBe("fig:terra-webp");
    expect(result.block.src).toBe("terra.webp");
    expect(result.block.alt).toBe("Terra vista do espaço");
    expect(result.block.caption).toBe("**Figura 1** - Exemplo de legenda");
    expect(result.block.source).toBe("NASA");
    expect(result.block.sourceLabel).toBe("fonte");
  });

  it("ports :::clock parsing including mode and bullet payload", () => {
    const lines = [
      ":::clock mode=activity",
      "duration: 12",
      "title: Resolucao em dupla",
      "note: Teste com 2 entradas.",
      "kicker: atividade guiada",
      "bullets:",
      "- Use recursao.",
      "- Teste com 2 entradas.",
      ":::",
    ];

    const result = parseClockBlock(lines, 0);

    expect(result.block.mode).toBe("activity");
    expect(result.block.duration).toBe(12);
    expect(result.block.title).toBe("Resolucao em dupla");
    expect(result.block.note).toBe("Teste com 2 entradas.");
    expect(result.block.kicker).toBe("atividade guiada");
    expect(result.block.bullets).toEqual([
      "Use recursao.",
      "Teste com 2 entradas.",
    ]);
  });

  it("ports language detection and comment stripping utilities", () => {
    expect(detectLanguage("arquivo.py")).toBe("python");
    expect(detectLanguage("/tmp/query.sql")).toBe("sql");
    expect(detectLanguage("script.ts")).toBe("c-family");

    expect(
      stripCommentsForTyping("x = 1 # comentario\nprint(x)\n", "arquivo.py"),
    ).toBe("x = 1\nprint(x)");
  });

  it("ports filename sanitization and content hash helpers", () => {
    expect(sanitizeBaseFilename(" Meu arquivo!!.md ")).toBe("Meu_arquivo");
    expect(buildContentHash("conteudo")).toHaveLength(20);
    expect(buildInternalStorageName("slide.md", "conteudo")).toMatch(
      /^[a-f0-9]{20}\.md$/,
    );
  });

  // ── Pool / Enquete ──────────────────────────────────────────────

  it("ports :::pool parsing into structured V2 block payload (no correct answer)", () => {
    const lines = [
      ":::pool",
      "Qual sua linguagem favorita?",
      "- [ ] JavaScript",
      "- [ ] Python",
      "- [ ] Rust",
      ":::",
      "# Proximo",
    ];

    const result = parsePoolBlock(lines, 0);

    expect(result.nextIndex).toBe(6);
    expect(result.block.type).toBe("pool");
    expect(result.block.question).toBe("Qual sua linguagem favorita?");
    expect(result.block.options).toEqual([
      { id: "a", text: "JavaScript" },
      { id: "b", text: "Python" },
      { id: "c", text: "Rust" },
    ]);
    // Pool NUNCA tem correct/correctIndex
    result.block.options.forEach((opt) => {
      expect(opt).not.toHaveProperty("correct");
    });
  });

  it("treats :::enquete as equivalent to :::pool via structured blocks", () => {
    const poolBlocks = parseStructuredBlocks(
      [
        ":::enquete",
        "Qual editor voce usa?",
        "- [ ] VS Code",
        "- [ ] Vim",
        ":::",
      ].join("\n"),
    );

    expect(poolBlocks).toHaveLength(1);
    expect(poolBlocks[0].type).toBe("pool");
    expect(poolBlocks[0].question).toBe("Qual editor voce usa?");
    expect(poolBlocks[0].options).toHaveLength(2);
    // rawContent deve referenciar :::pool (canonical)
    expect(poolBlocks[0].rawContent).toMatch(/^:::pool/);
  });

  it("rejects pool with less than 2 options (falls back to markdown)", () => {
    const blocks = parseStructuredBlocks(
      [":::pool", "So uma opcao?", "- [ ] Unica", ":::"].join("\n"),
    );

    expect(blocks).toHaveLength(1);
    expect(blocks[0].type).toBe("markdown");
    expect(blocks[0].content).toContain(":::pool");
  });

  it("parses pool-style options with [x] marker (same syntax as quiz but ignored)", () => {
    // Markdown option syntax aceita [x] — pool ignora o marcador
    const blocks = parseStructuredBlocks(
      [
        ":::pool",
        "Qual sistema operacional?",
        "- [x] Linux",
        "- [ ] Windows",
        "- [ ] macOS",
        ":::",
      ].join("\n"),
    );

    expect(blocks).toHaveLength(1);
    expect(blocks[0].type).toBe("pool");
    expect(blocks[0].options).toEqual([
      { id: "a", text: "Linux" },
      { id: "b", text: "Windows" },
      { id: "c", text: "macOS" },
    ]);
  });
});
