// Emissão de texto/tabela: escape de célula, tabela markdown/HTML e formação
// de pares rótulo+descrição/lista. Não depende de layout nem de segmentação.

import { analyzeTable } from "./table-classifier.js";
import { isLabelBlock, isDescriptionBlock } from "./frame-utils.js";

/** Marcador de lista sozinho: `1.`, `2)`, `-`, `•`, `*`. */
const LIST_MARKER_PATTERN = /^(?:(\d{1,3})[.)]|[-•*·–—])$/;

function escapeCell(text) {
  // quebra de linha dentro de célula quebraria a tabela markdown
  return String(text == null ? "" : text)
    .replace(/\r?\n+/g, "<br>")
    .replace(/\|/g, "\\|")
    .trim();
}

// Texto emitido de um bloco: `richText` carrega o negrito parcial (`**…**`);
// `text` puro fica para as heurísticas.
function inlineText(block) {
  return escapeCell(block.richText || block.text);
}

// Dentro de HTML (`<li>`) o markdown não é interpretado.
function inlineHtml(block) {
  return inlineText(block).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
}

function tableMarkdown(rows) {
  if (!rows || !rows.length) return [];
  const width = Math.max(...rows.map((row) => row.length));
  const padded = rows.map((row) =>
    Array.from({ length: width }, (_, i) => escapeCell(row[i] || "")),
  );
  const [header, ...body] = padded;
  return [
    `| ${header.join(" | ")} |`,
    `| ${Array.from({ length: width }, () => "---").join(" | ")} |`,
    ...body.map((row) => `| ${row.join(" | ")} |`),
  ];
}

/**
 * Tabela REAL dentro de uma célula de grade/colunas (imagem do circuito ao lado
 * da tabela de medidas, três tabelas lado a lado, …).
 *
 * Markdown não aninha tabelas: juntar as linhas com `<br>` deixava os `|` no
 * meio da linha da tabela externa, e o compilador então quebrava aquela linha
 * em N colunas — as 2 colunas declaradas no cabeçalho ficavam para trás e todo o
 * dado transbordava para a direita do slide. Emitimos a tabela como HTML plano
 * (o compilador preserva `table/thead/tbody/tr/th/td`), então os dados ficam
 * dentro da célula, com o layout lado a lado intacto.
 *
 * `inlineHtml` mantém a convenção das células markdown: `**negrito**` vira
 * `<strong>` e `|`/quebra de linha viram `\|`/`<br>` (o divisor de células do
 * compilador desfaz o escape do pipe).
 *
 * A tabela aninhada passa pelo classificador de DADOS vs LAYOUT
 * (`shared/table-classifier.js`) e, quando é dado, sai com
 * `md-table--interactive` — o viewer promove a tabela aninhada a widget (o
 * `parseHtmlToReact` visita os filhos, então funciona dentro da célula). A
 * linha de nome da tabela (`["LED Azul", ""]`) vira `<caption>`, para o widget
 * usar o nome como título em vez de tratá-lo como cabeçalho de coluna.
 */
function tableHtml(rows, columnAlignments) {
  if (!rows || !rows.length) return "";
  const analysis = analyzeTable(rows, { columnAlignments });
  const header = analysis.title ? rows[1] || [] : rows[0] || [];
  const body = analysis.title ? rows.slice(2) : rows.slice(1);
  const width = Math.max(
    header.length,
    ...body.map((row) => (Array.isArray(row) ? row.length : 0)),
    0,
  );
  const rowHtml = (row, tag) =>
    `<tr>${Array.from(
      { length: width },
      (_, i) =>
        `<${tag}>${inlineHtml({ richText: (row || [])[i] || "" })}</${tag}>`,
    ).join("")}</tr>`;
  const classes = ["md-table", "md-table--nested"];
  if (analysis.isDataTable) classes.push("md-table--interactive");
  return [
    `<table class="${classes.join(" ")}">`,
    analysis.title
      ? `<caption>${inlineHtml({ richText: analysis.title })}</caption>`
      : "",
    `<thead>${rowHtml(header, "th")}</thead>`,
    `<tbody>${body.map((row) => rowHtml(row, "td")).join("")}</tbody>`,
    "</table>",
  ].join("");
}

function labelPairs(blocks) {
  const units = [];
  let index = 0;
  while (index < blocks.length) {
    const block = blocks[index];
    const next = blocks[index + 1];
    if (isLabelBlock(block) && next && isDescriptionBlock(next)) {
      units.push([block, next]);
      index += 2;
    } else {
      units.push([block, null]);
      index += 1;
    }
  }
  return units;
}

function unitLine(label, description) {
  if (!description) {
    return isLabelBlock(label)
      ? `**${escapeCell(label.text)}**`
      : inlineText(label);
  }
  return `- **${escapeCell(label.text)}** — ${inlineText(description)}`;
}

function itemPrefix(block, counters) {
  const indent = "  ".repeat(block.level || 0);
  if (!block.numbered) return `${indent}- `;
  const level = block.level || 0;
  // `ordinal` preserva o número do marcador original (frames separados do
  // Canva/PowerPoint). Sem ele o contador reinicia a cada frame e todos viram 1.
  const ordinal = Number(block.ordinal);
  const next =
    Number.isInteger(ordinal) && ordinal > 0
      ? ordinal
      : (counters.get(level) || 0) + 1;
  counters.set(level, next);
  return `${indent}${next}. `;
}

/** Se o frame é SÓ um marcador de lista, devolve `{ ordered }`; senão `null`. */
function listMarkerInfo(frame) {
  const blocks = frame?.blocks || [];
  if (blocks.length !== 1) return null;
  const block = blocks[0];
  if (!block || (block.kind !== "para" && block.kind !== "item")) return null;
  const match = String(block.text || "")
    .trim()
    .match(LIST_MARKER_PATTERN);
  if (!match) return null;
  return {
    ordered: Boolean(match[1]),
    ordinal: match[1] ? Number(match[1]) : null,
  };
}

/**
 * Junta o frame do marcador (`1.`, `•`) com o frame de texto ao lado, virando um
 * ITEM de lista.
 *
 * No Canva/PowerPoint cada item costuma ser dois frames: o número e o texto.
 * Sem esta junção o motor via "duas colunas" e montava uma tabela — que o
 * compilador então marcava como Tabela de Dados, apesar de ser uma lista.
 */
function consumeListMarkers(frames) {
  const markers = [];
  const others = [];
  for (const frame of frames) {
    const info = listMarkerInfo(frame);
    if (info) markers.push({ frame, info });
    else others.push(frame);
  }
  if (!markers.length) return frames;

  const dropped = new Set();
  const claimed = new Set();

  for (const { frame: marker, info } of markers) {
    const markerCenterY = marker.y + marker.h / 2;
    let best = null;
    let bestDx = Infinity;

    for (const candidate of others) {
      if (claimed.has(candidate)) continue;
      // O texto fica à direita do marcador, na mesma linha vertical.
      if (candidate.x <= marker.x) continue;
      const centerY = candidate.y + candidate.h / 2;
      const tolerance = Math.max(marker.h, candidate.h) * 0.75;
      if (Math.abs(centerY - markerCenterY) > tolerance) continue;
      const dx = candidate.x - (marker.x + marker.w);
      if (dx < -marker.w || dx > marker.w * 3) continue;
      if (dx < bestDx) {
        bestDx = dx;
        best = candidate;
      }
    }

    if (!best) continue;
    claimed.add(best);
    dropped.add(marker);

    // O primeiro bloco de texto vira o item; o resto do frame fica como está.
    best.blocks = (best.blocks || []).map((block, index) =>
      index === 0 && (block.kind === "para" || block.kind === "item")
        ? {
            ...block,
            kind: "item",
            numbered: info.ordered,
            ordinal: info.ordinal,
            level: 0,
          }
        : block,
    );
  }

  return dropped.size ? frames.filter((frame) => !dropped.has(frame)) : frames;
}

export {
  escapeCell,
  inlineText,
  inlineHtml,
  tableMarkdown,
  tableHtml,
  labelPairs,
  unitLine,
  itemPrefix,
  listMarkerInfo,
  consumeListMarkers,
};
