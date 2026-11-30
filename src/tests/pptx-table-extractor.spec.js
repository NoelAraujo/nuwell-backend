import { describe, expect, it } from "vitest";

import {
  extractTableRowsWithAlignment,
  normalizeLayoutBounds,
} from "../parsers/formats/pptx/table-extractor.js";

function makeCell(text, align) {
  const paragraph = {
    ...(align ? { "a:pPr": { "@_algn": align } } : {}),
    "a:r": {
      "a:t": text,
    },
  };

  return {
    "a:txBody": {
      "a:p": [paragraph],
    },
  };
}

describe("PPTX table extractor helpers", () => {
  it("normalizes table rows and infers the first explicit alignment per column", () => {
    const tableNode = {
      "a:tr": [
        {
          "a:tc": [makeCell("Nome", "ctr"), makeCell("Valor")],
        },
        {
          "a:tc": [makeCell("Alice")],
        },
        {
          "a:tc": [makeCell("Bob"), makeCell("42", "r")],
        },
      ],
    };

    expect(extractTableRowsWithAlignment(tableNode)).toEqual({
      rows: [
        ["Nome", "Valor"],
        ["Alice", ""],
        ["Bob", "42"],
      ],
      columnAlignments: ["center", "right"],
    });
  });

  it("normalizes layout bounds into clamped slide-relative coordinates", () => {
    expect(
      normalizeLayoutBounds(
        { x: -10, y: 50, cx: 250, cy: 300 },
        { cx: 200, cy: 100 },
      ),
    ).toEqual({
      x: 0,
      y: 0.5,
      w: 1,
      h: 1,
    });
  });
});
