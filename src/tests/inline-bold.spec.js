import { describe, it, expect } from "vitest";

import { buildInlineBoldText } from "../parsers/formats/shared/inline-bold.js";

describe("buildInlineBoldText", () => {
  it("marca só os trechos em negrito, com o espaço fora do marcador", () => {
    expect(
      buildInlineBoldText([
        { text: "A velocidade", bold: false },
        { text: " média ", bold: true },
        { text: "é alta", bold: false },
      ]),
    ).toBe("A velocidade **média** é alta");
  });

  it("funde negritos vizinhos separados só por espaço", () => {
    expect(
      buildInlineBoldText([
        { text: "Lei", bold: true },
        { text: " ", bold: false },
        { text: "de Ohm", bold: true },
        { text: ": V = RI", bold: false },
      ]),
    ).toBe("**Lei de Ohm**: V = RI");
  });

  it("fecha e reabre o negrito em cada linha", () => {
    expect(
      buildInlineBoldText([
        { text: "um\ndois", bold: true },
        { text: " fim", bold: false },
      ]),
    ).toBe("**um**\n**dois** fim");
  });

  it("não gera richText sem negrito ou com tudo em negrito", () => {
    expect(buildInlineBoldText([{ text: "normal", bold: false }])).toBe("");
    expect(
      buildInlineBoldText([
        { text: "tudo", bold: true },
        { text: " ", bold: false },
        { text: "negrito", bold: true },
      ]),
    ).toBe("");
  });
});
