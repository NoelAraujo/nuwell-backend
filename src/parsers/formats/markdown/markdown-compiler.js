import {
  replaceTableDirectivesSync,
  replaceTableDirectivesAsync,
} from "./table-directive.js";
import {
  replaceVideoDirectivesSync,
  replaceVideoDirectivesAsync,
} from "./video-directive.js";
import { tryRenderMarkdownTable } from "./markdown-tables.js";
import {
  ListState,
  closeLists as closeListsState,
  tryHandleUnorderedList,
  tryHandleOrderedList,
  tryHandleListContinuation,
} from "./markdown-lists.js";
import {
  MathBlockState,
  tryHandleMathBlock,
  flushOpenMathBlocks,
} from "./markdown-math.js";
import { SvgBlockState, tryHandleSvgBlock } from "./markdown-svg.js";
import {
  FenceState,
  tryHandleCodeFence,
  flushOpenCodeFence,
  diagramFallback,
  resolveDiagramProcessor,
} from "./markdown-fences.js";
import {
  escapeHtml,
  sanitizeCompiledHtml,
  sanitizeInlineImageUrl,
  sanitizeInlineMediaUrl,
  sanitizeInlineUrl,
  isLocalAssetUrl,
  parseInlineMarkdown,
} from "./markdown-inline.js";

export {
  escapeHtml,
  sanitizeCompiledHtml,
  sanitizeInlineImageUrl,
  sanitizeInlineMediaUrl,
  sanitizeInlineUrl,
  isLocalAssetUrl,
  parseInlineMarkdown,
};

function normalizeMarkdownAnchor(text) {
  return (
    String(text || "")
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9\s-]/g, "")
      .replace(/\s+/g, "-")
      .replace(/-+/g, "-") || "secao"
  );
}

function parseMarkdownToItems(markdownSource, options = {}) {
  const source = String(markdownSource || "").replace(/\r\n/g, "\n");
  // Quebras "moles" (uma quebra de linha dentro do mesmo parágrafo):
  //   true  → `<br>` (comportamento histórico: markdown trata a quebra como
  //           hard break, e é o que PPTX/ODP esperam do texto pré-quebrado);
  //   false → espaço. É o que o LaTeX/Beamer quer: na fonte, uma quebra de
  //           linha é só um espaço, e preservá-la em `<br>` faz o parágrafo
  //           quebrar nas larguras do `.tex` em vez de preencher o slide.
  const softBreaks = options.softBreaks !== false;
  // Continuação "preguiçosa" de item de lista: em LaTeX o `\item` é quebrado
  // na fonte e o resto do texto vem em linhas sem marcador. Sem isto, o
  // compilador emitia `<p>` DENTRO do `<ul>` (HTML inválido, com um vão no
  // meio do item). Só é ativada no modo LaTeX (`softBreaks: false`) para não
  // mexer no contrato de markdown/PPTX/ODP.
  const mergeListContinuation = !softBreaks;
  const lines = source.split("\n");
  const output = [];
  const paragraphBuffer = [];
  const fenceState = new FenceState();
  const listState = new ListState();
  const mathState = new MathBlockState();
  const svgState = new SvgBlockState();

  function closeLists() {
    closeListsState(listState, output);
  }

  function flushParagraph() {
    if (!paragraphBuffer.length) return;
    // No modo LaTeX (`softBreaks: false`) o parágrafo inteiro é montado ANTES
    // de interpretar a marcação inline: com `\textbf{3.138\nbrasileiros}` a
    // linha quebra no meio do `**...**`, e interpretar linha a linha deixava
    // os asteriscos literais.
    output.push(
      softBreaks
        ? `<p>${paragraphBuffer.map((line) => parseInlineMarkdown(line)).join("<br>")}</p>`
        : `<p>${parseInlineMarkdown(paragraphBuffer.join(" "))}</p>`,
    );
    paragraphBuffer.length = 0;
  }

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    const trimmedLine = String(line || "").trim();

    if (
      tryHandleMathBlock(
        mathState,
        line,
        trimmedLine,
        output,
        flushParagraph,
        closeLists,
      )
    ) {
      continue;
    }

    if (
      tryHandleSvgBlock(
        svgState,
        line,
        trimmedLine,
        output,
        flushParagraph,
        closeLists,
      )
    ) {
      continue;
    }

    if (
      tryHandleCodeFence(fenceState, line, output, flushParagraph, closeLists)
    ) {
      continue;
    }

    if (!line.trim()) {
      flushParagraph();
      closeLists();
      continue;
    }

    const htmlBlockMatch = line.match(
      /^\s*<\/?(table|thead|tbody|tr|td|th|div|ul|ol|li|p|h[1-6]|pre|blockquote|hr|img|video|source)(>|\s)/i,
    );
    if (htmlBlockMatch) {
      flushParagraph();
      closeLists();
      output.push(parseInlineMarkdown(line));
      continue;
    }

    const headingMatch = line.match(/^(#{1,6})\s+(.*)$/);
    if (headingMatch) {
      flushParagraph();
      closeLists();
      const level = headingMatch[1].length;
      const text = parseInlineMarkdown(headingMatch[2]);
      const anchor = normalizeMarkdownAnchor(headingMatch[2]);
      output.push(`<h${level} id="${escapeHtml(anchor)}">${text}</h${level}>`);
      continue;
    }

    if (/^\s*([-*_])\1\1+\s*$/.test(line)) {
      flushParagraph();
      closeLists();
      output.push("<hr>");
      continue;
    }

    const blockquoteMatch = line.match(/^>\s?(.*)$/);
    if (blockquoteMatch) {
      flushParagraph();
      closeLists();
      output.push(
        `<blockquote>${parseInlineMarkdown(blockquoteMatch[1])}</blockquote>`,
      );
      continue;
    }

    const tableResult = tryRenderMarkdownTable(line, lines, lineIndex);
    if (tableResult) {
      flushParagraph();
      closeLists();
      output.push(tableResult.html);
      lineIndex += tableResult.consumed - 1;
      continue;
    }

    if (tryHandleUnorderedList(listState, line, output, flushParagraph)) {
      continue;
    }

    if (tryHandleOrderedList(listState, line, output, flushParagraph)) {
      continue;
    }

    // Linha sem marcador logo abaixo de um item de lista: em LaTeX é a
    // continuação do MESMO `\item` (a fonte quebra a linha). Anexa ao `<li>`
    // já emitido em vez de abrir um parágrafo solto dentro do `<ul>`.
    // A marcação é reinterpretada sobre o texto CRU acumulado: o `\item`
    // pode quebrar no meio de um `**negrito**` ou de `$matemática$`, e
    // interpretar cada linha isolada deixaria os delimitadores literais.
    if (
      mergeListContinuation &&
      tryHandleListContinuation(listState, line, output)
    ) {
      continue;
    }

    paragraphBuffer.push(line.trim());
  }

  flushOpenCodeFence(fenceState, output);
  flushOpenMathBlocks(mathState, output);

  flushParagraph();
  closeLists();
  return output;
}

/**
 * Compiles markdown to sanitized HTML using synchronous directive resolution.
 * @param {string} markdownSource
 * @param {Record<string, unknown>} [options]
 * @returns {string}
 */
export function compileMarkdownToHtml(markdownSource, options = {}) {
  const items = parseMarkdownToItems(
    replaceVideoDirectivesSync(replaceTableDirectivesSync(markdownSource)),
    options,
  );
  const compiled = items
    .map((item) => (typeof item === "string" ? item : diagramFallback(item)))
    .join("\n");
  return sanitizeCompiledHtml(compiled);
}

/**
 * Compiles markdown to sanitized HTML using async directive resolution and optional TikZ rendering.
 * @param {string} markdownSource
 * @param {((code: string) => Promise<string> | string) | { tikz?: Function, mermaid?: Function }} [diagramProcessor]
 *   Uma função (só tikz, retrocompatível) ou um objeto { tikz, mermaid }.
 * @param {Record<string, unknown>} [options]
 * @returns {Promise<string>}
 */
export async function compileMarkdownToHtmlAsync(
  markdownSource,
  diagramProcessor,
  options = {},
) {
  const withTables = await replaceTableDirectivesAsync(markdownSource, options);
  const items = parseMarkdownToItems(
    await replaceVideoDirectivesAsync(withTables, options),
    options,
  );
  const results = [];
  for (const item of items) {
    if (typeof item === "string") {
      results.push(item);
      continue;
    }
    const fn = resolveDiagramProcessor(diagramProcessor, item.type);
    results.push(fn ? await fn(item.code) : diagramFallback(item));
  }
  return sanitizeCompiledHtml(results.join("\n"));
}
