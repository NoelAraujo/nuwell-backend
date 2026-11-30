// Helpers de árvore XML específicos do formato ODP (OpenDocument Presentation).
//
// O ODF organiza texto em `text:p` / `text:span` / `text:list` (diferente do
// DrawingML do PPTX, que usa `a:t`), então a extração de texto é própria.
// As utilidades genéricas de caminhada de árvore (casamento por localName,
// independente de namespace) são reutilizadas do parser PPTX — são puras e
// não carregam nenhuma lógica específica de OOXML.
//
// Atenção ao fast-xml-parser: texto único sem atributos é colapsado na
// STRING pura (`<text:p>oi</text:p>` → "oi"), enquanto texto com atributos
// ou conteúdo misto vira `{ "#text": "oi", ... }`. Todos os helpers abaixo
// tratam as duas representações.
//
// Ordem de documento: no modo objeto o fast-xml-parser agrupa filhos por nome
// de tag, então um parágrafo com conteúdo MISTO (texto cru + `text:span`,
// `text:s`, `text:line-break`) perde a ordem — `Texto <span>negrito</span>
// depois` virava "negritoTexto  depois". O Impress emite exatamente isso
// sempre que só parte do parágrafo tem outro estilo (ex.: uma palavra em
// negrito). Por isso o parser também gera a árvore `preserveOrder` e
// `attachDocumentOrder` pendura, em cada nó do modo objeto, os filhos em
// ordem (propriedade Symbol não enumerável — invisível para Object.entries).
// Os helpers de texto usam essa ordem quando presente e caem no modo objeto
// quando não (nós montados à mão em testes).
import { asArray, localName, getChildren } from "../pptx/xml-utils.js";
import { buildInlineBoldText } from "../shared/inline-bold.js";

const ORDERED_CHILDREN = Symbol("odfOrderedChildren");

/**
 * Tag de um entry `preserveOrder` (ex.: `{ "text:span": [...], ":@": {} }`).
 *
 * @param {object} entry
 * @returns {string}
 */
function orderedEntryTag(entry) {
  if (!entry || typeof entry !== "object") return "";
  for (const key of Object.keys(entry)) {
    if (key !== ":@") return key;
  }
  return "";
}

/**
 * Pendura em cada nó da árvore do modo objeto os seus filhos na ordem de
 * documento, vindos da árvore `preserveOrder` do MESMO XML.
 *
 * O casamento é determinístico: o i-ésimo entry `tag` da lista ordenada é o
 * i-ésimo item de `objectNode[tag]` (o modo objeto preserva a ordem dentro de
 * cada nome de tag). Nós colapsados em string não recebem nada — string pura
 * não tem conteúdo misto.
 *
 * @param {object} objectNode Documento/nó parseado sem preserveOrder
 * @param {Array<object>} orderedEntries Filhos correspondentes com preserveOrder
 */
function attachDocumentOrder(objectNode, orderedEntries) {
  if (!objectNode || typeof objectNode !== "object") return;
  if (!Array.isArray(orderedEntries)) return;

  Object.defineProperty(objectNode, ORDERED_CHILDREN, {
    value: orderedEntries,
    enumerable: false,
    configurable: true,
  });

  const seen = new Map();
  for (const entry of orderedEntries) {
    const tag = orderedEntryTag(entry);
    if (!tag || tag === "#text") continue;
    const index = seen.get(tag) || 0;
    seen.set(tag, index + 1);
    const target = asArray(objectNode[tag])[index];
    if (target && typeof target === "object") {
      attachDocumentOrder(target, entry[tag]);
    }
  }
}

/**
 * Filhos em ordem de documento de um nó, se `attachDocumentOrder` rodou.
 *
 * @param {unknown} node
 * @returns {Array<object> | null}
 */
function orderedChildrenOf(node) {
  if (!node || typeof node !== "object") return null;
  return node[ORDERED_CHILDREN] || null;
}

/**
 * Percorre o conteúdo inline em ordem de documento, chamando `onText` para
 * cada trecho de texto com a pilha de estilos que o envolve (mais interno
 * primeiro). Blocos (`text:p`, `text:h`, listas) não são visitados.
 *
 * @param {Array<object>} entries
 * @param {string[]} styleStack
 * @param {(text: string, styleStack: string[]) => void} onText
 */
function walkOrderedInline(entries, styleStack, onText) {
  for (const entry of entries) {
    const tag = orderedEntryTag(entry);
    if (!tag) continue;

    if (tag === "#text") {
      const text = entry[tag];
      if (text !== undefined && text !== null) onText(String(text), styleStack);
      continue;
    }

    const lk = localName(tag);
    const attrs = entry[":@"] || {};

    if (lk === "line-break" || lk === "soft-page-break") {
      onText("\n", styleStack);
      continue;
    }
    if (lk === "tab") {
      onText("\t", styleStack);
      continue;
    }
    if (lk === "s") {
      const count = Number(String(attrs["@_text:c"] ?? "").trim());
      onText(
        " ".repeat(Number.isFinite(count) && count > 0 ? count : 1),
        styleStack,
      );
      continue;
    }
    if (lk === "p" || lk === "h" || lk === "list" || lk === "list-item") {
      continue;
    }

    const styleName = attrs["@_text:style-name"];
    const stack = styleName ? [String(styleName), ...styleStack] : styleStack;
    if (Array.isArray(entry[tag])) walkOrderedInline(entry[tag], stack, onText);
  }
}

/**
 * Lê um atributo XML pelo prefixo de namespace exato.
 *
 * `getAttributeLocal` do xml-utils não serve aqui porque colide quando dois
 * namespaces usam o mesmo localName (ex.: `style:style-name` vs
 * `draw:style-name` ambos têm localName "style-name").
 *
 * @param {object} node
 * @param {string} prefix Ex.: "draw", "style", "svg", "xlink", "presentation"
 * @param {string} attributeName Ex.: "name", "href", "x"
 * @returns {string} Valor do atributo ou string vazia
 */
function getAttr(node, prefix, attributeName) {
  if (!node || typeof node !== "object") return "";
  const wanted = `@_${prefix}:${attributeName}`;
  for (const [key, value] of Object.entries(node)) {
    if (!String(key).startsWith("@_")) continue;
    if (String(key) === wanted) return String(value || "");
  }
  return "";
}

/**
 * Achata o conteúdo de texto de um nó ODF em ordem de documento.
 *
 * Suporta: `#text` (fast-xml-parser), elementos colapsados em string pura,
 * `text:span` (com recursão), `text:s` (espaço com contagem),
 * `text:line-break` (nova linha), `text:tab`, `text:a` (hyperlink) e
 * wrappers inline. Nós de bloco (`text:p`, `text:list`, `text:list-item`,
 * `text:h`) NÃO são achatados — quem extrai parágrafos usa
 * `extractTextContainerLines`.
 *
 * @param {unknown} node
 * @returns {string}
 */
function flattenOdfText(node) {
  if (node === undefined || node === null) return "";
  if (typeof node === "string") return node;
  if (typeof node !== "object") return "";

  const ordered = orderedChildrenOf(node);
  if (ordered) {
    let text = "";
    walkOrderedInline(ordered, [], (chunk) => {
      text += chunk;
    });
    return text;
  }

  let out = "";
  for (const [key, value] of Object.entries(node)) {
    if (String(key).startsWith("@_")) continue;
    const lk = localName(key);

    if (lk === "#text") {
      if (typeof value === "string") out += value;
      continue;
    }

    if (lk === "line-break" || lk === "soft-page-break") {
      out += "\n";
      continue;
    }

    if (lk === "tab") {
      out += "\t";
      continue;
    }

    if (lk === "s") {
      const rawCount = String(value?.["@_text:c"] ?? "").trim();
      const count = Number(rawCount);
      out += " ".repeat(Number.isFinite(count) && count > 0 ? count : 1);
      continue;
    }

    // Blocos de nível superior: quem chama isto já navegou até eles.
    if (lk === "p" || lk === "h" || lk === "list" || lk === "list-item") {
      continue;
    }

    if (typeof value === "string") {
      // Elemento colapsado em string pura (sem atributos): texto inline.
      out += value;
      continue;
    }

    if (value !== null && typeof value === "object") {
      out += flattenOdfText(value);
    }
  }

  return out;
}

/**
 * Texto de um nó de parágrafo, tratando string colapsada e objeto.
 *
 * @param {unknown} para
 * @returns {string}
 */
function paragraphText(para) {
  if (para === undefined || para === null) return "";
  if (typeof para === "string") return para.trim();
  return flattenOdfText(para).trim();
}

/**
 * Extrai linhas de texto de um contêiner ODF (draw:text-box, célula de
 * tabela, item de lista) em ordem de documento.
 *
 * - `text:p` / `text:h` viram linhas de parágrafo
 * - `text:list` no nível do contêiner vira marcadores em profundidade 0
 * - `text:numbered-paragraph` vira marcador na profundidade do `text:level`
 *
 * @param {object} node
 * @returns {string[]}
 */
function extractTextContainerLines(node) {
  const lines = [];
  if (!node || typeof node !== "object") return lines;

  for (const [key, value] of Object.entries(node)) {
    if (String(key).startsWith("@_")) continue;
    const lk = localName(key);

    if (lk === "p" || lk === "h") {
      for (const para of asArray(value)) {
        const text = paragraphText(para);
        if (text) lines.push(text);
      }
      continue;
    }

    if (lk === "list") {
      for (const list of asArray(value)) {
        if (typeof list === "string") {
          const text = list.trim();
          if (text) lines.push(`- ${text}`);
        } else if (list && typeof list === "object") {
          lines.push(...extractListLines(list, 0));
        }
      }
      continue;
    }

    if (lk === "numbered-paragraph") {
      for (const item of asArray(value)) {
        if (typeof item === "string") {
          if (item.trim()) lines.push(`- ${item.trim()}`);
          continue;
        }
        if (!item || typeof item !== "object") continue;
        const level = Number(getAttr(item, "text", "level"));
        const depth =
          Number.isFinite(level) && level > 0 ? Math.max(0, level - 1) : 0;
        const text = flattenOdfText(item).trim();
        if (text) lines.push(`${"  ".repeat(depth)}- ${text}`);
      }
      continue;
    }

    // Wrappers inline que podem conter parágrafos (controle de alterações,
    // anotações inline). Raro em slides, mas inofensivo.
    if (lk === "tracked-changes" || lk === "change") {
      for (const inner of asArray(value)) {
        if (inner && typeof inner === "object") {
          lines.push(...extractTextContainerLines(inner));
        }
      }
    }
  }

  return lines;
}

/**
 * Extrai linhas de uma lista ODF com marcadores aninhados.
 *
 * A profundidade da lista (`text:list` aninhado dentro de `text:list-item`)
 * define o recuo do marcador markdown. O primeiro parágrafo de cada item
 * recebe o prefixo `- `; parágrafos de continuação recebem só o recuo.
 *
 * @param {object} listNode
 * @param {number} depth
 * @returns {string[]}
 */
function extractListLines(listNode, depth) {
  const lines = [];
  if (!listNode || typeof listNode !== "object") return lines;

  const items = getChildren(listNode, "list-item");
  for (const item of items) {
    if (typeof item === "string") {
      const text = item.trim();
      if (text) lines.push(`${"  ".repeat(depth)}- ${text}`);
      continue;
    }
    if (!item || typeof item !== "object") continue;

    let first = true;
    for (const [key, value] of Object.entries(item)) {
      if (String(key).startsWith("@_")) continue;
      const lk = localName(key);

      if (lk === "p" || lk === "h") {
        for (const para of asArray(value)) {
          const text = paragraphText(para);
          if (!text) continue;
          const indent = "  ".repeat(depth);
          lines.push(first ? `${indent}- ${text}` : `${indent}  ${text}`);
          first = false;
        }
        continue;
      }

      if (lk === "numbered-paragraph") {
        for (const itemNode of asArray(value)) {
          const text =
            typeof itemNode === "string"
              ? itemNode.trim()
              : flattenOdfText(itemNode).trim();
          if (!text) continue;
          const level = Number(
            itemNode && typeof itemNode === "object"
              ? getAttr(itemNode, "text", "level")
              : "",
          );
          const extraDepth =
            Number.isFinite(level) && level > 0 ? Math.max(0, level - 1) : 0;
          const indent = "  ".repeat(depth + extraDepth);
          lines.push(first ? `${indent}- ${text}` : `${indent}  ${text}`);
          first = false;
        }
        continue;
      }

      if (lk === "list") {
        for (const nested of asArray(value)) {
          if (typeof nested === "string") {
            if (nested.trim()) {
              lines.push(`${"  ".repeat(depth + 1)}- ${nested.trim()}`);
            }
          } else if (nested && typeof nested === "object") {
            lines.push(...extractListLines(nested, depth + 1));
          }
        }
      }
    }
  }

  return lines;
}

/**
 * Detecta se um nó tem conteúdo de texto no nível do contêiner
 * (text:p / text:h / text:list / text:numbered-paragraph) entre os filhos
 * diretos. Usado para saber se um draw:custom-shape carrega texto direto
 * (sem draw:text-box intermediário).
 *
 * @param {object} node
 * @returns {boolean}
 */
function hasDirectTextContent(node) {
  if (!node || typeof node !== "object") return false;
  for (const [key] of Object.entries(node)) {
    if (String(key).startsWith("@_")) continue;
    const lk = localName(key);
    if (
      lk === "p" ||
      lk === "h" ||
      lk === "list" ||
      lk === "numbered-paragraph"
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Nomes de estilo de texto presentes num nó (parágrafo + spans), usados para
 * resolver negrito/tamanho de fonte.
 *
 * @param {object} node
 * @returns {string[]}
 */
function styleNamesIn(node) {
  const names = [];
  if (!node || typeof node !== "object") return names;
  const walk = (current) => {
    if (!current || typeof current !== "object") return;
    for (const [key, value] of Object.entries(current)) {
      if (String(key).startsWith("@_")) {
        if (String(key) === "@_text:style-name" && value) {
          names.push(String(value));
        }
        continue;
      }
      for (const item of asArray(value)) walk(item);
    }
  };
  walk(node);
  return names;
}

/**
 * Peso de um parágrafo: `bold` quando TODO o texto visível é negrito — mesma
 * regra do PPTX (`paragraphIsBold`), para uma palavra em negrito no meio da
 * frase não virar rótulo no motor de layout — e `richText` com `**…**` quando
 * só parte dele é negrito (ver `buildInlineBoldText`).
 *
 * `resolveBold` recebe os nomes de estilo do trecho, do mais interno (span)
 * para o mais externo (parágrafo).
 *
 * @param {unknown} para
 * @param {(styleNames: string[]) => boolean} resolveBold
 * @returns {{ bold: boolean, richText: string }}
 */
function paragraphBoldInfo(para, resolveBold) {
  if (!para || typeof para !== "object") return { bold: false, richText: "" };
  const paraStyle = getAttr(para, "text", "style-name");
  const baseStack = paraStyle ? [paraStyle] : [];

  const ordered = orderedChildrenOf(para);
  if (!ordered) {
    return {
      bold: !!resolveBold(styleNamesIn(para).reverse()),
      richText: "",
    };
  }

  const runs = [];
  walkOrderedInline(ordered, baseStack, (text, styleStack) => {
    runs.push({ text, bold: !!text.trim() && !!resolveBold(styleStack) });
  });
  const visible = runs.filter((run) => run.text.trim());
  return {
    bold: visible.length > 0 && visible.every((run) => run.bold),
    richText: buildInlineBoldText(runs),
  };
}

/**
 * Texto de uma célula de tabela, SEM marcador de lista.
 *
 * O PowerPoint exporta cada célula como `text:list > text:list-item > text:p`;
 * usar `extractTextContainerLines` aqui prefixaria "- " no conteúdo da célula.
 *
 * @param {object} cell
 * @returns {string[]}
 */
function extractCellLines(cell) {
  const lines = [];
  if (!cell || typeof cell !== "object") return lines;

  const pushParagraphs = (node) => {
    for (const para of asArray(node)) {
      const text = paragraphText(para);
      if (text) lines.push(text);
    }
  };

  for (const [key, value] of Object.entries(cell)) {
    if (String(key).startsWith("@_")) continue;
    const lk = localName(key);
    if (lk === "p" || lk === "h") {
      pushParagraphs(value);
    } else if (lk === "list") {
      for (const list of asArray(value)) {
        if (!list || typeof list !== "object") continue;
        for (const item of getChildren(list, "list-item")) {
          pushParagraphs(getChildren(item, "p"));
          pushParagraphs(getChildren(item, "h"));
        }
      }
    }
  }
  return lines;
}

/**
 * Como `extractTextContainerLines`, mas devolve blocos ricos por linha:
 * `{ kind: "para" | "item", text, level, bold, numbered }`.
 *
 * Necessário para o motor de layout: o pareamento rótulo/descrição usa o
 * negrito e as listas numeradas usam `num-format` do estilo.
 *
 * @param {object} node
 * @param {{ resolveBold?: Function, resolveListMarker?: Function }} [options]
 * @returns {Array<object>}
 */
function extractTextContainerBlocks(node, options = {}) {
  const { resolveBold, resolveListMarker } = options;
  const out = [];

  const push = (para, kind, level, numbered) => {
    const text = paragraphText(para);
    if (!text) return;
    const { bold, richText } =
      typeof resolveBold === "function"
        ? paragraphBoldInfo(para, resolveBold)
        : { bold: false, richText: "" };
    const block = { kind, text, level, bold, numbered: !!numbered };
    if (richText) block.richText = richText;
    out.push(block);
  };

  const walkList = (listNode, level) => {
    const styleName = getAttr(listNode, "text", "style-name");
    const marker =
      typeof resolveListMarker === "function"
        ? resolveListMarker(styleName)
        : "bullet";
    for (const item of getChildren(listNode, "list-item")) {
      if (!item || typeof item !== "object") continue;
      for (const [key, value] of Object.entries(item)) {
        const lk = localName(key);
        if (lk === "p" || lk === "h") {
          for (const para of asArray(value)) {
            push(
              para,
              marker === "none" ? "para" : "item",
              level,
              marker === "number",
            );
          }
        } else if (lk === "list") {
          for (const nested of asArray(value)) walkList(nested, level + 1);
        }
      }
    }
  };

  for (const [key, value] of Object.entries(node)) {
    if (String(key).startsWith("@_")) continue;
    const lk = localName(key);
    if (lk === "p" || lk === "h") {
      for (const para of asArray(value)) push(para, "para", 0, false);
    } else if (lk === "list") {
      for (const list of asArray(value)) {
        if (list && typeof list === "object") walkList(list, 0);
      }
    }
  }

  return out;
}

export {
  attachDocumentOrder,
  getAttr,
  flattenOdfText,
  paragraphText,
  styleNamesIn,
  extractCellLines,
  extractTextContainerBlocks,
  extractTextContainerLines,
  extractListLines,
  hasDirectTextContent,
};
