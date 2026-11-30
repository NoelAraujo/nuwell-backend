import { resolveBeamerColorValue } from "./colors.js";
import { buildIncludeGraphicsHtml } from "./graphics.js";
import { emit as emitDiagnostic } from "../../shared/diagnostics.js";
import { Stash } from "../../shared/stash.js";

/**
 * Applies regex rules to clean up Beamer formatting, links, overlays, buttons,
 * and layout commands into Markdown or safe inline HTML.
 *
 * @param {string} text Source text after size commands and math protection
 * @param {Object} options Configuration options
 * @param {Record<string, string>} [options.namedColors={}] Named color definitions
 * @param {(tag: string) => string} [options.stashHtml] Callback to stash preserved HTML tags
 * @param {Object} [options.diagnostics] Diagnostics context
 * @returns {string} Cleaned text
 */
export function applyBeamerCleanupRules(text, options = {}) {
  const namedColors = options && options.namedColors ? options.namedColors : {};
  const stashHtml =
    typeof options.stashHtml === "function" ? options.stashHtml : (m) => m;
  const diagnosticsCtx =
    options && options.diagnostics && typeof options.diagnostics === "object"
      ? options.diagnostics
      : null;
  // Comentários LaTeX (`%` até o fim da linha) são removidos por padrão. O
  // caller pode desligar quando o texto que chega JÁ passou por um cleanup
  // anterior: nesse caso os `\%` viraram `%` literal e tratá-los como
  // comentário comeria o resto da linha (o corpo do frame passa por
  // cleanupBeamerText mais de uma vez — ver block-converters.js).
  const stripLatexComments = options.stripLatexComments !== false;

  // Holds literal characters spelled by LaTeX escapes (\textbackslash, \{, \}).
  // See the comment on the first replace() below for why they are stashed
  // rather than decoded in place.
  const literalStash = new Stash("LITERAL");

  const cleaned = String(text || "")
    // --- Literal LaTeX characters (must run before any command/brace stripping) ---
    //
    // `\textbackslash` is how LaTeX sources spell a literal backslash, and
    // `\{` / `\}` / `\&` / `\%` / `\_` / `\$` / `\#` are escaped literals.
    // Frame titles that *document* LaTeX syntax rely on these, e.g.
    // "Sintaxe 2: Com \textbackslash text\{Max \} e \textbackslash text\{sujeito a\}".
    //
    // Decoding them to real characters first would NOT work: the tail of this
    // chain strips every `\command` and every `{`/`}`, so a decoded backslash
    // would be eaten right back (turning the title into "text\Max \ e ...")
    // and a decoded brace would vanish entirely. Instead we stash each literal
    // as an opaque token that survives the whole chain and restore it at the
    // end. Uses its own Stash (not the HTML stash, which the caller restores
    // later in protect-runs.js) so the literals come back inside this function.
    // Stash the whole `\textbackslash name` idiom as one literal `\name`.
    // Sources that document LaTeX write the command name as separate text
    // (`\textbackslash text\{Max \}`), and LaTeX itself renders that as
    // "\ text" — but the author's intent is to show the command `\text{Max }`.
    // Gluing the escaped backslash to an immediately following word preserves
    // that intent, and keeps `\texttt{\textbackslash input}` rendering as
    // ``\input`` rather than silently dropping the backslash. Must run before
    // the bare `\textbackslash` rule below.
    .replace(/\\textbackslash\s+([a-zA-Z]+)/g, (_, name) =>
      literalStash.put(`\\${name}`),
    )
    .replace(/\\textbackslash\b/g, () => literalStash.put("\\"))
    .replace(/\\([{}$&%#_])/g, (_, char) => literalStash.put(char))
    .replace(/``/g, '"')
    .replace(/''/g, '"')
    .replace(/\\pause/g, "")
    .replace(/\\only<([^>]*)>\{([\s\S]*?)\}/g, (_, overlaySpec, body) => {
      const stepMatch = String(overlaySpec || "")
        .trim()
        .match(/^(\d+)/);
      const step = stepMatch ? Math.max(1, parseInt(stepMatch[1], 10)) : null;
      const content = String(body || "").trim();
      if (!content) return "";
      if (!step) return content;
      return `<span class="reveal-fragment" data-reveal-mode="only" data-reveal-step="${step}">${content}</span>`;
    })
    .replace(/\\begin\{column\}\{[^}]*\}/g, "")
    .replace(/\\begin\{minipage\}(?:\[[^\]]*\])?\{[^}]*\}/g, "")
    .replace(/\\end\{minipage\}/g, "")
    .replace(/\\begin\{([^}]+)\}(?:\[[^\]]*\])?/g, (_, envName) => {
      const name = String(envName || "").trim();
      if (
        name !== "column" &&
        name !== "minipage" &&
        name !== "frame" &&
        name !== "document"
      ) {
        if (diagnosticsCtx) {
          emitDiagnostic(diagnosticsCtx, {
            code: "E_LATEX_UNKNOWN_ENV",
            severity: "warning",
            message: `Ignored environment: ${name}`,
            hint: `Environment '${name}' has no converter and was stripped`,
          });
        }
      }
      return "";
    })
    .replace(/\\end\{[^}]*\}/g, "")
    .replace(/\\column\{[^}]*\}/g, "")
    .replace(/\\vspace\*?\{[^}]*\}/g, "")
    .replace(/\\hspace\*?\{[^}]*\}/g, "")
    .replace(/\\hfill/g, "")
    .replace(/\\quad|\\qquad/g, " ")
    // Seletores de fonte/cor/template do Beamer não produzem texto: apenas
    // mudam o estilo corrente. Sem removê-los, `\usebeamercolor[fg]{title}`
    // virava "title[fg]title" no corpo do frame (a capa montada à mão era o
    // caso visível). Precisam rodar antes das regras genéricas de `\cmd{...}`,
    // que transformariam o argumento em texto solto.
    .replace(/\\usebeamerfont\{[^}]*\}/g, "")
    .replace(/\\usebeamercolor(?:\[[^\]]*\])?\{[^}]*\}/g, "")
    .replace(/\\usebeamertemplate\{[^}]*\}/g, "")
    // \resizebox{width}{height}{content} → just keep content (strip the 2 size args only)
    .replace(/\\resizebox\*?\{[^{}]*\}\{[^{}]*\}/g, "")
    .replace(/\\colorbox\{[^{}]*\}\{([^{}]*)\}/g, "$1")
    .replace(/(?<!\\)~/g, " ")
    .replace(/\\\\\[[^\]]*\]/g, "\n")
    .replace(/\\\\/g, "\n")
    .replace(/\\beamergotobutton\{([^{}]*)\}/g, "$1")
    .replace(/\\beamerreturnbutton\{([^{}]*)\}/g, "$1")
    .replace(/\\beamerskipbutton\{([^{}]*)\}/g, "$1")
    .replace(/\\note(?:<[^>]*>)?(?:\[[^\]]*\])?\{([\s\S]*?)\}/g, "")
    .replace(/\\note(?:<[^>]*>)?(?:\[[^\]]*\])?/g, "")
    .replace(/<[^>]*>/g, (match) => {
      // Preserve our own HTML tags — stash them so the LaTeX %-comment
      // regex that follows cannot strip CSS values like "100%".
      if (
        match.startsWith("<span") ||
        match.startsWith("</span") ||
        match.startsWith("<div") ||
        match.startsWith("</div") ||
        match.startsWith("<strong") ||
        match.startsWith("</strong") ||
        match.startsWith("<td") ||
        match.startsWith("</td") ||
        match.startsWith("<tr") ||
        match.startsWith("</tr") ||
        match.startsWith("<tbody") ||
        match.startsWith("</tbody") ||
        match.startsWith("<table") ||
        match.startsWith("</table") ||
        match.startsWith("<img") ||
        match.startsWith("<br") ||
        match.startsWith("<ul") ||
        match.startsWith("</ul") ||
        match.startsWith("<ol") ||
        match.startsWith("</ol") ||
        match.startsWith("<li") ||
        match.startsWith("</li")
      ) {
        return stashHtml(match);
      }
      return "";
    })
    .replace(/(?<!\\)%.*$/gm, (match) => (stripLatexComments ? "" : match))
    .replace(/\[item\]/g, "")
    .replace(/\\href\{([^{}]*)\}\{([^{}]*)\}/g, "[$2]($1)")
    .replace(/\\hyperlink\{[^{}]*\}\{([^{}]*)\}/g, "$1")
    .replace(/\\textbf\{([^{}]*)\}/g, "**$1**")
    .replace(/\\alert\{([^{}]*)\}/g, "**$1**")
    .replace(/\\emph\{([^{}]*)\}/g, "*$1*")
    .replace(/\\textit\{([^{}]*)\}/g, "*$1*")
    .replace(/\\texttt\{([^{}]*)\}/g, "`$1`")
    .replace(
      /\\underline\{([^{}]*)\}/g,
      '<span style="text-decoration:underline">$1</span>',
    )
    .replace(
      /\\textsc\{([^{}]*)\}/g,
      '<span style="font-variant:small-caps">$1</span>',
    )
    .replace(
      /\\textcolor\{([^{}]*)\}\{([^{}]*)\}/g,
      (_, colorName, content) => {
        const colorValue = resolveBeamerColorValue(colorName, namedColors);
        if (!colorValue) return content;
        return `<span style="color:${colorValue}">${content}</span>`;
      },
    )
    .replace(/\\url\{([^}]*)\}/g, "$1")
    .replace(
      /\\includegraphics(?:\[([^\]]*)\])?\{([^}]*)\}/g,
      (_, rawOptions, imagePath) => {
        const rendered = buildIncludeGraphicsHtml(rawOptions, imagePath);
        // Stash the generated <img> tag to protect CSS %-values from the
        // LaTeX comment regex that already ran.
        return rendered
          ? stashHtml(rendered)
          : `![](${String(imagePath || "").trim()})`;
      },
    )
    .replace(/\\bibliographystyle\{[^}]*\}/g, "")
    .replace(/\\bibliography\{[^}]*\}/g, "")
    .replace(/\\[a-zA-Z]+(?:\*)?\{([^{}]*)\}/g, "$1")
    .replace(/\\[a-zA-Z]+/g, "")
    .replace(/[{}]/g, "")
    .replace(/^\s*\[\s*-?\d+(?:\.\d+)?\s*(?:pt|mm|cm|in|em|ex)\s*\]\s*$/gim, "")
    .replace(/^\s*\[[A-Za-z]\]\s*$/gm, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  // Bring back the literal characters stashed at the top of the chain.
  return literalStash.restore(cleaned);
}
