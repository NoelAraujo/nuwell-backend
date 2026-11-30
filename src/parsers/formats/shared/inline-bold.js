// Negrito PARCIAL de um parágrafo (ODP/PPTX) → markdown inline.
//
// O `text` dos blocos continua puro — o motor de layout mede palavras, casa
// títulos e detecta rótulos com ele. O `richText` só existe quando parte do
// parágrafo é negrito e é o que vai para o markdown emitido. Parágrafo
// inteiro em negrito não ganha `richText`: esse caso já é o `bold` do bloco.

/**
 * @param {Array<{ text: string, bold: boolean }>} runs Trechos em ordem
 * @returns {string} Texto com `**…**` ou "" quando não há negrito parcial
 */
function buildInlineBoldText(runs) {
  const visible = (runs || []).filter((run) => String(run.text || "").trim());
  const boldCount = visible.filter((run) => run.bold).length;
  if (!boldCount || boldCount === visible.length) return "";

  // Funde trechos vizinhos de mesmo peso (espaço puro herda o vizinho, para
  // "**a** **b**" sair como "**a b**").
  const merged = [];
  for (const run of runs) {
    const text = String(run.text || "");
    if (!text) continue;
    const last = merged[merged.length - 1];
    if (last && (last.bold === run.bold || !text.trim())) {
      last.text += text;
    } else if (last && !last.text.trim()) {
      last.text += text;
      last.bold = run.bold;
    } else {
      merged.push({ text, bold: !!run.bold });
    }
  }

  const wrap = (text) =>
    // Marcador colado em espaço não abre/fecha ênfase no markdown: o espaço
    // fica do lado de fora. Quebra de linha fecha e reabre por linha.
    text
      .split("\n")
      .map((line) => {
        const match = line.match(/^(\s*)([\s\S]*?)(\s*)$/);
        return match[2] ? `${match[1]}**${match[2]}**${match[3]}` : line;
      })
      .join("\n");

  return merged
    .map((run) => (run.bold ? wrap(run.text) : run.text))
    .join("")
    .trim();
}

export { buildInlineBoldText };
