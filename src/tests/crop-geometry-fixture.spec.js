import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { computeCropGeometry } from "../utils/image-crop.js";

const here = dirname(fileURLToPath(import.meta.url));
const fixturePath = resolve(here, "fixtures/crop-ratios.json");
const fixture = JSON.parse(readFileSync(fixturePath, "utf8"));

describe("computeCropGeometry — fixture compartilhada", () => {
  it("âncora anti-suíte-vazia: a fixture tem casos", () => {
    expect(Array.isArray(fixture.cases)).toBe(true);
    expect(fixture.cases.length).toBe(10);
  });

  it("a fixture declara um _readme apontando para o frontend", () => {
    expect(typeof fixture._readme).toBe("string");
    expect(fixture._readme).toMatch(/W4B2b/);
    expect(fixture._readme).toMatch(/localMediaCrop\.ts/);
  });

  describe.each(fixture.cases)("$name", (c) => {
    const { width, height, ratios, expect: expected } = c;

    it(`combina ${JSON.stringify(ratios)} em ${width}x${height}`, () => {
      const actual = computeCropGeometry(width, height, ratios);
      expect(actual).toEqual(expected);
    });
  });
});
