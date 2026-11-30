/**
 * Grava os golden snapshots de todos os adaptadores cobertos pela rede
 * `FIXTURES` (ver `scripts/golden-fixtures.mjs`).
 *
 * O writer e o reader compartilham `FIXTURES` e `normalizeGolden`, então
 * não há divergência possível sobre:
 *   - quais arquivos são fixtures
 *   - como o golden é nomeado
 *   - como o JSON é normalizado antes de comparar
 *
 * Beamer continua gravando exatamente no mesmo diretório e com o mesmo
 * pipeline de antes (`parseBeamerToSlides`). Se algum golden mudar, o dump
 * reporta o drift e aborta com exit != 0 para evitar regeração acidental;
 * mudanças intencionais de fixture exigem revisão do diff antes de prosseguir.
 *
 * Rodar:  node scripts/dump-golden-snapshots.mjs
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { parseBeamerToSlides } from "../src/parsers/formats/beamer/beamer-server-parser.js";
import { markdownAdapter } from "../src/parsers/formats/markdown/markdown-adapter.js";
import { csvAdapter } from "../src/parsers/formats/csv/csv-adapter.js";
import { revealHtmlAdapter } from "../src/parsers/formats/reveal-html/reveal-html-adapter.js";
import { jupyterAdapter } from "../src/parsers/formats/jupyter/jupyter-adapter.js";
import { sourceCodeAdapter } from "../src/parsers/formats/source-code/source-code-adapter.js";
import { pptxAdapter } from "../src/parsers/formats/pptx/pptx-adapter.js";
import { FIXTURES, normalizeGolden } from "./golden-fixtures.mjs";

const ADAPTERS = Object.freeze({
  beamer: null, // Beamer tem pipeline próprio abaixo.
  markdown: markdownAdapter,
  csv: csvAdapter,
  "reveal-html": revealHtmlAdapter,
  jupyter: jupyterAdapter,
  "source-code": sourceCodeAdapter,
  pptx: pptxAdapter,
});

/** Beamer precisa de pasta nova antes de qualquer arquivo. */
mkdirSync(FIXTURES.beamer.goldenDir, { recursive: true });

const summary = {};
let beamerDrift = null;

async function dumpOne(parserType) {
  const spec = FIXTURES[parserType];
  const fixtures = spec.walk();
  mkdirSync(spec.goldenDir, { recursive: true });

  const written = [];
  const skipped = [];

  for (const fixture of fixtures) {
    const goldenFile = spec.path(fixture);
    try {
      const buffer = readFileSync(fixture);
      const fileMeta = {
        originalName: basename(fixture),
        extension: spec.extensions[0],
        mimeType: spec.mimeType,
      };

      let output;
      if (parserType === "beamer") {
        output = parseBeamerToSlides(buffer.toString("utf8"), {
          filename: basename(fixture),
        });
      } else {
        const adapter = ADAPTERS[parserType];
        const ingestion = await adapter.ingest({ buffer });
        // probe precisa de `ingestion` (reveal-html) e/ou `buffer`; demais
        // ignoram. Passar tudo é seguro.
        const probe = await adapter.probe({
          file: fileMeta,
          buffer,
          ingestion,
        });
        if (!probe) {
          skipped.push({ fixture, error: "probe=false" });
          continue;
        }
        const parsed = await adapter.parse({ ingestion, file: fileMeta });
        output = await adapter.normalize({ parsed, file: fileMeta });
      }

      const normalized = normalizeGolden(output);
      const serialized = JSON.stringify(normalized, null, 2);
      const goldenExists = existsSync(goldenFile);
      const previousContent = goldenExists
        ? readFileSync(goldenFile, "utf8")
        : null;
      const drifted =
        previousContent !== null && previousContent !== serialized;

      // Beamer: proibido regerar sem necessidade. Se algum dos 14 mudou,
      // sinalizamos e abortamos.
      if (parserType === "beamer" && drifted) {
        beamerDrift = { fixture, goldenFile };
      }

      writeFileSync(goldenFile, serialized);
      written.push({ fixture, goldenFile, drifted });
    } catch (error) {
      skipped.push({ fixture, error: error.message });
    }
  }

  summary[parserType] = {
    fixtures: fixtures.length,
    written: written.length,
    skipped: skipped.length,
    drifted: written
      .filter((w) => w.drifted)
      .map((w) => basename(w.goldenFile)),
  };

  for (const w of written) {
    console.log(
      `[${parserType}] wrote ${basename(w.goldenFile)}${w.drifted ? " (drift)" : ""}`,
    );
  }
  for (const s of skipped) {
    console.warn(`[${parserType}] skip ${s.fixture}: ${s.error}`);
  }
}

// Beamer primeiro para detectar drift cedo.
await dumpOne("beamer");
if (beamerDrift) {
  console.error(
    `\nABORT: golden Beamer regerado sem aprovação — ${beamerDrift.goldenFile}\n` +
      `Se isto é intencional, examine o diff e atualize a expectativa do ` +
      `workstream antes de prosseguir.`,
  );
  process.exit(2);
}

for (const parserType of [
  "markdown",
  "csv",
  "reveal-html",
  "jupyter",
  "source-code",
  "pptx",
]) {
  await dumpOne(parserType);
}

console.log("\nDONE:");
let totalWritten = 0;
for (const [parserType, info] of Object.entries(summary)) {
  console.log(
    `  ${parserType.padEnd(13)} fixtures=${info.fixtures} written=${info.written} skipped=${info.skipped}`,
  );
  totalWritten += info.written;
}
console.log(`  total         written=${totalWritten}`);

if (summary.beamer.written < 6) {
  console.error(
    `Etapa 0 exige >= 6 snapshots Beamer; obtive ${summary.beamer.written}.`,
  );
  process.exit(1);
}
