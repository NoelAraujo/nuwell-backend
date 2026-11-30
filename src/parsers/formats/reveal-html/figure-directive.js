import { decodeHtmlEntities } from "./entities.js";
import { Stash } from "../../shared/stash.js";

function normalizeInlineText(html) {
  return decodeHtmlEntities(String(html || ""))
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseSingleFigureToDirective(figureHtml) {
  const source = String(figureHtml || "");
  const imgMatch = source.match(/<img\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/i);
  if (!imgMatch) return "";

  const fullImgTag = imgMatch[0] || "";
  const imageSrc = decodeHtmlEntities(String(imgMatch[1] || "").trim());
  if (!imageSrc) return "";

  const altMatch = fullImgTag.match(/\balt=["']([^"']*)["']/i);
  const altText = decodeHtmlEntities(String(altMatch?.[1] || "").trim());

  const figcaptionMatch = source.match(
    /<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i,
  );
  const captionText = normalizeInlineText(figcaptionMatch?.[1] || "");

  const lines = [":::figure", `![${altText}](${imageSrc})`];
  if (captionText) lines.push(captionText);
  lines.push(":::");
  return lines.join("\n");
}

function replaceRevealFigureBlocksWithTokens(html) {
  // REVEALFIGURE stash: protege blocos <figure>...</figure> durante a
  // conversao HTML -> markdown, restaurando-os como :::figure{...}:::
  // directives no final. Mesma tag/marcador (`@@REVEALFIGURE_n@@`) que
  // outros 6 stashes espalhados pelos parsers — formato preservado.
  const revealStash = new Stash("REVEALFIGURE");
  const htmlWithTokens = String(html || "").replace(
    /<figure\b[^>]*>[\s\S]*?<\/figure>/gi,
    (figureBlock) => {
      const directive = parseSingleFigureToDirective(figureBlock);
      if (!directive) return figureBlock;

      const token = revealStash.put(() => `\n\n${directive}\n\n`);
      return `\n\n${token}\n\n`;
    },
  );

  return { htmlWithTokens, directives: revealStash.items };
}

function restoreRevealFigureDirectiveTokens(markdown, directives) {
  // Reconstrói um Stash efêmero a partir do array recebido — mesma
  // estratégia usada em latex-math.js para preservar a API pública
  // `(markdown, directives)` enquanto delega a resolução ao Stash
  // compartilhado (regex escopada por tag).
  if (!Array.isArray(directives) || !directives.length)
    return String(markdown || "");

  const revealStash = new Stash("REVEALFIGURE");
  // Aceita as duas formas: os thunks produzidos por
  // replaceRevealFigureBlocksWithTokens e o array de strings da API pública
  // original. Em ambos os casos a diretiva sai cercada por linhas em branco,
  // senão o markdown a trata como texto inline em vez de bloco.
  revealStash.items = directives.map((entry) =>
    typeof entry === "function"
      ? entry
      : () => (entry ? `\n\n${entry}\n\n` : ""),
  );

  // Marcador órfão (índice fora de faixa) é removido, como na versão original:
  // um `@@REVEALFIGURE_n@@` visível no slide é pior do que a figura ausente.
  return revealStash
    .restore(String(markdown || ""))
    .replace(/@@REVEALFIGURE_\d+@@/g, "");
}

export {
  replaceRevealFigureBlocksWithTokens,
  restoreRevealFigureDirectiveTokens,
};
