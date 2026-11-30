// Preparação do documento markdown: segmentação em partes e linhas de URL.
// Extraído de markdown-adapter.js (refatoração mecânica, sem mudança de comportamento).

import {
  extractStandaloneUrlFromLine,
  isSchemelessStandaloneHttpUrl,
  isStandaloneUrlLine,
} from "../shared/url-standalone.js";
import {
  buildVideoEmbedHtml,
  resolveVideoEmbed,
} from "../shared/video-embed.js";

/**
 * Localização, no documento ORIGINAL, da fatia que gerou uma parte do split.
 *
 * Offsets são unidades de código UTF-16 de JavaScript (o que `String.length`
 * conta), meio-abertos: `[startOffset, endOffset)`. Linhas e colunas são
 * 0-based; colunas também contam unidades UTF-16 (um par surrogate vale 2).
 *
 * O range cobre a fatia bruta capturada entre separadores — da borda esquerda
 * da primeira linha capturada até o fim do conteúdo da última linha capturada
 * (o terminador `\n` final, e o `\r` de um CRLF final, ficam de fora). Ele
 * aponta SEMPRE para o texto original, nunca para o `content` transformado
 * (que é trimado e passa por transformações posteriores).
 *
 * @typedef {Object} MarkdownPartSourceRange
 * @property {number} startOffset
 * @property {number} endOffset
 * @property {number} startLine
 * @property {number} startColumn
 * @property {number} endLine
 * @property {number} endColumn
 */

/**
 * @param {Array<{content: string, lineIndex: number, startOffset: number, contentEndOffset: number}>} capturedLines
 * @returns {MarkdownPartSourceRange|undefined}
 */
function buildPartSourceRange(capturedLines) {
  if (!capturedLines.length) return undefined;
  const first = capturedLines[0];
  const last = capturedLines[capturedLines.length - 1];
  return {
    startOffset: first.startOffset,
    endOffset: last.contentEndOffset,
    startLine: first.lineIndex,
    // A parte sempre começa na borda de uma linha, então a coluna inicial é 0.
    startColumn: 0,
    endLine: last.lineIndex,
    endColumn: last.contentEndOffset - last.startOffset,
  };
}

function splitMarkdownSlides(content) {
  // Split por "\n" na string ORIGINAL: linhas CRLF preservam o "\r" final.
  // Tanto o reconhecimento de fence/separador (`\s*$` absorve o "\r") quanto o
  // trim do conteúdo toleram isso, então o comportamento de separação e o
  // `content` produzido continuam idênticos — mas os offsets medidos abaixo
  // continuam os da string original, sem normalizar CRLF.
  const lines = String(content || "").split("\n");
  const results = [];
  // Linha capturada: texto sem o "\r" de CRLF (mesma normalização de antes),
  // índice da linha no documento e offsets na string original.
  let currentLines = [];
  let nextIsSubtopic = false;
  // Dentro de um fence, `---` é conteúdo (uma saída de console, um diagrama),
  // não quebra de slide. Sem isto, um output de notebook com uma linha `---`
  // partia a célula no meio.
  let openFence = null;
  // Offset UTF-16 do início da linha corrente na string original.
  let lineStart = 0;

  const captureLine = (rawLine, index) => {
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    currentLines.push({
      content: line,
      lineIndex: index,
      startOffset: lineStart,
      contentEndOffset: lineStart + line.length,
    });
  };

  const flushPart = (separatorMatch) => {
    const partContent = currentLines
      .map((line) => line.content)
      .join("\n")
      .trim();
    if (partContent || results.length > 0) {
      const sourceRange = buildPartSourceRange(currentLines);
      results.push(
        // Partes sem nenhuma linha capturada (vazias entre separadores) não
        // ganham range: não existe fatia original correspondente.
        sourceRange
          ? { content: partContent, isSubtopic: nextIsSubtopic, sourceRange }
          : { content: partContent, isSubtopic: nextIsSubtopic },
      );
    }
    currentLines = [];
    nextIsSubtopic = separatorMatch === "vertical";
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (openFence) {
      if (
        fenceMatch &&
        fenceMatch[1][0] === openFence[0] &&
        fenceMatch[1].length >= openFence.length
      ) {
        openFence = null;
      }
      captureLine(line, index);
      lineStart += line.length + 1;
      continue;
    }

    if (fenceMatch) {
      openFence = fenceMatch[1];
      captureLine(line, index);
      lineStart += line.length + 1;
      continue;
    }

    const horizontalMatch = /^---\s*$/.test(line);
    const verticalMatch = /^--\s*$/.test(line);

    if (horizontalMatch || verticalMatch) {
      flushPart(verticalMatch ? "vertical" : "horizontal");
      lineStart += line.length + 1;
    } else {
      captureLine(line, index);
      lineStart += line.length + 1;
    }
  }

  const lastContent = currentLines
    .map((line) => line.content)
    .join("\n")
    .trim();
  if (lastContent || results.length === 0) {
    const sourceRange = buildPartSourceRange(currentLines);
    results.push(
      sourceRange
        ? { content: lastContent, isSubtopic: nextIsSubtopic, sourceRange }
        : { content: lastContent, isSubtopic: nextIsSubtopic },
    );
  }

  return results;
}

/**
 * Fecha uma URL sem scheme (`youtube.com/watch?v=x`) na forma canonica com
 * `https://`, que e' o que o browser mostra ao copiar de um link e o que os
 * testes de provedor esperam receber no markdown gerado.
 */
function canonicalizeSchemelessUrl(trimmed) {
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

/**
 * Transforma conteudo markdown substituindo linhas standalone de URL por
 * sintaxe de imagem (`![url](url)`).
 *
 * Comportamento:
 *   - "https://imgur.com/foo" vira "![https://imgur.com/foo](https://imgur.com/foo)"
 *   - "  https://example.com  " tambem e' transformado (trim nas pontas)
 *   - "Veja https://example.com" NAO e' tocado (URL dentro de texto)
 *   - "**https://example.com**" NAO e' tocado (formatacao ao redor)
 *   - "https://example.com." NAO e' tocado (pontuacao trailing)
 *   - URLs dentro de blocos de codigo fenced ``` NAO sao tocadas
 *   - URLs dentro de link existente `[txt](url)` NAO sao tocadas
 *   - URL de video incorporavel vira o cartao-poster `md-video-embed` (veia
 *     abaixo), NAO uma imagem — virar `![]()` faria o resolver tentar baixar a
 *     pagina do YouTube e o slide fecharia com "Imagem nao encontrada".
 *
 * @param {string} content
 * @returns {string}
 */
function transformStandaloneUrlLines(content) {
  const source = String(content || "");
  if (!source) return source;
  const lines = source.split("\n");
  let inFencedCode = false;

  const transformed = lines.map((line) => {
    const trimmedLine = line.trim();
    if (trimmedLine.startsWith("```") || trimmedLine.startsWith("~~~")) {
      inFencedCode = !inFencedCode;
      return line;
    }
    if (inFencedCode) return line;

    // Video primeiro, e com a variante sem scheme: um `youtube.com/...` sozinho
    // nao passa em `isStandaloneUrlLine` (igualdade com parsed.href exige
    // scheme), mas e' exatamente o que se cola de um browser.
    if (isSchemelessStandaloneHttpUrl(trimmedLine)) {
      const videoUrl = canonicalizeSchemelessUrl(trimmedLine);
      const embed = resolveVideoEmbed(videoUrl);
      if (embed) return buildVideoEmbedHtml(embed);
    }

    if (!isStandaloneUrlLine(line)) return line;

    const url = extractStandaloneUrlFromLine(line);
    if (!url) return line;

    const embed = resolveVideoEmbed(url);
    if (embed) return buildVideoEmbedHtml(embed);

    return `![${url}](${url})`;
  });

  return transformed.join("\n");
}

export {
  buildPartSourceRange,
  splitMarkdownSlides,
  transformStandaloneUrlLines,
};
