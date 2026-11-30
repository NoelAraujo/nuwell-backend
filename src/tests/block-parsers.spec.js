import { describe, it, expect } from "vitest";

import {
  parseQuizDefinition,
  parsePoolDefinition,
  parseFigureDefinition,
  parseFigureDirectiveOptions,
  parseClockDefinition,
} from "../utils/block-parsers.js";

describe("parseQuizDefinition", () => {
  it("parses valid quiz with question and options", () => {
    const input = `What is 2+2?
- [x] 4
- [ ] 5
- [ ] 3`;
    const result = parseQuizDefinition(input);

    expect(result).not.toBeNull();
    expect(result.question).toBe("What is 2+2?");
    expect(result.options).toHaveLength(3);
    expect(result.options[0]).toEqual({ text: "4", isCorrect: true });
    expect(result.options[1]).toEqual({ text: "5", isCorrect: false });
    expect(result.options[2]).toEqual({ text: "3", isCorrect: false });
  });

  it("returns null when question is missing", () => {
    const input = `- [x] Option 1
- [ ] Option 2`;
    expect(parseQuizDefinition(input)).toBeNull();
  });

  it("returns null when fewer than 2 options", () => {
    const input = `Question?
- [x] Only one`;
    expect(parseQuizDefinition(input)).toBeNull();
  });

  it("returns null when Q: prefix is used (reserved format)", () => {
    const input = `Q: What is this?
- [x] A
- [ ] B`;
    expect(parseQuizDefinition(input)).toBeNull();
  });

  it("handles multiline question content", () => {
    const input = `Calculate the derivative of f(x) = x²
using the power rule.

- [x] 2x
- [ ] x
- [ ] x²`;
    const result = parseQuizDefinition(input);

    expect(result).not.toBeNull();
    expect(result.question).toContain("Calculate the derivative");
    expect(result.question).toContain("using the power rule");
  });

  it("handles mixed case checkboxes", () => {
    const input = `Question?
- [X] Correct
- [x] Also correct
- [ ] Wrong`;
    const result = parseQuizDefinition(input);

    expect(result).not.toBeNull();
    expect(result.options.filter((o) => o.isCorrect)).toHaveLength(2);
  });

  it("handles empty input", () => {
    expect(parseQuizDefinition("")).toBeNull();
    expect(parseQuizDefinition(null)).toBeNull();
    expect(parseQuizDefinition(undefined)).toBeNull();
  });
});

describe("parsePoolDefinition", () => {
  it("parses valid pool/enquete with question and options", () => {
    const input = `Qual sua cor favorita?
- [ ] Vermelho
- [ ] Azul
- [ ] Verde`;
    const result = parsePoolDefinition(input);

    expect(result).not.toBeNull();
    expect(result.question).toBe("Qual sua cor favorita?");
    expect(result.options).toHaveLength(3);
    expect(result.options[0]).toEqual({ text: "Vermelho" });
    expect(result.options[1]).toEqual({ text: "Azul" });
    expect(result.options[2]).toEqual({ text: "Verde" });
  });

  it("returns null when question is missing", () => {
    const input = `- [ ] Option 1
- [ ] Option 2`;
    expect(parsePoolDefinition(input)).toBeNull();
  });

  it("returns null when fewer than 2 options", () => {
    const input = `Question?
- [ ] Only one`;
    expect(parsePoolDefinition(input)).toBeNull();
  });

  it("handles Q: prefix rejection same as quiz", () => {
    const input = `Q: What is this?
- [ ] A
- [ ] B`;
    expect(parsePoolDefinition(input)).toBeNull();
  });

  it("handles empty input", () => {
    expect(parsePoolDefinition("")).toBeNull();
    expect(parsePoolDefinition(null)).toBeNull();
  });
});

describe("parseFigureDirectiveOptions", () => {
  it("extracts id from #id syntax", () => {
    const result = parseFigureDirectiveOptions("{ #fig:intro }");
    expect(result.id).toBe("fig:intro");
  });

  it("extracts id from #id without braces", () => {
    const result = parseFigureDirectiveOptions("#fig:diagram");
    expect(result.id).toBe("fig:diagram");
  });

  it("returns empty id for no options", () => {
    const result = parseFigureDirectiveOptions("");
    expect(result.id).toBe("");
  });

  it("returns empty id for invalid format", () => {
    const result = parseFigureDirectiveOptions("invalid");
    expect(result.id).toBe("");
  });

  it("handles null/undefined input", () => {
    expect(parseFigureDirectiveOptions(null).id).toBe("");
    expect(parseFigureDirectiveOptions(undefined).id).toBe("");
  });
});

describe("parseFigureDefinition", () => {
  it("parses valid figure with image and caption", () => {
    const input = `![Alt text](image.png)
Figure caption here`;
    const result = parseFigureDefinition(input, {});

    expect(result).not.toBeNull();
    expect(result.alt).toBe("Alt text");
    expect(result.src).toBe("image.png");
    expect(result.caption).toBe("Figure caption here");
  });

  it("parses figure with source attribution", () => {
    const input = `![Diagram](diagram.svg)
System architecture diagram

Fonte: Internal documentation`;
    const result = parseFigureDefinition(input, {});

    expect(result).not.toBeNull();
    expect(result.source).toBe("Internal documentation");
    expect(result.sourceLabel).toBe("fonte");
  });

  it("parses figure with English source label", () => {
    const input = `![Chart](chart.png)
Data visualization

Source: Research paper`;
    const result = parseFigureDefinition(input, {});

    expect(result).not.toBeNull();
    expect(result.source).toBe("Research paper");
    expect(result.sourceLabel).toBe("source");
  });

  it("returns null when image is missing", () => {
    const input = `Just a caption without image`;
    expect(parseFigureDefinition(input, {})).toBeNull();
  });

  it("returns null when caption is missing", () => {
    const input = `![Image](image.png)`;
    expect(parseFigureDefinition(input, {})).toBeNull();
  });

  it("returns null when src is empty in image syntax", () => {
    const input = `![]( )
Caption here`;
    expect(parseFigureDefinition(input, {})).toBeNull();
  });

  it("uses default alt when not provided", () => {
    const input = `![](image.png)
Caption`;
    const result = parseFigureDefinition(input, {});
    expect(result).not.toBeNull();
    expect(result.alt).toBe("imagem");
  });

  it("preserves id from options", () => {
    const input = `![Alt](img.png)
Caption`;
    const result = parseFigureDefinition(input, { id: "fig:test" });
    expect(result.id).toBe("fig:test");
  });
});

describe("parseClockDefinition", () => {
  it("parses valid clock with duration", () => {
    const input = `duration: 5
title: Timer`;
    const result = parseClockDefinition(input, "timer");

    expect(result).not.toBeNull();
    expect(result.duration).toBe(5);
    expect(result.mode).toBe("timer");
    expect(result.title).toBe("Timer");
  });

  it("parses clock in activity mode with bullets", () => {
    const input = `duration: 10
title: Activity
note: Do this exercise
kicker: Important
- First step
- Second step
- Third step`;
    const result = parseClockDefinition(input, "activity");

    expect(result).not.toBeNull();
    expect(result.mode).toBe("activity");
    expect(result.bullets).toHaveLength(3);
    expect(result.note).toBe("Do this exercise");
    expect(result.kicker).toBe("Important");
  });

  it("parses clock in break mode", () => {
    const input = `duration: 3
title: Coffee Break`;
    const result = parseClockDefinition(input, "break");

    expect(result).not.toBeNull();
    expect(result.mode).toBe("break");
    expect(result.duration).toBe(3);
  });

  it("returns null when duration is missing", () => {
    const input = `title: No duration`;
    expect(parseClockDefinition(input, "timer")).toBeNull();
  });

  it("returns null when duration is invalid (below 1)", () => {
    const input = `duration: 0`;
    expect(parseClockDefinition(input, "timer")).toBeNull();
  });

  it("returns null when duration is invalid (above 180)", () => {
    const input = `duration: 200`;
    expect(parseClockDefinition(input, "timer")).toBeNull();
  });

  it("defaults to timer mode when invalid mode provided", () => {
    const input = `duration: 5`;
    const result = parseClockDefinition(input, "invalid");
    expect(result.mode).toBe("timer");
  });

  it("limits bullets to 4 items", () => {
    const input = `duration: 5
- Bullet 1
- Bullet 2
- Bullet 3
- Bullet 4
- Bullet 5
- Bullet 6`;
    const result = parseClockDefinition(input, "activity");
    expect(result.bullets).toHaveLength(4);
  });

  it("truncates title to 160 chars", () => {
    const longTitle = "a".repeat(200);
    const input = `duration: 5
title: ${longTitle}`;
    const result = parseClockDefinition(input, "timer");
    expect(result.title).toHaveLength(160);
  });

  it("truncates note to 320 chars", () => {
    const longNote = "b".repeat(400);
    const input = `duration: 5
note: ${longNote}`;
    const result = parseClockDefinition(input, "timer");
    expect(result.note).toHaveLength(320);
  });

  it("handles empty input", () => {
    expect(parseClockDefinition("", "timer")).toBeNull();
    expect(parseClockDefinition(null, "timer")).toBeNull();
  });
});
