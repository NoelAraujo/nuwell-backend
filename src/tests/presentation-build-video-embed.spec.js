import { describe, it, expect } from "vitest";
import { markdownAdapter } from "../parsers/formats/markdown/markdown-adapter.js";

describe("video embed na linha markdown standalone", () => {
  it("transforma URL isolada de YouTube no cartao-poster md-video-embed", async () => {
    const res = await markdownAdapter.normalize({
      parsed: {
        parts: [
          {
            content:
              "https://www.youtube.com/watch?v=dQw4w9WgXcQ\n\nTexto apos",
            isSubtopic: false,
          },
        ],
      },
      file: { originalName: "aula.md" },
    });
    const slide = res.slides[0];
    expect(slide.content).toContain("md-video md-video-embed");
    expect(slide.content).toContain(
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0",
    );
    expect(slide.content).toContain("i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg");
  });

  it("aceita URL sem scheme", async () => {
    const res = await markdownAdapter.normalize({
      parsed: {
        parts: [
          { content: "youtube.com/watch?v=dQw4w9WgXcQ", isSubtopic: false },
        ],
      },
      file: { originalName: "aula.md" },
    });
    expect(res.slides[0].content).toContain("md-video-embed");
  });

  it("URL de imagem (GIF) continua como ![url](url), nao vira embed", async () => {
    const res = await markdownAdapter.normalize({
      parsed: {
        parts: [
          {
            content: "https://c.tenor.com/Um9OilVICcYAAAAd/tenor.gif",
            isSubtopic: false,
          },
        ],
      },
      file: { originalName: "aula.md" },
    });
    const slide = res.slides[0];
    expect(slide.content).not.toContain("md-video-embed");
    expect(slide.content).toMatch(/!\[.*tenor\.gif\]\(.*tenor\.gif\)/);
  });

  it("URL dentro de texto NAO e tocada", async () => {
    const res = await markdownAdapter.normalize({
      parsed: {
        parts: [
          {
            content: "Veja este video: https://youtu.be/dQw4w9WgXcQ",
            isSubtopic: false,
          },
        ],
      },
      file: { originalName: "aula.md" },
    });
    expect(res.slides[0].content).not.toContain("md-video-embed");
    expect(res.slides[0].content).toContain("https://youtu.be/dQw4w9WgXcQ");
  });
});
