/**
 * Characterization snapshots for non-Beamer adapters.
 *
 * Espelha `parser-snapshots.spec.js` (que cobre Beamer e **NÃO** é tocado).
 * A rede de fixtures é dirigida pelo mesmo `scripts/golden-fixtures.mjs`
 * que o writer usa — então não há divergência possível entre quem escreve e
 * quem lê os goldens.
 *
 * Cobertura (conforme W5.3k — somente adaptadores com fixture real):
 *   - markdown     (15 `.md`)
 *   - csv          (3 `.csv`)
 *   - reveal-html  (2 `.html`)
 *   - jupyter      (1 `.ipynb`)
 *   - source-code  (5 `.jl/.py/.cpp/.sql/.go`)
 *   - pptx         (1 `.pptx`)
 *
 * Formatos fora: ver `OUT_OF_SCOPE` em `golden-fixtures.mjs` (odp/org/image/video).
 */
import { existsSync, readFileSync } from "node:fs";
import { readdirSync } from "node:fs";
import { basename } from "node:path";
import { describe, it, expect } from "vitest";

import { markdownAdapter } from "../parsers/formats/markdown/markdown-adapter.js";
import { csvAdapter } from "../parsers/formats/csv/csv-adapter.js";
import { revealHtmlAdapter } from "../parsers/formats/reveal-html/reveal-html-adapter.js";
import { jupyterAdapter } from "../parsers/formats/jupyter/jupyter-adapter.js";
import { sourceCodeAdapter } from "../parsers/formats/source-code/source-code-adapter.js";
import { pptxAdapter } from "../parsers/formats/pptx/pptx-adapter.js";

import {
  FIXTURES,
  OUT_OF_SCOPE,
  normalizeGolden,
} from "../../scripts/golden-fixtures.mjs";

const ADAPTERS = {
  markdown: markdownAdapter,
  csv: csvAdapter,
  "reveal-html": revealHtmlAdapter,
  jupyter: jupyterAdapter,
  "source-code": sourceCodeAdapter,
  pptx: pptxAdapter,
};

/** Drives the same probe → ingest → parse → normalize chain the writer uses. */
async function runAdapter(parserType, fixture, spec) {
  const buffer = readFileSync(fixture);
  const fileMeta = {
    originalName: basename(fixture),
    extension: spec.extensions[0],
    mimeType: spec.mimeType,
  };
  const adapter = ADAPTERS[parserType];
  const ingestion = await adapter.ingest({ buffer });
  const probe = await adapter.probe({ file: fileMeta, buffer, ingestion });
  if (!probe) {
    throw new Error(`probe=false for ${fixture}`);
  }
  const parsed = await adapter.parse({ ingestion, file: fileMeta });
  return adapter.normalize({ parsed, file: fileMeta });
}

/** Baseline do workstream — número esperado de fixtures por formato. */
const EXPECTED = Object.freeze({
  markdown: 15,
  csv: 3,
  "reveal-html": 2,
  jupyter: 1,
  "source-code": 5,
  pptx: 1,
});

for (const [parserType, expected] of Object.entries(EXPECTED)) {
  const spec = FIXTURES[parserType];
  const fixtures = spec.walk();
  const goldens = fixtures.map((f) => spec.path(f));
  const goldenDirFiles = (() => {
    try {
      return readdirSync(spec.goldenDir).filter((n) => n.endsWith(".json"));
    } catch {
      return [];
    }
  })();

  describe(`parser-snapshots-extra — ${parserType} characterization`, () => {
    it(`encontrou ${expected} fixtures reais em aula-exemplo/ (anti-suíte-vazia)`, () => {
      expect(fixtures.length).toBe(expected);
      for (const g of goldens) {
        expect(existsSync(g)).toBe(true);
      }
      expect(goldens.length).toBe(fixtures.length);
    });

    it(`goldenDir contém exatamente ${expected} arquivos .json`, () => {
      expect(goldenDirFiles.length).toBe(expected);
    });

    it.each(
      fixtures.map((fixture) => ({
        fixture,
        golden: spec.path(fixture),
        slug: basename(spec.path(fixture)),
      })),
    )(`snapshot bate byte-a-byte: $slug`, async ({ fixture, golden }) => {
      const expected = JSON.parse(readFileSync(golden, "utf8"));
      const actual = await runAdapter(parserType, fixture, spec);
      // Mesmo sink usado pelo writer: se um adapter emitir campo volátil,
      // a normalização entra aqui e no dump.
      expect(normalizeGolden(actual)).toEqual(expected);
    });
  });
}

describe("parser-snapshots-extra — cobertura documentada", () => {
  it("formatos fora da rede estão explicitamente listados em OUT_OF_SCOPE", () => {
    const expected = ["odp", "org", "image", "video"];
    const listed = OUT_OF_SCOPE.map((entry) => entry.parserType).sort();
    expect(listed).toEqual([...expected].sort());
    for (const entry of OUT_OF_SCOPE) {
      expect(entry.reason).toBeTypeOf("string");
      expect(entry.reason.length).toBeGreaterThan(0);
    }
  });

  it("não cobre Beamer aqui — esse contrato pertence a parser-snapshots.spec.js", () => {
    expect(EXPECTED.beamer).toBeUndefined();
    // Mas o FIXTURES ainda inclui beamer para o writer; só não geramos spec
    // duplicado.
    expect(FIXTURES.beamer.walk().length).toBeGreaterThanOrEqual(6);
  });
});
