import { describe, it, expect } from "vitest";

import { markdownAdapter } from "../parsers/formats/markdown/markdown-adapter.js";
import { OPEN_RESPONSE_DEFAULT_MAX_LENGTH } from "../utils/live-activity-defaults.js";

describe("markdownAdapter - intermediate markdown to slide conversion", () => {
  const createMockFile = (overrides = {}) => ({
    originalName: "test.md",
    extension: "md",
    mimeType: "text/markdown",
    ...overrides,
  });

  describe("probe", () => {
    it("accepts .md files", async () => {
      const file = createMockFile({ extension: "md" });
      expect(await markdownAdapter.probe({ file })).toBe(true);
    });

    it("accepts .markdown files", async () => {
      const file = createMockFile({ extension: "markdown" });
      expect(await markdownAdapter.probe({ file })).toBe(true);
    });

    it("accepts text/markdown mime type", async () => {
      const file = createMockFile({
        extension: "txt",
        mimeType: "text/markdown",
      });
      expect(await markdownAdapter.probe({ file })).toBe(true);
    });

    it("rejects non-markdown files", async () => {
      const file = createMockFile({ extension: "txt", mimeType: "text/plain" });
      expect(await markdownAdapter.probe({ file })).toBe(false);
    });
  });

  describe("ingest", () => {
    it("converts buffer to string content", async () => {
      const buffer = Buffer.from("# Hello World");
      const result = await markdownAdapter.ingest({ buffer });

      expect(result.rawContent).toBe("# Hello World");
    });

    it("handles empty buffer", async () => {
      const result = await markdownAdapter.ingest({ buffer: Buffer.alloc(0) });
      expect(result.rawContent).toBe("");
    });

    it("handles null buffer", async () => {
      const result = await markdownAdapter.ingest({ buffer: null });
      expect(result.rawContent).toBe("");
    });
  });

  describe("parse", () => {
    it("splits content into parts by slide separators", async () => {
      const ingestion = {
        rawContent: `# Slide 1

Content 1

---

# Slide 2

Content 2`,
      };
      const result = await markdownAdapter.parse({ ingestion });

      expect(result.parts).toHaveLength(2);
      expect(result.parts[0].content).toContain("Slide 1");
      expect(result.parts[1].content).toContain("Slide 2");
      expect(result.parts[0].isSubtopic).toBe(false);
      expect(result.parts[1].isSubtopic).toBe(false);
    });

    it("identifies subtopic slides with -- separator", async () => {
      const ingestion = {
        rawContent: `# Main

---

# Subtopic

--

Subtopic content`,
      };
      const result = await markdownAdapter.parse({ ingestion });

      expect(result.parts).toHaveLength(3);
      expect(result.parts[2].isSubtopic).toBe(true);
    });

    it("parses blocks within parts", async () => {
      const ingestion = {
        rawContent: `:::quiz
Question?
- [x] A
- [ ] B
:::`,
      };
      const result = await markdownAdapter.parse({ ingestion });

      expect(result.parts).toHaveLength(1);
      expect(result.parts[0].blocks).toHaveLength(1);
      expect(result.parts[0].blocks[0].type).toBe("quiz");
    });

    it("handles empty content", async () => {
      const result = await markdownAdapter.parse({
        ingestion: { rawContent: "" },
      });
      // Empty content still creates one part with empty content
      expect(result.parts).toHaveLength(1);
      expect(result.parts[0].content).toBe("");
    });
  });

  describe("normalize - slide conversion", () => {
    it("converts markdown-only content to slide", async () => {
      const parsed = {
        parts: [
          {
            content: "# Introduction\n\nWelcome to the lesson.",
            blocks: [
              {
                type: "markdown",
                content: "# Introduction\n\nWelcome to the lesson.",
              },
            ],
          },
        ],
      };
      const file = createMockFile();
      const result = await markdownAdapter.normalize({ parsed, file });

      expect(result.title).toBe("test.md");
      expect(result.slides).toHaveLength(1);
      expect(result.slides[0].type).toBe("markdown");
      expect(result.slides[0].content).toContain("# Introduction");
    });

    it("converts quiz block to inline activity slide", async () => {
      const parsed = {
        parts: [
          {
            content: `:::quiz
What is 2+2?
- [x] 4
- [ ] 5
- [ ] 3
:::`,
            blocks: [
              {
                type: "quiz",
                question: "What is 2+2?",
                options: [
                  { id: "a", text: "4", correct: true },
                  { id: "b", text: "5", correct: false },
                  { id: "c", text: "3", correct: false },
                ],
                rawContent: ":::\nWhat is 2+2?\n- [x] 4\n- [ ] 5\n- [ ] 3\n:::",
              },
            ],
          },
        ],
      };
      const file = createMockFile();
      const result = await markdownAdapter.normalize({ parsed, file });

      expect(result.slides).toHaveLength(1);
      expect(result.slides[0].type).toBe("markdown");
      expect(result.slides[0].inlineActivities).toHaveLength(1);
      expect(result.slides[0].inlineActivities[0].type).toBe("quiz");
      expect(result.slides[0].inlineActivities[0].questionHtml).toContain(
        "2+2",
      );
    });

    it("converts pool block to inline activity slide", async () => {
      const parsed = {
        parts: [
          {
            content: `:::pool
Qual sua cor favorita?
- [ ] Vermelho
- [ ] Azul
:::`,
            blocks: [
              {
                type: "pool",
                question: "Qual sua cor favorita?",
                options: [
                  { id: "a", text: "Vermelho" },
                  { id: "b", text: "Azul" },
                ],
                rawContent:
                  ":::\nQual sua cor favorita?\n- [ ] Vermelho\n- [ ] Azul\n:::",
              },
            ],
          },
        ],
      };
      const file = createMockFile();
      const result = await markdownAdapter.normalize({ parsed, file });

      expect(result.slides).toHaveLength(1);
      expect(result.slides[0].inlineActivities).toHaveLength(1);
      expect(result.slides[0].inlineActivities[0].type).toBe("pool");
    });

    it("converts open-response block to inline activity slide", async () => {
      const parsed = {
        parts: [
          {
            content: `:::open-response
Descreva o processo.
:::`,
            blocks: [
              {
                type: "open-response",
                prompt: "Descreva o processo.",
                inputType: "text",
                maxLength: OPEN_RESPONSE_DEFAULT_MAX_LENGTH,
                rawContent: ":::\nDescreva o processo.\n:::",
              },
            ],
          },
        ],
      };
      const file = createMockFile();
      const result = await markdownAdapter.normalize({ parsed, file });

      expect(result.slides).toHaveLength(1);
      expect(result.slides[0].inlineActivities).toHaveLength(1);
      expect(result.slides[0].inlineActivities[0].type).toBe("open-response");
    });

    it("converts figure block to slide with HTML", async () => {
      const parsed = {
        parts: [
          {
            content: `:::figure { #fig:1 }
![Diagram](diagram.png)
System architecture
:::`,
            blocks: [
              {
                type: "figure",
                id: "fig:1",
                src: "diagram.png",
                alt: "Diagram",
                caption: "System architecture",
                rawContent:
                  ":::\n![Diagram](diagram.png)\nSystem architecture\n:::",
              },
            ],
          },
        ],
      };
      const file = createMockFile();
      const result = await markdownAdapter.normalize({ parsed, file });

      expect(result.slides).toHaveLength(1);
      expect(result.slides[0].type).toBe("markdown");
      expect(result.slides[0].content).toContain('class="md-figure"');
    });

    it("converts clock block to dedicated clock slide", async () => {
      const parsed = {
        parts: [
          {
            content: `:::clock
duration: 5
title: Timer
:::`,
            blocks: [
              {
                type: "clock",
                mode: "timer",
                duration: 5,
                title: "Timer",
                rawContent: ":::\nduration: 5\ntitle: Timer\n:::",
              },
            ],
          },
        ],
      };
      const file = createMockFile();
      const result = await markdownAdapter.normalize({ parsed, file });

      expect(result.slides).toHaveLength(1);
      expect(result.slides[0].type).toBe("clock");
      expect(result.slides[0].clock.duration).toBe(300); // 5 minutes in seconds
      expect(result.slides[0].clock.mode).toBe("timer");
    });

    it("converts clock in activity mode with bullets", async () => {
      const parsed = {
        parts: [
          {
            content: `:::clock mode=activity
duration: 10
title: Exercise
- Step 1
- Step 2
:::`,
            blocks: [
              {
                type: "clock",
                mode: "activity",
                duration: 10,
                title: "Exercise",
                bullets: ["Step 1", "Step 2"],
                rawContent:
                  ":::\nduration: 10\ntitle: Exercise\n- Step 1\n- Step 2\n:::",
              },
            ],
          },
        ],
      };
      const file = createMockFile();
      const result = await markdownAdapter.normalize({ parsed, file });

      expect(result.slides).toHaveLength(1);
      expect(result.slides[0].type).toBe("clock");
      expect(result.slides[0].clock.bullets).toHaveLength(2);
    });

    it("extracts title from header block", async () => {
      const parsed = {
        parts: [
          {
            content: `:::header
Título: Aula de Física
:::

# Slide 1`,
            blocks: [
              {
                type: "header",
                data: { title: "Aula de Física" },
                rawContent: ":::\nTítulo: Aula de Física\n:::",
              },
              { type: "markdown", content: "# Slide 1" },
            ],
          },
        ],
      };
      const file = createMockFile();
      const result = await markdownAdapter.normalize({ parsed, file });

      expect(result.title).toBe("Aula de Física");
    });

    it("emits canonical coverMetadata from a header block", async () => {
      const file = createMockFile();
      const raw = [
        ":::header",
        "institution: ITA",
        "name: Noel",
        "title: Nuwell.app",
        "email: noel@ita.br",
        ":::",
        "",
        "# Slide 1",
      ].join("\n");

      const ingestion = await markdownAdapter.ingest({
        file,
        buffer: Buffer.from(raw, "utf8"),
      });
      const parsed = await markdownAdapter.parse({ file, ingestion });
      const result = await markdownAdapter.normalize({ parsed, file });

      expect(result.coverMetadata).toEqual({
        title: "Nuwell.app",
        professorName: "Noel",
        institutionName: "ITA",
        professorEmail: "noel@ita.br",
      });
    });

    it("omits empty header fields from coverMetadata", async () => {
      const file = createMockFile();
      const raw = [
        ":::header",
        "institution: ITA",
        ":::",
        "",
        "# Slide 1",
      ].join("\n");

      const ingestion = await markdownAdapter.ingest({
        file,
        buffer: Buffer.from(raw, "utf8"),
      });
      const parsed = await markdownAdapter.parse({ file, ingestion });
      const result = await markdownAdapter.normalize({ parsed, file });

      expect(result.coverMetadata).toEqual({ institutionName: "ITA" });
      expect(result.coverMetadata).not.toHaveProperty("professorName");
      expect(result.coverMetadata).not.toHaveProperty("title");
    });

    it("does not emit coverMetadata without a header block", async () => {
      const parsed = {
        parts: [
          {
            content: "# Slide 1",
            blocks: [{ type: "markdown", content: "# Slide 1" }],
          },
        ],
      };
      const file = createMockFile();
      const result = await markdownAdapter.normalize({ parsed, file });

      expect(result.coverMetadata).toBeUndefined();
    });

    it("handles multiple slides in sequence", async () => {
      const parsed = {
        parts: [
          {
            content: "# Slide 1",
            blocks: [{ type: "markdown", content: "# Slide 1" }],
          },
          {
            content: "# Slide 2",
            blocks: [{ type: "markdown", content: "# Slide 2" }],
          },
        ],
      };
      const file = createMockFile();
      const result = await markdownAdapter.normalize({ parsed, file });

      expect(result.slides).toHaveLength(2);
      expect(result.slides[0].order).toBe(0);
      expect(result.slides[1].order).toBe(1000);
    });

    it("preserves isSubtopic flag on slides", async () => {
      const parsed = {
        parts: [
          {
            content: "# Main",
            blocks: [{ type: "markdown", content: "# Main" }],
            isSubtopic: false,
          },
          {
            content: "# Subtopic",
            blocks: [{ type: "markdown", content: "# Subtopic" }],
            isSubtopic: true,
          },
        ],
      };
      const file = createMockFile();
      const result = await markdownAdapter.normalize({ parsed, file });

      expect(result.slides[0].isSubtopic).toBe(false);
      expect(result.slides[1].isSubtopic).toBe(true);
    });
  });

  describe("collectAssets", () => {
    it("collects image assets from markdown", async () => {
      const parsed = {
        parts: [
          {
            content: "![Img1](image1.png)\n![Img2](image2.jpg)",
            blocks: [
              {
                type: "markdown",
                content: "![Img1](image1.png)\n![Img2](image2.jpg)",
              },
            ],
          },
        ],
      };
      const result = await markdownAdapter.collectAssets({ parsed });

      expect(result).toHaveLength(2);
      expect(result.map((a) => a.name)).toContain("image1.png");
      expect(result.map((a) => a.name)).toContain("image2.jpg");
    });

    it("collects assets from quiz questions", async () => {
      const parsed = {
        parts: [
          {
            content: "Question with ![img](qimg.png)?",
            blocks: [
              {
                type: "quiz",
                question: "Question with ![img](qimg.png)?",
                options: [
                  { id: "a", text: "A" },
                  { id: "b", text: "B" },
                ],
              },
            ],
          },
        ],
      };
      const result = await markdownAdapter.collectAssets({ parsed });

      expect(result.map((a) => a.name)).toContain("qimg.png");
    });

    it("collects assets from figure blocks", async () => {
      const parsed = {
        parts: [
          {
            content: ":::\n![](fig.png)\nCaption\n:::",
            blocks: [
              {
                type: "figure",
                src: "fig.png",
                alt: "Fig",
                caption: "Caption",
              },
            ],
          },
        ],
      };
      const result = await markdownAdapter.collectAssets({ parsed });

      expect(result.map((a) => a.name)).toContain("fig.png");
    });

    it("returns empty array for content without assets", async () => {
      const parsed = {
        parts: [
          {
            content: "Plain text without images",
            blocks: [
              { type: "markdown", content: "Plain text without images" },
            ],
          },
        ],
      };
      const result = await markdownAdapter.collectAssets({ parsed });

      expect(result).toHaveLength(0);
    });
  });

  describe("emitDiagnostics", () => {
    it("returns empty diagnostics array", async () => {
      const result = await markdownAdapter.emitDiagnostics();
      expect(result).toEqual([]);
    });
  });

  describe("standalone URL -> image transformation", () => {
    it("transforms a line that is only a URL into markdown image syntax", async () => {
      const parsed = await markdownAdapter.parse({
        ingestion: { rawContent: "https://imgur.com/foo" },
      });
      expect(parsed.parts[0].content).toBe(
        "![https://imgur.com/foo](https://imgur.com/foo)",
      );
    });

    it("preserves URL inside text without promoting it to image", async () => {
      const parsed = await markdownAdapter.parse({
        ingestion: { rawContent: "Veja https://imgur.com/foo para detalhes" },
      });
      expect(parsed.parts[0].content).toBe(
        "Veja https://imgur.com/foo para detalhes",
      );
    });

    it("does not promote URL with trailing punctuation", async () => {
      const parsed = await markdownAdapter.parse({
        ingestion: { rawContent: "Veja https://imgur.com/foo." },
      });
      // Markdown line is "Veja https://imgur.com/foo." - trailing dot, not
      // standalone, no transformation.
      expect(parsed.parts[0].content).toBe("Veja https://imgur.com/foo.");
    });

    it("does not promote URL surrounded by markdown formatting", async () => {
      const parsed = await markdownAdapter.parse({
        ingestion: { rawContent: "**https://imgur.com/foo**" },
      });
      expect(parsed.parts[0].content).toBe("**https://imgur.com/foo**");
    });

    it("does not promote URL inside fenced code block", async () => {
      const parsed = await markdownAdapter.parse({
        ingestion: {
          rawContent: ["```", "https://imgur.com/foo", "```"].join("\n"),
        },
      });
      expect(parsed.parts[0].content).toBe(
        ["```", "https://imgur.com/foo", "```"].join("\n"),
      );
    });

    it("promotes a bare local image path to image syntax", async () => {
      const parsed = await markdownAdapter.parse({
        ingestion: { rawContent: "diagram.png" },
      });
      expect(parsed.parts[0].content).toBe("![diagram.png](diagram.png)");
    });

    it("exposes the URL via collectAssets so the resolver downloads it", async () => {
      const parsed = await markdownAdapter.parse({
        ingestion: { rawContent: "https://imgur.com/foo" },
      });
      const assets = await markdownAdapter.collectAssets({ parsed });
      const names = assets.map((a) => a.name);
      expect(names).toContain("https://imgur.com/foo");
    });
  });
});
