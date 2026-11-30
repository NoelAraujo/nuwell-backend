import { describe, it, expect } from "vitest";

import { parseStructuredBlocks } from "../parsers/structured-blocks.js";
import { OPEN_RESPONSE_DEFAULT_MAX_LENGTH } from "../utils/live-activity-defaults.js";

describe("parseStructuredBlocks", () => {
  describe("quiz directive", () => {
    it("parses valid quiz block", () => {
      const input = `:::quiz
What is the capital of France?
- [x] Paris
- [ ] London
- [ ] Berlin
:::`;
      const result = parseStructuredBlocks(input);

      expect(result).toHaveLength(1);
      expect(result[0].type).toBe("quiz");
      expect(result[0].question).toBe("What is the capital of France?");
      expect(result[0].options).toHaveLength(3);
      expect(result[0].rawContent).toContain(":::quiz");
    });

    it("parses quiz with multiline question", () => {
      const input = `:::quiz
Calculate the integral of f(x) = x²
from 0 to 1.

- [x] 1/3
- [ ] 1/2
- [ ] 1
:::`;
      const result = parseStructuredBlocks(input);

      expect(result).toHaveLength(1);
      expect(result[0].type).toBe("quiz");
      expect(result[0].question).toContain("Calculate the integral");
    });

    it("falls back to markdown when quiz has no question", () => {
      const input = `:::quiz
- [x] Only option
:::`;
      const result = parseStructuredBlocks(input);

      expect(result).toHaveLength(1);
      expect(result[0].type).toBe("markdown");
      expect(result[0].content).toContain(":::quiz");
    });

    it("falls back to markdown when quiz has only one option", () => {
      const input = `:::quiz
Question?
- [x] Only one
:::`;
      const result = parseStructuredBlocks(input);

      expect(result).toHaveLength(1);
      expect(result[0].type).toBe("markdown");
    });
  });

  describe("pool/enquete directive", () => {
    it("parses pool directive", () => {
      const input = `:::pool
Qual sua opinião?
- [ ] Concordo
- [ ] Discordo
- [ ] Não sei
:::`;
      const result = parseStructuredBlocks(input);

      expect(result).toHaveLength(1);
      expect(result[0].type).toBe("pool");
      expect(result[0].question).toBe("Qual sua opinião?");
      expect(result[0].options).toHaveLength(3);
    });

    it("parses enquete as pool (Portuguese alias)", () => {
      const input = `:::enquete
Você prefere?
- [ ] Opção A
- [ ] Opção B
:::`;
      const result = parseStructuredBlocks(input);

      expect(result).toHaveLength(1);
      expect(result[0].type).toBe("pool");
    });

    it("falls back to markdown when pool has insufficient options", () => {
      const input = `:::pool
Pergunta?
- [ ] Apenas uma
:::`;
      const result = parseStructuredBlocks(input);

      expect(result).toHaveLength(1);
      expect(result[0].type).toBe("markdown");
    });
  });

  describe("open-response directive", () => {
    it("parses open-response block", () => {
      const input = `:::open-response
Descreva o processo de fotossíntese.
:::`;
      const result = parseStructuredBlocks(input);

      expect(result).toHaveLength(1);
      expect(result[0].type).toBe("open-response");
      expect(result[0].prompt).toBe("Descreva o processo de fotossíntese.");
      expect(result[0].inputType).toBe("text");
      expect(result[0].maxLength).toBe(OPEN_RESPONSE_DEFAULT_MAX_LENGTH);
    });

    it("handles multiline prompt", () => {
      const input = `:::open-response
Explique passo a passo:
1. Primeiro
2. Segundo
3. Terceiro
:::`;
      const result = parseStructuredBlocks(input);

      expect(result).toHaveLength(1);
      expect(result[0].type).toBe("open-response");
      expect(result[0].prompt).toContain("Explique passo a passo");
    });

    it("returns empty array when open-response is empty (no prompt)", () => {
      const input = `:::open-response
:::`;
      const result = parseStructuredBlocks(input);

      // Empty open-response produces no blocks (flushOpenResponse returns early)
      expect(result).toHaveLength(0);
    });
  });

  describe("figure directive", () => {
    it("parses figure with id", () => {
      const input = `:::figure { #fig:intro }
![Diagram](diagram.png)
System architecture overview
:::`;
      const result = parseStructuredBlocks(input);

      expect(result).toHaveLength(1);
      expect(result[0].type).toBe("figure");
      expect(result[0].id).toBe("fig:intro");
      expect(result[0].src).toBe("diagram.png");
      expect(result[0].caption).toBe("System architecture overview");
    });

    it("parses figure without id", () => {
      const input = `:::figure
![Chart](chart.png)
Data visualization
:::`;
      const result = parseStructuredBlocks(input);

      expect(result).toHaveLength(1);
      expect(result[0].type).toBe("figure");
      expect(result[0].id).toBe("");
    });

    it("falls back to markdown when figure has no image", () => {
      const input = `:::figure
Just text without image
:::`;
      const result = parseStructuredBlocks(input);

      expect(result).toHaveLength(1);
      expect(result[0].type).toBe("markdown");
    });

    it("falls back to markdown when figure has no caption", () => {
      const input = `:::figure
![Image](image.png)
:::`;
      const result = parseStructuredBlocks(input);

      expect(result).toHaveLength(1);
      expect(result[0].type).toBe("markdown");
    });
  });

  describe("clock directive", () => {
    it("parses clock in timer mode (default)", () => {
      const input = `:::clock
duration: 5
title: Cronômetro
:::`;
      const result = parseStructuredBlocks(input);

      expect(result).toHaveLength(1);
      expect(result[0].type).toBe("clock");
      expect(result[0].mode).toBe("timer");
      expect(result[0].duration).toBe(5);
    });

    it("parses clock in activity mode", () => {
      const input = `:::clock mode=activity
duration: 10
title: Exercício
- Step 1
- Step 2
:::`;
      const result = parseStructuredBlocks(input);

      expect(result).toHaveLength(1);
      expect(result[0].type).toBe("clock");
      expect(result[0].mode).toBe("activity");
      expect(result[0].bullets).toHaveLength(2);
    });

    it("parses clock in break mode", () => {
      const input = `:::clock mode=break
duration: 3
title: Pausa
:::`;
      const result = parseStructuredBlocks(input);

      expect(result).toHaveLength(1);
      expect(result[0].type).toBe("clock");
      expect(result[0].mode).toBe("break");
    });

    it("creates clock block with null duration when missing", () => {
      const input = `:::clock
title: No duration
:::`;
      const result = parseStructuredBlocks(input);

      // parseClockBlock always returns clock type, even with invalid duration
      expect(result).toHaveLength(1);
      expect(result[0].type).toBe("clock");
      expect(result[0].duration).toBeNull();
    });

    it("creates clock block with null duration when invalid", () => {
      const input = `:::clock
duration: 0
:::`;
      const result = parseStructuredBlocks(input);

      // parseClockBlock always returns clock type, even with invalid duration
      expect(result).toHaveLength(1);
      expect(result[0].type).toBe("clock");
      expect(result[0].duration).toBeNull();
    });
  });

  describe("header directive", () => {
    it("parses header with title", () => {
      const input = `:::header
Título: Aula de Matemática
Nome: João Silva
Instituição: Universidade
Email: joao@email.com
:::`;
      const result = parseStructuredBlocks(input);

      expect(result).toHaveLength(1);
      expect(result[0].type).toBe("header");
      expect(result[0].data.title).toBe("Aula de Matemática");
      expect(result[0].data.name).toBe("João Silva");
      expect(result[0].data.institution).toBe("Universidade");
      expect(result[0].data.email).toBe("joao@email.com");
    });

    it("parses header with English field names", () => {
      const input = `:::header
title: Math Lesson
name: John Doe
institution: University
email: john@example.com
:::`;
      const result = parseStructuredBlocks(input);

      expect(result).toHaveLength(1);
      expect(result[0].data.title).toBe("Math Lesson");
    });

    it("returns empty array when header is empty (no content)", () => {
      const input = `:::header
:::`;
      const result = parseStructuredBlocks(input);

      // flushHeader returns early when raw is empty
      expect(result).toHaveLength(0);
    });
  });

  describe("tikz directive", () => {
    it("parses tikz in render mode (default)", () => {
      const input = `:::tikz
\\draw (0,0) circle (1cm);
:::`;
      const result = parseStructuredBlocks(input);

      expect(result).toHaveLength(1);
      expect(result[0].type).toBe("markdown");
    });

    it("parses tikz in typing mode", () => {
      const input = `:::tikz mode=typing
\\draw (0,0) -- (1,1);
:::`;
      const result = parseStructuredBlocks(input);

      expect(result).toHaveLength(1);
      expect(result[0].type).toBe("tikz-typing");
      expect(result[0].tikzCode).toContain("\\draw");
    });

    it("extracts tikz code from fenced block", () => {
      const input = `:::tikz mode=typing
\`\`\`tikz
\\draw (0,0) rectangle (2,1);
\`\`\`
:::`;
      const result = parseStructuredBlocks(input);

      expect(result).toHaveLength(1);
      expect(result[0].type).toBe("tikz-typing");
      expect(result[0].tikzCode).toBe("\\draw (0,0) rectangle (2,1);");
    });
  });

  describe("mixed content", () => {
    it("parses multiple blocks in sequence", () => {
      const input = `# Introduction

Some intro text.

:::quiz
Question?
- [x] A
- [ ] B
:::

More text after.

:::figure { #fig:1 }
![Img](img.png)
Caption
:::

Final paragraph.`;
      const result = parseStructuredBlocks(input);

      // The parser creates separate markdown blocks for each segment
      expect(result.length).toBeGreaterThanOrEqual(4);
      expect(result.some((b) => b.type === "markdown")).toBe(true);
      expect(result.some((b) => b.type === "quiz")).toBe(true);
      expect(result.some((b) => b.type === "figure")).toBe(true);
    });

    it("handles unclosed directives as markdown", () => {
      const input = `:::quiz
Question?
- [x] A
- [ ] B`;
      const result = parseStructuredBlocks(input);

      expect(result).toHaveLength(1);
      expect(result[0].type).toBe("markdown");
      expect(result[0].content).toContain(":::quiz");
    });

    it("handles slide separators (--- and --)", () => {
      const input = `# Slide 1

Content 1

---

# Slide 2

Content 2

--

Subtopic content`;
      const result = parseStructuredBlocks(input);

      expect(result).toHaveLength(1);
      expect(result[0].type).toBe("markdown");
      expect(result[0].content).toContain("Slide 1");
    });
  });

  describe("edge cases", () => {
    it("handles empty input", () => {
      expect(parseStructuredBlocks("")).toHaveLength(0);
      expect(parseStructuredBlocks(null)).toHaveLength(0);
      expect(parseStructuredBlocks(undefined)).toHaveLength(0);
    });

    it("handles CRLF line endings", () => {
      const input = ":::quiz\r\nQuestion?\r\n- [x] A\r\n- [ ] B\r\n:::";
      const result = parseStructuredBlocks(input);

      expect(result).toHaveLength(1);
      expect(result[0].type).toBe("quiz");
    });

    it("preserves rawContent for all block types", () => {
      const input = `:::quiz
Q?
- [x] A
- [ ] B
:::

:::pool
P?
- [ ] A
- [ ] B
:::`;
      const result = parseStructuredBlocks(input);

      expect(result[0].rawContent).toContain(":::quiz");
      expect(result[1].rawContent).toContain(":::pool");
    });
  });
});
