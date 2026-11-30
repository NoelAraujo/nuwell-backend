// filepath: scripts/export-student-activity-fixtures.mjs
/**
 * Exporta o HTML que o aluno recebe em cada atividade (quiz, enquete, resposta
 * aberta) para a suíte de layout mobile do frontend (e2e-mobile/).
 *
 * Fontes: todo bloco `:::quiz`, `:::pool` e `:::open-response` das aulas em
 * aula-exemplo/**.md, mais STRESS_CASES — elementos visuais que um professor
 * pode colocar num enunciado e que precisam caber no celular.
 *
 * TikZ/Mermaid dependem de LaTeX/Kroki; aqui viram um SVG largo (900x300) com as
 * mesmas dimensões típicas de um diagrama renderizado. O que se testa é a
 * contenção no layout, não o desenho.
 *
 * Rodar:  node scripts/export-student-activity-fixtures.mjs [saida.json]
 * Sem padrão: passe o caminho de saída ou FRONTEND_DIR (o frontend não é mais irmão fixo deste repositório).
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compileMarkdownToHtmlAsync } from "../src/parsers/formats/markdown/markdown-compiler.js";
import { parseStructuredBlocks } from "../src/parsers/structured-blocks.js";

const BACKEND_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const LESSONS_DIR = join(BACKEND_ROOT, "aula-exemplo");
const DEFAULT_OUTPUT = process.env.FRONTEND_DIR
  ? resolve(process.env.FRONTEND_DIR, "e2e-mobile/fixtures/student-activities.json")
  : null;

const DIAGRAM_PLACEHOLDER =
  '<img class="md-inline-image" alt="diagrama" width="900" height="300" ' +
  "src=\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='900' height='300'%3E%3Crect width='900' height='300' fill='%23ccd'/%3E%3C/svg%3E\">";

const diagramProcessors = {
  tikz: async () => DIAGRAM_PLACEHOLDER,
  mermaid: async () => DIAGRAM_PLACEHOLDER,
};

const STRESS_CASES = [
  {
    id: "stress-tabela-8-colunas",
    type: "open-response",
    markdown: [
      "Compare os métodos numéricos na tabela:",
      "",
      "| Método | Ordem | Passo $h$ | Erro local | Erro global | Custo por passo | Estabilidade | Observação |",
      "|---|---:|---:|---|---|---:|---|---|",
      "| Euler explícito | 1 | 0.1 | $O(h^2)$ | $O(h)$ | 1 | condicional | simples |",
      "| Runge-Kutta 4 | 4 | 0.1 | $O(h^5)$ | $O(h^4)$ | 4 | condicional | padrão |",
      "| Adams-Bashforth | 2 | 0.1 | $O(h^3)$ | $O(h^2)$ | 1 | condicional | multi-passo |",
    ].join("\n"),
  },
  {
    id: "stress-equacao-longa",
    type: "open-response",
    markdown: [
      "Expanda a série e identifique o termo dominante:",
      "",
      "$$",
      "f(x) = a_0 + a_1 x + a_2 x^2 + a_3 x^3 + a_4 x^4 + a_5 x^5 + a_6 x^6 + a_7 x^7 + a_8 x^8 + a_9 x^9 + a_{10} x^{10} + \\cdots",
      "$$",
    ].join("\n"),
  },
  {
    id: "stress-bloco-de-codigo",
    type: "open-response",
    markdown: [
      "O que este trecho imprime?",
      "",
      "```python",
      "resultado = [valor_intermediario ** 2 for valor_intermediario in range(10) if valor_intermediario % 3 == 0]",
      "print(resultado)",
      "```",
    ].join("\n"),
  },
  {
    id: "stress-palavra-e-link-longos",
    type: "quiz",
    markdown: [
      "Qual o significado de pneumoultramicroscopicossilicovulcanoconiótico em https://exemplo.edu.br/um/caminho/muito/longo/sem/espacos/para/quebrar?",
      "- [x] Doença pulmonar",
      "- [ ] Rocha vulcânica",
    ].join("\n"),
  },
  {
    id: "stress-enquete-diagrama-e-tabela",
    type: "pool",
    markdown: [
      "Qual configuração de apoio você usaria?",
      "",
      "```tikz",
      "\\begin{tikzpicture}\\draw (0,0) -- (9,0);\\end{tikzpicture}",
      "```",
      "",
      "| Apoio | Reações | Grau de hiperestaticidade | Deslocamento máximo |",
      "|---|---:|---:|---|",
      "| Biapoiada | 2 | 0 | $\\frac{5 q L^4}{384 E I}$ |",
      "| Engastada | 3 | 0 | $\\frac{q L^4}{8 E I}$ |",
      "- [ ] Biapoiada",
      "- [ ] Engastada",
    ].join("\n"),
  },
];

function walkMarkdown(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return walkMarkdown(path);
    return entry.name.endsWith(".md") ? [path] : [];
  });
}

function stressBlock({ type, markdown }) {
  const [block] = parseStructuredBlocks(`:::${type}\n${markdown}\n:::`);
  return block;
}

async function toFixture(id, source, block) {
  if (block.type === "open-response") {
    return {
      id,
      source,
      type: "open-response",
      prompt: block.prompt,
      promptHtml: await compileMarkdownToHtmlAsync(block.prompt, diagramProcessors),
    };
  }

  return {
    id,
    source,
    type: block.type,
    question: block.question,
    questionHtml: await compileMarkdownToHtmlAsync(block.question, diagramProcessors),
    options: block.options.map(({ id: optionId, text }) => ({ id: optionId, text })),
  };
}

const ACTIVITY_TYPES = new Set(["quiz", "pool", "open-response"]);
const fixtures = [];

for (const file of walkMarkdown(LESSONS_DIR).sort()) {
  const source = relative(BACKEND_ROOT, file);
  const blocks = parseStructuredBlocks(readFileSync(file, "utf8")).filter((block) =>
    ACTIVITY_TYPES.has(block.type),
  );
  for (const [index, block] of blocks.entries()) {
    const slug = relative(LESSONS_DIR, file).replace(/\.md$/, "").replace(/[^\w-]+/g, "_");
    fixtures.push(await toFixture(`${slug}-${block.type}-${index + 1}`, source, block));
  }
}

for (const stressCase of STRESS_CASES) {
  fixtures.push(await toFixture(stressCase.id, "STRESS_CASES", stressBlock(stressCase)));
}

if (!process.argv[2] && !DEFAULT_OUTPUT) {
  console.error("Informe o arquivo de saída ou defina FRONTEND_DIR.");
  process.exit(2);
}
const output = resolve(process.argv[2] || DEFAULT_OUTPUT);
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, `${JSON.stringify(fixtures, null, 2)}\n`);
console.log(`wrote ${fixtures.length} fixtures → ${output}`);
