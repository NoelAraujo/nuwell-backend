import { Stash } from "../../shared/stash.js";
import { emit as emitDiagnostic } from "../../shared/diagnostics.js";

function protectLatexMath(text, ctx) {
  // MATH stash: protege regiões de equação LaTeX de transformações de regex
  // durante cleanup. Mesma tag/marcador (`@@MATH_n@@`) que outros 6 stashes
  // espalhados pelos parsers — formato preservado para swap, não migração.
  // ctx (opcional): receiver mutavel de diagnostics (E_LATEX_BRACE_UNBALANCED
  // quando findMatchingBrace nao acha o fechamento).
  const mathStash = new Stash("MATH");
  const stash = (value) => mathStash.put(value);

  let out = String(text || "");

  /**
   * Encontra o índice de uma chave balanceada. Devolve -1 se não achar.
   * `openIndex` deve apontar para a `{` de abertura.
   */
  function findMatchingBrace(s, openIndex, ctx) {
    let depth = 0;
    for (let i = openIndex; i < s.length; i += 1) {
      const ch = s[i];
      if (ch === "\\") {
        // Pula comandos escapados (\{, \}, \\, \&, etc.) — nunca são
        // delimitadores reais de brace.
        i += 1;
        continue;
      }
      if (ch === "{") depth += 1;
      else if (ch === "}") {
        depth -= 1;
        if (depth === 0) return i;
      }
    }
    // Brace não balanceada — emite diagnostic estruturado se houver ctx.
    if (ctx) {
      emitDiagnostic(ctx, {
        code: "E_LATEX_BRACE_UNBALANCED",
        severity: "error",
        message: `closing '}' expected before end of fragment`,
        hint: "Open brace at offset " + openIndex + " was never closed",
        line: 1, // refinado em PR futuro com mapping de offset->linha
        col: openIndex + 1,
        sourceStart: openIndex,
      });
    }
    return -1;
  }

  /**
   * Mapping de offset de byte para (line, col) 1-indexed em `source`.
   * Usado por validateBraces para preencher diagnostic.line/col
   * com valores reais em vez de placeholders.
   *
   * @param {string} source texto completo (com \\n)
   * @param {number} offset 0-indexed byte offset dentro de `source`
   * @returns {{line: number, col: number}}
   */
  function offsetToLineCol(source, offset) {
    const text = String(source || "");
    const upTo = text.slice(0, Math.max(0, Math.min(offset, text.length)));
    const lines = upTo.split("\n");
    return { line: lines.length, col: lines[lines.length - 1].length + 1 };
  }

  /**
   * Escaneia `body` por braces desbalanceadas e emite diagnostic para
   * cada brace aberta sem fechamento. Usada nos callbacks de
   * protectLatexMath apos o regex match — cada math body capturado
   * (\(...\), $$...$$, displaymath, ...) passa por aqui antes de
   * ser stashado.
   *
   * @param {string} body texto da math region (sem os delimitadores)
   * @param {object} [ctx] receiver mutavel para ParseDiagnostic
   * @param {{sourceOffset?: number, source?: string}} [loc] contexto
   *   de localizacao no source. Se sourceOffset e source forem
   *   fornecidos, line/col sao calculados via offsetToLineCol. Sem
   *   eles, line/col ficam como placeholders (1, openIndex+1).
   *
   * Limitação: se a math region tiver MULTIPLAS braces abertas
   * desbalanceadas, apenas a primeira e' reportada.
   */
  function validateBraces(body, ctx, loc) {
    const text = String(body || "");
    if (!ctx || text.indexOf("{") < 0) return;
    let openCount = 0;
    let firstOpen = -1;
    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      if (ch === "\\") {
        i += 1;
        continue;
      }
      if (ch === "{") {
        if (firstOpen < 0) firstOpen = i;
        openCount += 1;
      } else if (ch === "}") {
        openCount -= 1;
      }
    }
    if (openCount > 0 && firstOpen >= 0) {
      if (loc && loc.source) {
        const sourceOffset = (loc.sourceOffset || 0) + firstOpen;
        const { line, col } = offsetToLineCol(loc.source, sourceOffset);
        emitDiagnostic(ctx, {
          code: "E_LATEX_BRACE_UNBALANCED",
          severity: "error",
          message: `closing '}' expected before end of fragment`,
          hint: `Open brace at line ${line}, column ${col} was never closed`,
          line,
          col,
          sourceStart: sourceOffset,
        });
      } else {
        findMatchingBrace(text, firstOpen, ctx);
      }
    }
  }

  /**
   * Localiza o primeiro `&` no nível top-level (fora de qualquer ambiente
   * `\begin{...}...\end{...}` aninhado) dentro do intervalo `[from, to)`.
   * Devolve -1 se não houver. Espelha a lógica de `findTopLevelAmpersand`
   * do parser do frontend, mas restrito a um intervalo.
   */
  function findTopLevelAmpersandIn(s, from, to) {
    let depth = 0;
    for (let i = from; i < to; i += 1) {
      const ch = s[i];
      if (ch === "\\") {
        if (s.startsWith("\\begin", i)) {
          const open = s.indexOf("{", i);
          if (open < 0 || open >= to) return -1;
          const close = s.indexOf("}", open);
          if (close < 0 || close >= to) return -1;
          depth += 1;
          i = close;
          continue;
        }
        if (s.startsWith("\\end", i)) {
          const open = s.indexOf("{", i);
          if (open < 0 || open >= to) return -1;
          const close = s.indexOf("}", open);
          if (close < 0 || close >= to) return -1;
          if (depth > 0) depth -= 1;
          i = close;
          continue;
        }
        i += 1;
        continue;
      }
      if (ch === "&" && depth === 0) return i;
    }
    return -1;
  }

  /**
   * Reescreve `\boxed{X & Y}` → `\boxed{X} & Y` dentro do `math` recebido.
   *
   * Por que: KaTeX não aceita `&` dentro de `\boxed{...}`, mesmo em ambiente
   * `aligned` (erro: "Expected '}', got '&'"). Em LaTeX real funciona porque
   * o `&` do alinhamento externo é tratado antes da expansão do `\boxed`;
   * no KaTeX a macro é avaliada inline.
   *
   * A transformação preserva a posição visual: o box fica em volta do lado
   * esquerdo da equação (LHS) e o lado direito permanece fora. Funciona
   * bem para o caso típico em slides de física/engenharia onde o resultado
   * final é destacado com um box no termo à esquerda.
   *
   * Aplica repetidamente até não encontrar mais matches, para cobrir
   * casos onde o replace cria uma nova ocorrência (improvável, mas barato).
   */
  function rewriteBoxedAmpersand(math) {
    const source = String(math || "");
    let prev;
    let current = source;
    let guard = 0;
    do {
      prev = current;
      let next = "";
      let cursor = 0;
      let rewrote = false;
      const re = /\\boxed\s*\{/g;
      let match;
      while ((match = re.exec(current)) !== null) {
        const openBrace = match.index + match[0].length - 1;
        const closeBrace = findMatchingBrace(current, openBrace, ctx);
        if (closeBrace < 0) continue;
        const innerStart = openBrace + 1;
        const innerEnd = closeBrace;
        const ampIdx = findTopLevelAmpersandIn(current, innerStart, innerEnd);
        if (ampIdx < 0) continue;
        // Emite o trecho entre o cursor atual e o início do match.
        next += current.slice(cursor, match.index);
        const left = current.slice(innerStart, ampIdx).trim();
        const right = current.slice(ampIdx + 1, innerEnd).trim();
        next += `\\boxed{${left}} & ${right}`;
        cursor = closeBrace + 1;
        re.lastIndex = cursor;
        rewrote = true;
      }
      if (!rewrote) break;
      next += current.slice(cursor);
      current = next;
      guard += 1;
    } while (current !== prev && guard < 10);
    return current;
  }

  function normalizeMathForKaTeX(mathText) {
    let math = String(mathText || "").trim();

    const replaceBalancedCommand = (
      input,
      commandName,
      wrapLeft,
      wrapRight,
    ) => {
      const source = String(input || "");
      let output = "";
      let cursor = 0;

      while (cursor < source.length) {
        const commandIndex = source.indexOf(`\\${commandName}`, cursor);
        if (commandIndex === -1) {
          output += source.slice(cursor);
          break;
        }

        output += source.slice(cursor, commandIndex);

        let argStart = commandIndex + commandName.length + 1;
        if (source[argStart] === "*") {
          argStart += 1;
        }

        while (argStart < source.length && /\s/.test(source[argStart])) {
          argStart += 1;
        }

        if (source[argStart] !== "{") {
          output += source.slice(commandIndex, argStart);
          cursor = argStart;
          continue;
        }

        let depth = 0;
        let argEnd = argStart;
        while (argEnd < source.length) {
          const ch = source[argEnd];
          if (ch === "{") depth += 1;
          else if (ch === "}") {
            depth -= 1;
            if (depth === 0) break;
          }
          argEnd += 1;
        }

        if (depth !== 0 || argEnd >= source.length) {
          output += source.slice(commandIndex);
          break;
        }

        const argument = source.slice(argStart + 1, argEnd);
        output += `${wrapLeft}${argument}${wrapRight}`;
        cursor = argEnd + 1;
      }

      return output;
    };

    const replaceBraceCommand = (input, commandName, wrapLeft, wrapRight) => {
      let output = String(input || "");
      const pattern = new RegExp(
        `\\\\${commandName}\\{((?:[^{}]|\\{[^{}]*\\})+)\\}`,
        "g",
      );
      let previous = "";
      while (output !== previous) {
        previous = output;
        output = output.replace(pattern, `${wrapLeft}$1${wrapRight}`);
      }
      return output;
    };

    const normalizeTagContent = (input) => {
      const source = String(input || "");
      let output = "";
      let cursor = 0;

      while (cursor < source.length) {
        const commandIndex = source.indexOf("\\tag", cursor);
        if (commandIndex === -1) {
          output += source.slice(cursor);
          break;
        }

        output += source.slice(cursor, commandIndex);

        let argStart = commandIndex + 4;
        while (argStart < source.length && /\s/.test(source[argStart])) {
          argStart += 1;
        }

        if (source[argStart] !== "{") {
          output += source.slice(commandIndex, argStart);
          cursor = argStart;
          continue;
        }

        let depth = 0;
        let argEnd = argStart;
        while (argEnd < source.length) {
          const ch = source[argEnd];
          if (ch === "{") depth += 1;
          else if (ch === "}") {
            depth -= 1;
            if (depth === 0) break;
          }
          argEnd += 1;
        }

        if (depth !== 0 || argEnd >= source.length) {
          output += source.slice(commandIndex);
          break;
        }

        let argument = source.slice(argStart + 1, argEnd).trim();
        argument = argument.replace(/^\$+/, "").replace(/\$+$/, "").trim();
        argument = argument
          .replace(/\{\\rm\s+([^{}]+)\}/g, "\\mathrm{$1}")
          .replace(/\\rm\b/g, "\\mathrm");

        output += `\\tag{${argument}}`;
        cursor = argEnd + 1;
      }

      return output;
    };

    math = math
      .replace(/\\label\{[^{}]*\}/g, "")
      .replace(/\\eqref\{([^{}]+)\}/g, "(\\text{$1})")
      .replace(/\\ref\{([^{}]+)\}/g, "\\text{$1}")
      .replace(
        /\\pdv\[([^\]]+)\]\{([^{}]+)\}\{([^{}]+)\}/g,
        "\\frac{\\partial^{$1} $2}{\\partial $3^{$1}}",
      )
      .replace(
        /\\pdv\{([^{}]+)\}\{([^{}]+)\}/g,
        "\\frac{\\partial $1}{\\partial $2}",
      )
      .replace(
        /\\dv\[([^\]]+)\]\{([^{}]+)\}\{([^{}]+)\}/g,
        "\\frac{d^{$1} $2}{d $3^{$1}}",
      )
      .replace(/\\dv\{([^{}]+)\}\{([^{}]+)\}/g, "\\frac{d $1}{d $2}")
      .replace(/[ \t]+$/gm, "")
      .trim();

    math = normalizeTagContent(math);
    math = replaceBalancedCommand(math, "abs", "\\left|", "\\right|");
    math = replaceBalancedCommand(
      math,
      "norm",
      "\\left\\lVert ",
      " \\right\\rVert",
    );
    math = replaceBalancedCommand(math, "qty", "\\left(", "\\right)");
    math = replaceBalancedCommand(math, "mbox", "\\text{", "}");
    math = replaceBalancedCommand(math, "mbf", "\\mathbf{", "}");
    math = replaceBalancedCommand(math, "bold", "\\boldsymbol{", "}");
    math = replaceBraceCommand(math, "abs", "\\left|", "\\right|");
    math = replaceBraceCommand(
      math,
      "norm",
      "\\left\\lVert ",
      " \\right\\rVert",
    );
    math = replaceBraceCommand(math, "qty", "\\left(", "\\right)");
    math = replaceBraceCommand(math, "mbf", "\\mathbf{", "}");
    math = replaceBraceCommand(math, "bold", "\\boldsymbol{", "}");

    // Normalize programming-style relational operators BEFORE the bare
    // angle-bracket rewrite below. `<=` and `>=` come from solver/LP-style
    // sources ("SUBJECT TO: 1*x_1 + 0*x_2 <= 4") and mean `\le` / `\ge`.
    // Without this, the `\lt`/`\gt` rewrite turned `<=` into `\lt =`, which
    // KaTeX renders as a literal "< =" (two glyphs) instead of "≤".
    // `<>` and `!=` are likewise not valid LaTeX math operators.
    math = math
      .replace(/(?<![\^_])<=/g, "\\le")
      .replace(/(?<![\^_])>=/g, "\\ge")
      .replace(/(?<![\^_])<>/g, "\\ne")
      .replace(/(?<![\^_])!=/g, "\\ne");

    // Replace bare < and > with \lt / \gt so that raw HTML angle-bracket
    // parsing downstream never truncates inline math like $0<x<L$.
    // Only replaces characters that are NOT part of a LaTeX command
    // (i.e. not directly preceded by a backslash).
    math = math.replace(/(?<!\\)</g, "\\lt ").replace(/(?<!\\)>/g, "\\gt ");

    // Normalize `\\[<dim>]` (e.g. `\\[4pt]`, `\\[6pt]`, `\\, [4pt]`) to a
    // bare line-break `\\`. KaTeX does not accept an optional dimension
    // after `\\` inside `aligned`/`gathered`/`align` — it raises
    // "Expected '}', got '&' ..." and breaks the whole equation block.
    //
    // The dimension is just a vertical spacing hint in LaTeX; the KaTeX
    // rendering of `aligned` already spaces lines consistently, so the
    // dimension is safe to drop. See slide "Resumo da solução" da aula
    // Partícula em uma Caixa, where `\\[4pt]` caused the parse error.
    math = math.replace(/\\\\\s*(?:\\,\s*)?\[(?:\s*\\,)?\s*[^\]]*\]/g, "\\\\");

    // Rewrite `\boxed{X & Y}` → `\boxed{X} & Y`. KaTeX does NOT accept `&`
    // inside `\boxed{...}` even inside an `aligned` environment — it raises
    // "Expected '}', got '&'" and breaks the whole equation. Moving the `&`
    // outside preserves the visual box around the LHS term and keeps the
    // aligned layout intact. See slide "Resumo da solução" (last line:
    // `\boxed{E_n &=\frac{...}}`).
    math = rewriteBoxedAmpersand(math);

    return math;
  }

  out = out.replace(
    /\\+begin\{(equation\*?|align\*?|alignat\*?|flalign\*?|gather\*?|multline\*?|aligned\*?|alignedat\*?)\}(?:\[[^\]]*\])?([\s\S]*?)\\+end\{\1\}/g,
    (match, env, body) => {
      const normalizedEnv = String(env || "").replace("*", "");
      const mathBody = normalizeMathForKaTeX(body);

      if (
        normalizedEnv === "align" ||
        normalizedEnv === "alignat" ||
        normalizedEnv === "flalign" ||
        normalizedEnv === "aligned" ||
        normalizedEnv === "alignedat"
      ) {
        return stash(`$$\n\\begin{aligned}\n${mathBody}\n\\end{aligned}\n$$`);
      }

      if (normalizedEnv === "gather" || normalizedEnv === "multline") {
        return stash(`$$\n\\begin{gathered}\n${mathBody}\n\\end{gathered}\n$$`);
      }

      return stash(`$$\n${mathBody}\n$$`);
    },
  );

  out = out.replace(/\\\[([\s\S]*?)\\\]/g, (match, body) => {
    validateBraces(body, ctx, { source: out, sourceOffset: match.index });
    const mathBody = normalizeMathForKaTeX(body);
    // If the body is already a single stashed token, don't double-wrap in $$
    if (/^\s*@@MATH_\d+@@\s*$/.test(mathBody)) return mathBody.trim();
    return stash(`$$\n${mathBody}\n$$`);
  });
  out = out.replace(/\\\(([\s\S]*?)\\\)/g, (match, body) => {
    validateBraces(body, ctx, { source: out, sourceOffset: match.index });
    return stash(`$${normalizeMathForKaTeX(body)}$`);
  });
  out = out.replace(/\$\$([\s\S]*?)\$\$/g, (match, body) => {
    validateBraces(body, ctx, { source: out, sourceOffset: match.index });
    const mathBody = normalizeMathForKaTeX(body);
    // If the body is already a single stashed token, don't double-wrap in $$
    if (/^\s*@@MATH_\d+@@\s*$/.test(mathBody)) return mathBody.trim();
    return stash(`$$\n${mathBody}\n$$`);
  });

  // Protect inline math, but avoid matching escaped dollar signs (\$)
  out = out.replace(/(?<!\\)\$((?:[^$\\]|\\.)+)(?<!\\)\$/g, (match, body) => {
    validateBraces(body, ctx, { source: out, sourceOffset: match.index });
    return stash(`$${normalizeMathForKaTeX(body)}$`);
  });

  return { text: out, tokens: mathStash.items };
}

function restoreLatexMath(text, tokens, ctx) {
  // Reconstrói um Stash efêmero a partir dos tokens recebidos — assim
  // mantemos a API pública (`(text, tokens)`) mas delegamos a resolução
  // aninhada + escopo-por-tag para a implementação compartilhada.
  const mathStash = new Stash("MATH");
  mathStash.items = Array.isArray(tokens) ? tokens.slice() : [];
  const restored = mathStash.restore(text);

  if (ctx && /@@MATH_\d+@@/.test(restored)) {
    emitDiagnostic(ctx, {
      code: "E_LATEX_MATH_TOKEN_LOST",
      severity: "error",
      message: "Math region was not restored; check parser pipeline order",
      hint: "Unresolved @@MATH_n@@ token found in parsed output",
    });
  }

  return restored;
}

export { protectLatexMath, restoreLatexMath };
