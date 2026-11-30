import fs from "fs";
import path from "path";
import logger from "../shared/logger.js";

/**
 * Resolves `\input{...}` commands inside Beamer source.
 *
 * Input: the source text plus either a base directory or a custom resolver.
 * Output: the source with each input directive replaced by the resolved file
 * contents, or by a `% Missing input: ...` placeholder when resolution fails.
 *
 * @param {string} source
 * @param {string | null} baseDir
 * @param {(filename: string) => string} [inputResolver]
 * @returns {string}
 */
function resolveInputs(source, baseDir, inputResolver = null) {
  if (!baseDir && typeof inputResolver !== "function") return source;
  let result = source;
  const inputRegex = /\\input\{([^}]+)\}/g;
  let match;

  while ((match = inputRegex.exec(result)) !== null) {
    const filename = match[1].endsWith(".tex") ? match[1] : `${match[1]}.tex`;
    const filePath = baseDir ? path.join(baseDir, filename) : "";
    const fallbackFilePath = baseDir
      ? path.join(baseDir, path.basename(filename))
      : "";

    let fileContent = "";
    if (typeof inputResolver === "function") {
      fileContent = inputResolver(filename) || inputResolver(match[1]) || "";
    }

    if (!fileContent && baseDir) {
      try {
        fileContent = fs.readFileSync(filePath, "utf-8");
      } catch (err) {
        try {
          if (fallbackFilePath !== filePath) {
            fileContent = fs.readFileSync(fallbackFilePath, "utf-8");
          } else {
            throw err;
          }
        } catch {
          logger.warn(`Warning: Could not read input file ${filePath}`);
          fileContent = `\n% Missing input: ${filename}\n`;
        }
      }
    }

    if (!fileContent) {
      logger.warn(`Warning: Could not resolve input file ${filename}`);
      fileContent = `\n% Missing input: ${filename}\n`;
    }

    result =
      result.slice(0, match.index) +
      fileContent +
      result.slice(match.index + match[0].length);
    inputRegex.lastIndex = 0;
  }

  return result;
}

/**
 * Extracts LaTeX macro and color definitions from Beamer source.
 *
 * Input: raw TeX source.
 * Output: `{ macros, colors }`, where macros include argument metadata and the
 * raw replacement definition, and colors map `\definecolor` declarations.
 *
 * @param {string} source
 * @returns {{ macros: Record<string, { numArgs: number, defaultArg: string | null, definition: string }>, colors: Record<string, { model: string, spec: string }> }}
 */
function extractMacros(source) {
  const macros = {};
  const colors = {};

  const colorRegex = /\\definecolor\{([^}]+)\}\{([^}]+)\}\{([^}]+)\}/g;
  let match;
  while ((match = colorRegex.exec(source)) !== null) {
    colors[match[1]] = { model: match[2], spec: match[3] };
  }

  let i = 0;
  while (i < source.length) {
    const cmdMatch = source.slice(i).match(/\\(?:re)?newcommand\{\\([^}]+)\}/);
    if (!cmdMatch) break;

    const name = cmdMatch[1];
    let pos = i + cmdMatch.index + cmdMatch[0].length;

    let numArgs = 0;
    let defaultArg = null;

    if (source[pos] === "[") {
      const endBracket = source.indexOf("]", pos);
      if (endBracket !== -1) {
        numArgs = parseInt(source.slice(pos + 1, endBracket), 10);
        pos = endBracket + 1;
      }
    }

    if (source[pos] === "[") {
      const endBracket = source.indexOf("]", pos);
      if (endBracket !== -1) {
        defaultArg = source.slice(pos + 1, endBracket);
        pos = endBracket + 1;
      }
    }

    if (source[pos] === "{") {
      let braceCount = 1;
      let defStart = pos + 1;
      let defEnd = defStart;

      while (braceCount > 0 && defEnd < source.length) {
        if (source[defEnd] === "{") braceCount++;
        else if (source[defEnd] === "}") braceCount--;
        defEnd++;
      }

      if (braceCount === 0) {
        const definition = source.slice(defStart, defEnd - 1);
        macros[name] = { numArgs, defaultArg, definition };
        i = defEnd;
        continue;
      }
    }

    i = pos + 1;
  }

  return { macros, colors };
}

/**
 * Expands extracted LaTeX macros directly in source text.
 *
 * Input: the source text and the macro map returned by `extractMacros`.
 * Output: text with supported macro invocations expanded up to a bounded number
 * of passes, preserving the original text when argument parsing fails.
 *
 * @param {string} source
 * @param {Record<string, { numArgs: number, defaultArg: string | null, definition: string }>} macros
 * @returns {string}
 */
function expandMacros(source, macros) {
  let result = source;
  let changed = true;
  let iterations = 0;

  while (changed && iterations < 10) {
    changed = false;
    iterations++;

    for (const [name, macro] of Object.entries(macros)) {
      const regex = new RegExp(`\\\\${name}(?![a-zA-Z])`, "g");
      let match;

      while ((match = regex.exec(result)) !== null) {
        let pos = match.index + match[0].length;

        while (pos < result.length && /\s/.test(result[pos])) pos++;

        let args = [];

        if (macro.defaultArg !== null) {
          if (result[pos] === "[") {
            let endBracket = result.indexOf("]", pos);
            if (endBracket !== -1) {
              args.push(result.slice(pos + 1, endBracket));
              pos = endBracket + 1;
            } else {
              args.push(macro.defaultArg);
            }
          } else {
            args.push(macro.defaultArg);
          }
        }

        while (pos < result.length && /\s/.test(result[pos])) pos++;

        let requiredArgs = macro.numArgs - (macro.defaultArg !== null ? 1 : 0);
        let parseFailed = false;

        for (let i = 0; i < requiredArgs; i++) {
          if (result[pos] === "{") {
            let braceCount = 1;
            let argStart = pos + 1;
            let argEnd = argStart;

            while (braceCount > 0 && argEnd < result.length) {
              if (result[argEnd] === "{") braceCount++;
              else if (result[argEnd] === "}") braceCount--;
              argEnd++;
            }

            if (braceCount === 0) {
              args.push(result.slice(argStart, argEnd - 1));
              pos = argEnd;
              while (pos < result.length && /\s/.test(result[pos])) pos++;
            } else {
              parseFailed = true;
              break;
            }
          } else {
            args.push(result[pos]);
            pos++;
          }
        }

        if (!parseFailed) {
          let expanded = macro.definition;
          for (let i = 0; i < args.length; i++) {
            expanded = expanded.replace(new RegExp(`#${i + 1}`, "g"), args[i]);
          }

          result = result.slice(0, match.index) + expanded + result.slice(pos);
          changed = true;
          regex.lastIndex = 0;
        } else {
          regex.lastIndex = pos;
        }
      }
    }
  }

  return result;
}

export { resolveInputs, extractMacros, expandMacros };
