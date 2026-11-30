// Mapa e cadeia de herança dos estilos ODF do parser ODP.
// Código movido verbatim de odp-styles.js.

import { getChildren, getDescendantsByLocalName } from "../pptx/xml-utils.js";
import { getAttr } from "./odp-xml.js";

/**
 * Coleta os `style:style` de um documento ODF (office:styles e
 * office:automatic-styles) em um Map por `style:name`.
 *
 * @param {object} doc Documento raiz parseado (office:document-styles ou
 * office:document-content — os contêineres são localizados por descendência)
 * @returns {Map<string, object>}
 */
function collectStyleMap(doc) {
  const map = new Map();
  if (!doc || typeof doc !== "object") return map;

  const containers = [
    ...getDescendantsByLocalName(doc, "automatic-styles"),
    ...getDescendantsByLocalName(doc, "styles"),
  ];

  for (const container of containers) {
    if (!container || typeof container !== "object") continue;
    for (const styleNode of getChildren(container, "style")) {
      if (!styleNode || typeof styleNode !== "object") continue;
      const name = getAttr(styleNode, "style", "name");
      if (!name) continue;
      const family = getAttr(styleNode, "style", "family");
      map.set(name, { name, family, node: styleNode });
    }
  }

  return map;
}

/**
 * Construção do contexto de estilos do documento: mapa de content.xml
 * (automatic-styles) e mapa de styles.xml (office:styles + automatic-styles),
 * consultados nessa ordem.
 *
 * @param {{ contentDoc: object, stylesDoc: object }} param0
 * @returns {{ contentStyles: Map, stylesStyles: Map }}
 */
function buildOdpStyleContext({ contentDoc, stylesDoc }) {
  return {
    contentStyles: collectStyleMap(contentDoc),
    stylesStyles: collectStyleMap(stylesDoc),
  };
}

/**
 * Localiza um `style:style` pelo nome, respeitando a precedência
 * content.xml → styles.xml. `family` é usado como filtro quando fornecido.
 *
 * @param {string} name
 * @param {Map<string, object>[]} maps
 * @param {string} [family]
 * @returns {object | null}
 */
function findStyleEntry(name, maps, family = "") {
  const wanted = String(name || "").trim();
  if (!wanted) return null;
  for (const map of maps) {
    const entry = map.get(wanted);
    if (!entry) continue;
    if (family && entry.family && entry.family !== family) continue;
    return entry;
  }
  return null;
}

/**
 * Caminha a cadeia de herança de um estilo (pai via style:parent-style-name)
 * até profundidade 6, retornando os nós visitados em ordem (mais próximo
 * primeiro). Guarda contra ciclos.
 *
 * @param {string} styleName
 * @param {Map<string, object>[]} maps
 * @param {string} [family]
 * @returns {Array<{ node: object, name: string, family: string }>}
 */
function buildStyleChain(styleName, maps, family = "") {
  const chain = [];
  const seen = new Set();
  let current = String(styleName || "").trim();

  for (let depth = 0; depth < 6 && current && !seen.has(current); depth += 1) {
    seen.add(current);
    const entry = findStyleEntry(current, maps, family);
    if (!entry) break;
    chain.push(entry);
    current = getAttr(entry.node, "style", "parent-style-name");
  }

  return chain;
}

export {
  collectStyleMap,
  buildOdpStyleContext,
  findStyleEntry,
  buildStyleChain,
};
