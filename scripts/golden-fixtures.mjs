/**
 * Shared fixture discovery + golden-file naming for parser characterization
 * snapshots.
 *
 * Both `scripts/dump-golden-snapshots.mjs` (writer) and
 * `src/tests/parser-snapshots*.spec.js` (readers) import from here, so the two
 * can never disagree about which files are fixtures or how a golden is named.
 * Paths are absolute and derived from this file's location, so cwd does not
 * matter (vitest runs from the repo root, ad-hoc scripts may not).
 *
 * ─────────────────────────────────────────────────────────────────────────
 * Compatibilidade com a Etapa 0
 * ─────────────────────────────────────────────────────────────────────────
 *  Os símbolos `REPO_ROOT`, `FIXTURE_ROOT`, `GOLDEN_DIR`, `walkTex`,
 *  `goldenSlug`, `goldenPath` continuam existindo e com a mesma assinatura
 *  usada por `src/tests/parser-snapshots.spec.js` (rede de Beamer, 14
 *  fixtures). Nenhum leitor existente precisa ser tocado.
 *
 * ─────────────────────────────────────────────────────────────────────────
 * Mapa por formato (Etapa W5.3k)
 * ─────────────────────────────────────────────────────────────────────────
 *  `FIXTURES[parserType]` descreve:
 *    • extensions:    lista de extensões aceitas (sem ponto, minúsculas).
 *    • mimeType:      mime "preferido" para o probe quando o adapter só
 *                     aceita `file.extension`/`file.mimeType`.
 *    • roots:         uma ou mais raízes onde procurar fixtures reais.
 *    • goldenDir:     diretório absoluto onde os JSON são gravados.
 *    • walk():        lista recursiva e ordenada das fixtures.
 *    • slug(absolute): nome do arquivo golden (sem `.json`).
 *    • path(absolute): caminho absoluto do golden para uma fixture.
 *
 *  O writer e o reader compartilham o mesmo `FIXTURES` — não há como um
 *  divergir do outro sem alterar este arquivo.
 */
import { readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const FIXTURE_ROOT = join(REPO_ROOT, "aula-exemplo");
export const GOLDEN_DIR = join(
  REPO_ROOT,
  "src",
  "tests",
  "fixtures",
  "golden",
  "beamer",
);

/** Every `.tex` under `dir`, recursively, in stable (sorted) order. */
export function walkTex(dir = FIXTURE_ROOT) {
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...walkTex(p));
    else if (entry.isFile() && p.endsWith(".tex")) found.push(p);
  }
  return found.sort();
}

/** Golden basename for a fixture: path relative to FIXTURE_ROOT, slugified. */
export function goldenSlug(texPath) {
  return relative(FIXTURE_ROOT, texPath)
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/** Absolute path of the golden JSON for a fixture. */
export function goldenPath(texPath) {
  return join(GOLDEN_DIR, `${goldenSlug(texPath)}.json`);
}

/**
 * Recursively walks `roots` and returns every file whose extension is in
 * `extensions` (case-insensitive). Output is sorted and de-duplicated so the
 * reader sees exactly the same set the writer saw.
 *
 * @param {string[]} roots
 * @param {string[]} extensions
 * @returns {string[]}
 */
function walkByExtension(roots, extensions) {
  const wanted = new Set(
    extensions.map((e) =>
      String(e || "")
        .toLowerCase()
        .replace(/^\.+/, ""),
    ),
  );
  const found = [];
  const visited = new Set();
  const visit = (dir) => {
    if (visited.has(dir)) return;
    visited.add(dir);
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      // Raiz inexistente (ex.: subpasta removida) → ignora em silêncio.
      // O guard "fixtures.length === N" no spec vai capturar a regressão.
      return;
    }
    for (const entry of entries) {
      const p = join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(p);
      } else if (entry.isFile()) {
        const ext = entry.name.toLowerCase().replace(/^.*\./, "");
        if (wanted.has(ext)) found.push(p);
      }
    }
  };
  for (const root of roots) visit(root);
  return Array.from(new Set(found)).sort();
}

/**
 * Builds a FIXTURES entry for a parser format.
 * @param {{
 *   parserType: string,
 *   extensions: string[],
 *   mimeType: string,
 *   roots: string[],
 *   goldenSubdir: string,
 * }} spec
 */
function defineFixtureSet({
  parserType,
  extensions,
  mimeType,
  roots,
  goldenSubdir,
}) {
  const normalizedRoots = roots.map((r) =>
    r.startsWith("/") ? r : join(REPO_ROOT, r),
  );
  const goldenDir = join(
    REPO_ROOT,
    "src",
    "tests",
    "fixtures",
    "golden",
    goldenSubdir,
  );
  return {
    parserType,
    extensions: extensions.slice().sort(),
    mimeType,
    roots: normalizedRoots,
    goldenDir,
    walk() {
      return walkByExtension(normalizedRoots, extensions);
    },
    slug(absolutePath) {
      // Encontra a raiz mais específica que prefixa o caminho, para o slug
      // ficar curto e estável quando uma fixture aparecer em mais de uma raiz.
      const sortedRoots = normalizedRoots
        .slice()
        .sort((a, b) => b.length - a.length);
      const root =
        sortedRoots.find((r) => absolutePath.startsWith(r + "/")) ||
        normalizedRoots[0];
      return relative(root, absolutePath)
        .replace(/[^A-Za-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");
    },
    path(absolutePath) {
      return join(goldenDir, `${this.slug(absolutePath)}.json`);
    },
  };
}

/**
 * Mapa de fixtures reais por `parserType`.
 *
 * - `beamer` é a entrada histórica (14 `.tex` em `aula-exemplo/`); o spec
 *   `parser-snapshots.spec.js` continua dependendo dos exports antigos
 *   deste módulo.
 * - As demais entradas correspondem a formatos para os quais existe fixture
 *   real no repositório (conforme W5.3k):
 *
 *     markdown      → `.md`  (15 arquivos, inclui CREDITOS.md)
 *     csv           → `.csv` (3 arquivos)
 *     reveal-html   → `.html` (2 arquivos em `aula-06-reveal/` e
 *                                 `aula-10-figuras-com-legenda/reveal/`)
 *     jupyter       → `.ipynb` (1 arquivo — a pasta `.ipynb_checkpoints/`
 *                                  foi removida da fixture)
 *     source-code   → `.jl .py .cpp .sql .go` (5 arquivos em
 *                                                `aula-01-hello-world/`)
 *     pptx          → `.pptx` (1 arquivo)
 *
 *  Os formatos sem fixture real ficam **fora** do mapa (ver `OUT_OF_SCOPE`
 *  abaixo) e são explicados no relatório.
 */
export const FIXTURES = Object.freeze({
  beamer: defineFixtureSet({
    parserType: "beamer",
    extensions: ["tex"],
    mimeType: "text/x-tex",
    roots: [FIXTURE_ROOT],
    goldenSubdir: "beamer",
  }),
  markdown: defineFixtureSet({
    parserType: "markdown",
    extensions: ["md", "markdown"],
    mimeType: "text/markdown",
    roots: [FIXTURE_ROOT],
    goldenSubdir: "markdown",
  }),
  csv: defineFixtureSet({
    parserType: "csv",
    extensions: ["csv", "tsv"],
    mimeType: "text/csv",
    roots: [FIXTURE_ROOT],
    goldenSubdir: "csv",
  }),
  "reveal-html": defineFixtureSet({
    parserType: "reveal-html",
    extensions: ["html"],
    mimeType: "text/html",
    roots: [
      join(FIXTURE_ROOT, "aula-06-reveal"),
      join(FIXTURE_ROOT, "aula-10-figuras-com-legenda", "reveal"),
    ],
    goldenSubdir: "reveal-html",
  }),
  jupyter: defineFixtureSet({
    parserType: "jupyter",
    extensions: ["ipynb"],
    mimeType: "application/x-ipynb+json",
    roots: [join(FIXTURE_ROOT, "aula-09-jupyter-notebook")],
    goldenSubdir: "jupyter",
  }),
  "source-code": defineFixtureSet({
    parserType: "source-code",
    extensions: ["jl", "py", "cpp", "sql", "go"],
    mimeType: "text/plain",
    roots: [join(FIXTURE_ROOT, "aula-01-hello-world")],
    goldenSubdir: "source-code",
  }),
  pptx: defineFixtureSet({
    parserType: "pptx",
    extensions: ["pptx"],
    mimeType:
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    roots: [FIXTURE_ROOT],
    goldenSubdir: "pptx",
  }),
});

/**
 * Formatos deliberadamente fora da rede de goldens.
 *
 * - `odp`:  nenhum `.odp` real em `aula-exemplo/`. Os testes existentes
 *           montam o zip ODP em memória via `src/tests/fixtures/odp.js`. Para
 *           cobrir ODP com a mesma estratégia de golden-on-disk seria
 *           preciso gravar um fixture `.odp` em `aula-exemplo/` (commit de
 *           binário), o que está fora do escopo aditivo do workstream.
 *
 * - `org`:  nenhuma fixture `.org` em `aula-exemplo/`. Idem.
 *
 * - `image`/`video`: binários grandes, sem `.png/.jpg/.mp4` reais no
 *                    repositório e sem valor de caracterização (a IR
 *                    normalizada é trivial — `{ type: 'image'|'video', src,
 *                    alt?, ... }`). Idem.
 */
export const OUT_OF_SCOPE = Object.freeze([
  {
    parserType: "odp",
    reason:
      "nenhum .odp real em aula-exemplo/; testes existentes constroem o zip em memória",
  },
  {
    parserType: "org",
    reason: "nenhum .org real em aula-exemplo/",
  },
  {
    parserType: "image",
    reason:
      "binário sem fixture real; IR normalizada trivial e já coberta por outros adaptadores",
  },
  {
    parserType: "video",
    reason: "binário sem fixture real; IR normalizada trivial",
  },
]);

/**
 * Sink único para normalização do JSON do golden.
 *
 * Hoje nenhum dos adaptadores cobertos emite campos voláteis (uuid, timestamp,
 * caminho absoluto, ordem de Map, etc.) — verificado rodando cada adapter
 * duas vezes e comparando os JSON. Mesmo assim, writer e reader passam o
 * resultado por aqui, então:
 *
 *   1. Se um adapter passar a emitir algo volátil amanhã, basta uma
 *      normalização aqui para o reader e o writer ficarem consistentes.
 *   2. O relatório lista explicitamente quais campos foram normalizados
 *      (atualmente: nenhum — ver `NORMALIZED_FIELDS_NOTE`).
 *
 * @param {unknown} value JSON-serializable output of an adapter.
 * @returns {unknown} Stable, comparable value.
 */
export function normalizeGolden(value) {
  // O golden caracteriza o payload histórico do adapter. Ranges de origem são
  // metadados opcionais do editor e têm contrato/testes próprios; removê-los
  // aqui evita que a adição intencional de localização invalide todos os
  // fixtures antigos. Chaves `undefined` também não existem no JSON gravado.
  if (Array.isArray(value)) return value.map(normalizeGolden);
  if (!value || typeof value !== "object") return value;

  return Object.fromEntries(
    Object.entries(value)
      .filter(([key, entry]) => key !== "sourceRange" && entry !== undefined)
      .map(([key, entry]) => [key, normalizeGolden(entry)]),
  );
}

/**
 * Nota pública: quais campos a função `normalizeGolden` toca, se tocar.
 * Mantida como constante exportada para que o relatório do workstream
 * consiga apontar para um símbolo único em vez de uma promessa verbal.
 */
export const NORMALIZED_FIELDS_NOTE = Object.freeze({
  note: "Sem normalização no momento — adapters cobertos produzem JSON determinístico. Esta é a função de extensão única.",
  fields: Object.freeze([]),
});
