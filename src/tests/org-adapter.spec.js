import { describe, expect, it } from "vitest";

import { orgAdapter } from "../parsers/formats/org/org-adapter.js";

describe("orgAdapter", () => {
  it("normalizes org slides into canonical markdown and preserves heading metadata", async () => {
    const file = {
      originalName: "aula.org",
      extension: "org",
      mimeType: "text/plain",
    };
    const buffer = Buffer.from(
      [
        "#+TITLE: Aula de Org",
        "* Introducao :segura:demo:",
        "Texto com *negrito*, /italico/ e [[javascript:alert(1)][clique]].",
        "[[grafico.webp]]",
        "",
        "#+BEGIN_SRC html",
        '<script>alert("xss")</script>',
        "#+END_SRC",
        "",
        "** Subsecao",
        '<img src="x" onerror="alert(1)">',
      ].join("\n"),
    );

    const probeResult = await orgAdapter.probe({ file });
    const ingestion = await orgAdapter.ingest({ buffer });
    const parsed = await orgAdapter.parse({ ingestion });
    const normalized = await orgAdapter.normalize({ parsed, file });

    expect(probeResult).toBe(true);
    expect(normalized.title).toBe("Aula de Org");
    expect(normalized.slides).toHaveLength(1);

    const [slide] = normalized.slides;
    expect(slide.type).toBe("markdown");
    expect(slide.orgMeta).toEqual({
      level: 1,
      tags: ["segura", "demo"],
    });
    expect(slide.content).toContain("**negrito**");
    expect(slide.content).toContain("*italico*");
    expect(slide.content).toContain("[clique](#)");
    expect(slide.content).toContain("![imagem](grafico.webp)");
    expect(slide.content).toContain("```html");
    expect(slide.content).toContain('<script>alert("xss")</script>');
    expect(slide.content).toContain("## Subsecao");
    expect(slide.content).toContain('<img src="x" onerror="alert(1)">');
    expect(slide.content).not.toContain("javascript:alert");
    expect(slide.htmlContent).toBeUndefined();
  });

  it("preserves org TODO keyword in orgMeta.todoKeyword", async () => {
    const file = {
      originalName: "tasks.org",
      extension: "org",
      mimeType: "text/plain",
    };
    const buffer = Buffer.from(
      [
        "* TODO Preparar exercícios",
        "Lista de exercícios para a próxima aula.",
        "",
        "* DONE Corrigir provas",
        "Provas já entregues.",
      ].join("\n"),
    );

    const ingestion = await orgAdapter.ingest({ buffer });
    const parsed = await orgAdapter.parse({ ingestion });
    const normalized = await orgAdapter.normalize({ parsed, file });

    expect(normalized.slides).toHaveLength(2);
    expect(normalized.slides[0].orgMeta.todoKeyword).toBe("TODO");
    expect(normalized.slides[1].orgMeta.todoKeyword).toBe("DONE");
  });

  it("preserves org priority cookie in orgMeta.priority", async () => {
    const file = {
      originalName: "priorities.org",
      extension: "org",
      mimeType: "text/plain",
    };
    const buffer = Buffer.from(
      [
        "* [#A] Conteúdo urgente",
        "Este slide é de alta prioridade.",
        "",
        "* [#B] Conteúdo secundário",
        "Prioridade média.",
      ].join("\n"),
    );

    const ingestion = await orgAdapter.ingest({ buffer });
    const parsed = await orgAdapter.parse({ ingestion });
    const normalized = await orgAdapter.normalize({ parsed, file });

    expect(normalized.slides).toHaveLength(2);
    expect(normalized.slides[0].orgMeta.priority).toBe("A");
    expect(normalized.slides[1].orgMeta.priority).toBe("B");
  });

  it("preserves both TODO keyword and priority together with tags", async () => {
    const file = {
      originalName: "full.org",
      extension: "org",
      mimeType: "text/plain",
    };
    const buffer = Buffer.from(
      [
        "* TODO [#A] Aula importante :fisica:laboratorio:",
        "Conteúdo da aula.",
      ].join("\n"),
    );

    const ingestion = await orgAdapter.ingest({ buffer });
    const parsed = await orgAdapter.parse({ ingestion });
    const normalized = await orgAdapter.normalize({ parsed, file });

    expect(normalized.slides).toHaveLength(1);
    const meta = normalized.slides[0].orgMeta;
    expect(meta.todoKeyword).toBe("TODO");
    expect(meta.priority).toBe("A");
    expect(meta.tags).toEqual(["fisica", "laboratorio"]);
    expect(meta.level).toBe(1);
  });

  it("routes :::clock directives through markdown intermediary for org slides", async () => {
    const file = {
      originalName: "clock.org",
      extension: "org",
      mimeType: "text/plain",
    };
    const buffer = Buffer.from(
      [
        "#+TITLE: Aula com cronometro",
        "* Dinamica em dupla :tempo:",
        ":::clock mode=activity",
        "duration: 2",
        "title: Resolucao em dupla",
        "note: Compare os resultados antes de responder.",
        ":::",
      ].join("\n"),
    );

    const ingestion = await orgAdapter.ingest({ buffer });
    const parsed = await orgAdapter.parse({ ingestion });
    const normalized = await orgAdapter.normalize({ parsed, file });

    expect(normalized.slides).toHaveLength(1);
    expect(normalized.slides[0]).toEqual(
      expect.objectContaining({
        type: "clock",
        title: "Resolucao em dupla",
        orgMeta: expect.objectContaining({
          level: 1,
          tags: ["tempo"],
        }),
        clock: expect.objectContaining({
          duration: 120,
          title: "Resolucao em dupla",
          mode: "activity",
          note: "Compare os resultados antes de responder.",
        }),
      }),
    );
  });
});
