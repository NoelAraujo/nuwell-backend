// filepath: src/tests/parser-snapshots.spec.js
/**
 * Characterization snapshots for the Beamer parser.
 *
 * Reads every `.tex` under `aula-exemplo/` (recursive) and compares the JSON
 * output of `parseBeamerToSlides` against a committed golden. Goldens live in
 * `src/tests/fixtures/golden/beamer/`. The fixture discovery + golden-naming
 * helpers are shared with the writer at `scripts/dump-golden-snapshots.mjs`
 * via `scripts/golden-fixtures.mjs` — so the reader can never disagree with
 * the writer about which files exist or how they're named.
 *
 * Refactor PRs (Etapas 2-4) must keep these tests green. If a refactor changes
 * the output, the golden must be regenerated AND the diff must be reviewed in
 * the same PR.
 */
import { existsSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { describe, it, expect } from "vitest";
import { parseBeamerToSlides } from "../parsers/formats/beamer/beamer-server-parser.js";
import {
  FIXTURE_ROOT,
  GOLDEN_DIR,
  goldenPath,
  walkTex,
} from "../../scripts/golden-fixtures.mjs";

const fixtures = walkTex();
const goldens = fixtures.map((f) => goldenPath(f));

describe("parser-snapshots — Beamer characterization", () => {
  it("encontrou fixtures e goldens (guarda contra suíte vazia)", () => {
    // Armadilha 4.1 do SKILL: suite verde validando nada é o pior modo de falha.
    expect(fixtures.length).toBeGreaterThanOrEqual(6);
    expect(fixtures.length).toBe(14);
    for (const g of goldens) {
      expect(existsSync(g)).toBe(true);
    }
    expect(goldens.length).toBe(fixtures.length);
  });

  it("fixture root e golden dir sao paths absolutos e distintos", () => {
    expect(FIXTURE_ROOT.startsWith("/")).toBe(true);
    expect(GOLDEN_DIR.startsWith("/")).toBe(true);
    expect(FIXTURE_ROOT).not.toBe(GOLDEN_DIR);
  });

  it.each(
    fixtures.map((fixture) => {
      const golden = goldenPath(fixture);
      return {
        fixture,
        golden,
        slug: basename(golden),
      };
    }),
  )("snapshot bate byte-a-byte: $slug", ({ fixture, golden }) => {
    const src = readFileSync(fixture, "utf8");
    const expected = JSON.parse(readFileSync(golden, "utf8"));
    const actual = parseBeamerToSlides(src, { filename: basename(fixture) });
    expect(actual).toEqual(expected);
  });
});
