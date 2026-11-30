/**
 * Classificação de tabela: DADOS vs LAYOUT (design).
 *
 * Só tabelas de DADOS viram `md-table--interactive` (o widget interativo do
 * viewer); tabelas de layout/design ficam como `<table>` plano. O critério
 * antigo era só "tem texto no cabeçalho, >= 2 colunas, >= 2 linhas, sem
 * imagem" — o que tratava qualquer grade com título como dado e ignorava o
 * CONTEÚDO, exatamente o caso "tabela lotada de números" (medidas de
 * laboratório), que é o sinal mais forte de tabela de dados.
 *
 * O que entra na decisão:
 *
 *  1. CONTEÚDO — densidade numérica do corpo. Uma célula é "numérica" quando o
 *     número ocupa a maior parte do texto (`0,814`, `1,2 μm²`, `150.75 kA/m`,
 *     `10²`, `10%`) — `2 ovos` NÃO conta, porque o número é 17% da célula.
 *     Colunas numericamente consistentes (>= 60% das linhas) são o sinal forte.
 *  2. ESTRUTURA — >= 2 colunas, >= 2 linhas de corpo, linhas de largura
 *     uniforme, sem imagem e sem tabela aninhada.
 *  3. LAYOUT — a primeira linha com UMA só célula preenchida é o NOME da tabela
 *     (linha mesclada), não o cabeçalho: o cabeçalho é a linha seguinte. Vira
 *     `<caption>`, então o widget usa o nome como título e não como coluna.
 *  4. FORMATAÇÃO — alinhamento por coluna (`columnAlignments`, vindo do PPTX):
 *     coluna numérica alinhada à direita/centro reforça a leitura de dado.
 */

/** Texto puro de uma célula (sem tags HTML vindas do parser). */
function plainText(value) {
  return String(value == null ? "" : value)
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Extrai o número do começo de uma célula de medição.
 *
 * Aceita sinal, separador decimal `,`/`.`, notação `1,2x10^3`/`1.2e3` e
 * potência solta (`10²`, `10^5`). Devolve `{ number, coverage }`, onde
 * `coverage` é a fração do texto consumida pelo número — é isso que separa
 * `1,2 μm²` (0.50, medida) de `2 ovos` (0.17, texto).
 *
 * @param {string} value
 * @returns {{ number: number, coverage: number } | null}
 */
export function parseNumericCell(value) {
  const text = plainText(value);
  if (!text) return null;

  const normalized = text
    .replace(/\s+/g, "")
    .replace(/[×x*]10\^?([-+]?\d+)/i, "e$1")
    .replace(/\^([-+]?\d+)/, "e$1");

  const match = normalized.match(/^[-+]?\d+(?:[.,]\d+)?(?:e[-+]?\d+)?/i);
  if (!match) return null;

  const raw = match[0];
  const number = Number(
    raw.replace(/\.(?=\d{3}(?:\D|$))/g, "").replace(",", "."),
  );
  if (!Number.isFinite(number)) return null;

  return { number, coverage: raw.length / normalized.length };
}

/**
 * Uma célula é numérica quando começa com número e o número domina o texto.
 * O resto é unidade (`%`, `Ω`, `μm²`, `kA/m`, `mm`, `V`, `²`) — curto por
 * construção, já que `coverage` corta o que for longo demais.
 */
export function isNumericCell(value, { minCoverage = 0.45 } = {}) {
  const parsed = parseNumericCell(value);
  return Boolean(parsed && parsed.coverage >= minCoverage);
}

function filledCells(row) {
  return (Array.isArray(row) ? row : []).filter(
    (cell) => plainText(cell) !== "",
  );
}

/**
 * Separa a linha de NOME da tabela (célula mesclada no topo) do cabeçalho real.
 *
 * `["LED Azul", ""]` seguido de `["Corrente (mA)", "Tensão (V)"]` é
 * "tabela LED Azul, colunas Corrente/Tensão" — não "colunas LED Azul/Coluna 2".
 *
 * @param {string[][]} rows
 * @returns {{ title: string|null, header: string[], body: string[][] }}
 */
export function splitTableTitleRow(rows) {
  const all = Array.isArray(rows) ? rows : [];
  const first = all[0] || [];
  const second = all[1] || [];

  const titleCell = filledCells(first);
  const headerFilled = filledCells(second);

  if (
    all.length >= 3 &&
    first.length >= 2 &&
    titleCell.length === 1 &&
    headerFilled.length >= 2 &&
    !isNumericCell(titleCell[0])
  ) {
    return {
      title: plainText(titleCell[0]),
      header: second,
      body: all.slice(2),
    };
  }

  return { title: null, header: first, body: all.slice(1) };
}

/**
 * Decide se a tabela é de dados.
 *
 * @param {object} input
 * @param {string[]} input.header células do cabeçalho
 * @param {string[][]} input.body linhas de dados
 * @param {(string|null)[]} [input.columnAlignments]
 * @returns {{ isDataTable: boolean, numericRatio: number, numericColumns: number[], reason: string }}
 */
export function classifyTable({ header, body, columnAlignments } = {}) {
  const headerCells = Array.isArray(header) ? header : [];
  const bodyRows = (Array.isArray(body) ? body : []).filter(
    (row) => filledCells(row).length > 0,
  );
  const width = Math.max(
    headerCells.length,
    ...bodyRows.map((row) => (Array.isArray(row) ? row.length : 0)),
    0,
  );

  const layout = (reason) => ({
    isDataTable: false,
    numericRatio: 0,
    numericColumns: [],
    reason,
  });

  if (width < 2) return layout("menos de 2 colunas");
  if (bodyRows.length < 2) return layout("menos de 2 linhas de dados");

  const isImage = (cell) => /!\[|<img[\s>]/i.test(String(cell || ""));
  if (
    headerCells.some(isImage) ||
    bodyRows.some((row) => (Array.isArray(row) ? row : []).some(isImage))
  ) {
    return layout("a tabela carrega imagem");
  }
  if (
    headerCells.some((cell) => /<table[\s>]/i.test(String(cell || ""))) ||
    bodyRows.some((row) =>
      (Array.isArray(row) ? row : []).some((cell) =>
        /<table[\s>]/i.test(String(cell || "")),
      ),
    )
  ) {
    return layout("tabela aninhada");
  }
  // Grade irregular (linhas com larguras diferentes) é design, não dado: não dá
  // para dizer qual coluna é qual.
  const ragged = bodyRows.some(
    (row) => Array.isArray(row) && row.length !== width,
  );
  if (ragged) return layout("linhas com larguras diferentes");

  // ── Conteúdo: densidade numérica ────────────────────────────────────────
  // ── Formatação: alinhamento por coluna ──────────────────────────────────
  const alignments = Array.isArray(columnAlignments) ? columnAlignments : [];
  const isRightAligned = (col) => {
    const align = String(alignments[col] || "").toLowerCase();
    return align === "right" || align === "center";
  };

  let numericCells = 0;
  let consideredCells = 0;
  const numericColumns = [];
  for (let col = 0; col < width; col += 1) {
    let columnNumeric = 0;
    let columnSamples = 0;
    for (const row of bodyRows) {
      const cell = Array.isArray(row) ? row[col] : undefined;
      if (plainText(cell) === "") continue;
      columnSamples += 1;
      consideredCells += 1;
      if (isNumericCell(cell)) {
        columnNumeric += 1;
        numericCells += 1;
      }
    }
    if (columnSamples < 2) continue;
    const columnRatio = columnNumeric / columnSamples;
    // Coluna majoritariamente numérica é dado. Formatação conta: uma coluna só
    // "meio numérica" mas alinhada à direita/centro (assinatura de medida,
    // herdada do PPTX ou do `fo:text-align` do ODP) também entra.
    if (columnRatio >= 0.6 || (columnRatio >= 0.4 && isRightAligned(col))) {
      numericColumns.push(col);
    }
  }

  const numericRatio = consideredCells ? numericCells / consideredCells : 0;
  const numericAlignedColumns = numericColumns.filter(isRightAligned).length;

  const headerFilled = filledCells(headerCells).length;
  const looksLikeData =
    numericColumns.length >= 1 ||
    numericRatio >= 0.5 ||
    (numericAlignedColumns >= 1 && numericRatio >= 0.25);

  if (!looksLikeData) {
    return {
      isDataTable: false,
      numericRatio,
      numericColumns,
      reason: `sem coluna numérica (densidade ${numericRatio.toFixed(2)})`,
    };
  }

  // "Tabela lotada de números" já se identifica sem cabeçalho preenchido: o
  // cabeçalho vazio só continua virando LAYOUT quando o conteúdo é textual.
  if (headerFilled === 0 && numericRatio < 0.6) {
    return {
      isDataTable: false,
      numericRatio,
      numericColumns,
      reason: "cabeçalho vazio e conteúdo pouco numérico (layout)",
    };
  }

  return {
    isDataTable: true,
    numericRatio,
    numericColumns,
    reason: `${numericColumns.length} coluna(s) numérica(s), densidade ${numericRatio.toFixed(2)}`,
  };
}

/**
 * Conveniência: analisa linhas cruas de uma tabela (com a linha de nome
 * embutida) e devolve o cabeçalho/corpo já separados mais a decisão.
 *
 * @param {string[][]} rows
 * @param {object} [options]
 * @param {(string|null)[]} [options.columnAlignments]
 */
export function analyzeTable(rows, { columnAlignments } = {}) {
  const { title, header, body } = splitTableTitleRow(rows);
  const classification = classifyTable({
    header,
    body,
    columnAlignments,
  });
  return { title, header, body, ...classification };
}
