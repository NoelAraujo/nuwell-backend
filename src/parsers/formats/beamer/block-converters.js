import { cleanupBeamerText } from "./text-cleanup.js";
import {
  normalizeCodeLanguage,
  detectLanguageFromCodeText,
} from "./code-blocks.js";
import { Stash } from "../../shared/stash.js";
import { convertTabularBlock, replaceTabularEnv } from "./tabular.js";
import {
  renderColumnsAsHtmlTable,
  convertMinipageGroups,
  convertColumnsBlock,
} from "./columns-layout.js";
import {
  convertItemizeBlock,
  convertEnumerateBlock,
} from "./itemize-enumerate.js";
import {
  stripOneLineSourcePrefix,
  extractSourceFromMarkdownText,
  convertBeamerFigureBlock,
} from "./figure-blocks.js";
import { extractLatexCommandArgument } from "./latex-arguments.js";

/**
 * Main coordinator that converts a Beamer frame body into standard markdown.
 *
 * @param {string} frameBody Raw LaTeX content of the frame
 * @param {Object} [options={}] Conversion options
 * @returns {string} Converted markdown
 */
function convertBeamerBodyToMarkdown(frameBody, options = {}) {
  let out = String(frameBody || "");

  // Comentários LaTeX (`%` até o fim da linha) são removidos UMA vez, aqui na
  // entrada do frame, antes de qualquer sub-conversor limpar o texto. O
  // cleanup final roda com `stripLatexComments: false` porque, quando ele
  // chega, os `\%` já foram decodificados para `%` literal pelos
  // sub-conversores (itemize, quote, block...) — tratá-los de novo como
  // comentário comeria o resto da linha (bug do "50\%" que virava "50").
  out = out.replace(/(?<!\\)%.*$/gm, "");

  const footnotes = [];
  const htmlBlockStash = new Stash("HTMLBLOCK");
  const stashHtmlBlock =
    typeof options.stashHtmlBlock === "function"
      ? options.stashHtmlBlock
      : (html) => htmlBlockStash.put(String(html || ""));

  // Strip standalone font-size declarations before env processing so they
  // cannot be wrapped in spans by applyBeamerSizeCommands and break table detection.
  out = out.replace(
    /\\(?:tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge)\b(?!\s*\{)/g,
    "",
  );

  // Protect lstlisting blocks before cleanupBeamerText destroys them.
  const lstStash = new Stash("LSTCODE");
  const defaultLstLang = String(options.defaultLstLanguage || "");
  out = out.replace(
    /\\begin\{lstlisting\}(?:\[([^\]]*)\])?([\s\S]*?)\\end\{lstlisting\}/g,
    (_, opts, code) => {
      const optionText = String(opts || "");
      const languageMatch = optionText.match(
        /(?:^|,)\s*language\s*=\s*([A-Za-z0-9+#._-]+)/i,
      );
      const explicitLang = normalizeCodeLanguage(
        languageMatch ? languageMatch[1] : "",
      );
      const lang =
        explicitLang ||
        normalizeCodeLanguage(defaultLstLang) ||
        detectLanguageFromCodeText(code) ||
        "";
      const cleanCode = String(code || "").replace(/^\n+|\n+$/g, "");
      const entry = { lang, code: cleanCode };
      const marker = lstStash.put(
        () => `\n\`\`\`${entry.lang}\n${entry.code}\n\`\`\`\n`,
      );
      return `\n${marker}\n`;
    },
  );

  // Protect verbatim blocks before cleanupBeamerText destroys them.
  out = out.replace(
    /\\begin\{verbatim\}([\s\S]*?)\\end\{verbatim\}/g,
    (_, code) => {
      const cleanCode = String(code || "").replace(/^\n+|\n+$/g, "");
      const entry = { lang: "text", code: cleanCode };
      const marker = lstStash.put(
        () => `\n\`\`\`${entry.lang}\n${entry.code}\n\`\`\`\n`,
      );
      return `\n${marker}\n`;
    },
  );

  // Protect TikZ environments before cleanupBeamerText destroys them.
  // Stash them as ```tikz fenced code blocks that the markdown parser
  // can later compile to SVG.
  const tikzStash = new Stash("TIKZ");
  const stashTikz = (tikzCode) => {
    const code = String(tikzCode || "").trim();
    return tikzStash.put(() => `\n\`\`\`tikz\n${code}\n\`\`\`\n`);
  };

  // Full tikzpicture, circuitikz, or PGFPlots environments
  out = out.replace(
    /\\begin\{(tikzpicture|circuitikz|axis|semilogxaxis|semilogyaxis|loglogaxis|polaraxis|groupplot|smithchart|ternaryaxis)\}([\s\S]*?)\\end\{\1\}/g,
    (match) => {
      return `\n${stashTikz(match)}\n`;
    },
  );

  // Inline \tikz\draw...; (single-line)
  out = out.replace(/\\tikz\s*\\[a-zA-Z]+[^;]*;/g, (match) => {
    return stashTikz(
      `\\begin{tikzpicture}\n${match.replace(/^\\tikz\s*/, "")}\n\\end{tikzpicture}`,
    );
  });

  if (!options.skipColumns) {
    out = out.replace(
      /\\begin\{columns\}(?:\[[^\]]*\])?([\s\S]*?)\\end\{columns\}/g,
      (_, columnsBlock) => {
        return convertColumnsBlock(columnsBlock, {
          ...options,
          stashHtmlBlock,
        });
      },
    );
  }

  out = out.replace(
    /\\begin\{figure\*?\}(?:\[[^\]]*\])?([\s\S]*?)\\end\{figure\*?\}/g,
    (_, figureBlock) => {
      return `\n${convertBeamerFigureBlock(figureBlock, options)}\n`;
    },
  );

  out = out.replace(
    /\\begin\{quote\}([\s\S]*?)\\end\{quote\}/g,
    (_, quoteContent) => {
      const cleanedQuote = cleanupBeamerText(quoteContent, options);
      if (!cleanedQuote) return "";
      return `\n${cleanedQuote
        .split("\n")
        .map((line) => `> ${line}`)
        .join("\n")}\n`;
    },
  );

  out = out.replace(/\\footnote\{([^{}]*)\}/g, (_, note) => {
    const cleanedNote = cleanupBeamerText(note, options);
    if (!cleanedNote) return "";
    footnotes.push(cleanedNote);
    return ` [${footnotes.length}]`;
  });

  // Consume the source indentation that precedes \begin{itemize}/\begin{enumerate}
  // (and add a newline before the list), otherwise the first "- item" line keeps
  // that leading whitespace and the markdown compiler's `^[-*]\s+` anchor rejects
  // it — the first bullet renders as a literal-dash paragraph instead of a <li>.
  out = out.replace(
    /[^\S\n]*\\begin\{itemize\}([\s\S]*?)\\end\{itemize\}/g,
    (_, block) => `\n${convertItemizeBlock(block, options)}`,
  );
  out = out.replace(
    /[^\S\n]*\\begin\{enumerate\}([\s\S]*?)\\end\{enumerate\}/g,
    (_, block) => `\n${convertEnumerateBlock(block, options)}`,
  );

  if (!options.skipMinipages) {
    out = convertMinipageGroups(out, { ...options, stashHtmlBlock });
  }

  // tabular environments — use balanced-brace matching to handle arbitrarily
  // complex column specs (>{}p{}, !{\vrule}, \columncolor{}, etc.)
  out = replaceTabularEnv(out, "tabularx", true, options);
  out = replaceTabularEnv(out, "tabular*", true, options);
  out = replaceTabularEnv(out, "tabular", false, options);

  out = out.replace(
    /\\begin\{(block|alertblock|exampleblock)\}\{([^}]*)\}([\s\S]*?)\\end\{\1\}/g,
    (_, blockType, blockTitle, blockContent) => {
      const title = cleanupBeamerText(blockTitle, options);
      const body = cleanupBeamerText(blockContent, options);
      // Emit a canonical semantic block that preserves the original environment
      // type in data-block-type so renderers can apply appropriate styling and
      // downstream code can identify the block kind without pattern-matching text.
      return `\n<div class="beamer-block" data-block-type="${blockType}">\n<div class="beamer-block__title">${title}</div>\n<div class="beamer-block__body">\n\n${body}\n\n</div>\n</div>\n`;
    },
  );

  out = out.replace(/^\s*\{([^{}\n]+)\}\s*$/gm, "## $1");

  const cleaned = cleanupBeamerText(out, {
    ...options,
    // Ver comentário no topo de convertBeamerBodyToMarkdown: os `%` que
    // restam aqui são literais, não comentários.
    stripLatexComments: false,
  });

  // Restore htmlBlockStash first so that any nested TIKZ or LSTCODE markers
  // inside columns/minipages are placed back into the text stream.
  let result = htmlBlockStash.restore(cleaned);

  // Restore TikZ stashes as ```tikz fenced code blocks (lazy: cada
  // entrada guardou um thunk que monta o fenced block sob demanda;
  // Stash.resolve() cuida de chamar).
  result = tikzStash.restore(result);

  // Restore lstlisting stashes as fenced code blocks (lazy: cada
  // entrada guardou uma funcao thunk que monta o ```lang\ncode\n```
  // sob demanda; Stash.restore() resolve cada marcador chamando o
  // thunk, identico ao resultado do split/join anterior).
  result = lstStash.restore(result);

  if (!footnotes.length) return result;

  const notesSection = [
    "**Notas:**",
    ...footnotes.map((note, index) => `${index + 1}. ${note}`),
  ].join("\n");

  return `${result}\n\n${notesSection}`;
}

export {
  extractLatexCommandArgument,
  stripOneLineSourcePrefix,
  extractSourceFromMarkdownText,
  convertBeamerFigureBlock,
  convertItemizeBlock,
  convertEnumerateBlock,
  convertTabularBlock,
  renderColumnsAsHtmlTable,
  convertMinipageGroups,
  convertColumnsBlock,
  convertBeamerBodyToMarkdown,
};
