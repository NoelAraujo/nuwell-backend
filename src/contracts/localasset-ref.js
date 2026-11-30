// Dono único do esquema `localasset://`.
//
// A referência aponta para bytes que ficaram no registro local do navegador
// (IndexedDB). Tem TRÊS formas aceitas, com semânticas diferentes:
//
//   1. `localasset://<uuid>`
//      Forma dominante. Os bytes ficaram no cliente e o slide linka por uuid.
//      Foi exatamente a falta desta forma que produziu o bug "Imagem não
//      encontrada": o sanitizador de `parsers/formats/shared/util.js` rejeitava
//      o ref e o `src` caía para `#` (ver AGENTS.md §3). Centralizar aqui
//      impede que uma das oito regexes locais se esqueça dela e reabra o bug.
//
//   2. `localasset://<uuid>/crop/<l>_<t>_<r>_<b>`
//      O backend leu o `srcRect` do XML e computou o recorte, mas não pode
//      executá-lo (não tem bytes). O frontend lê o blob pelo uuid e corta
//      antes de renderizar. Um ref distinto permite que a mesma imagem
//      apareça inteira num slide e recortada noutro.
//
//   3. `localasset://<pasta>/<arquivo>`
//      Forma antiga, mantida por compatibilidade com uploads que ainda não
//      passaram pela otimização do manifesto de mídia.
//
// `LOCAL_ASSET_REF` é a regex CANÔNICA que aceita as três formas. É byte a
// byte a regex do sanitizador em `parsers/formats/shared/util.js` (este byte
// lock é firmado por `src/tests/localasset-ref.spec.js`); qualquer divergência
// reintroduziria o bug citado.
//
// `LOCAL_ASSET_PREFIX` é a versão frouxa — "começa com `localasset://`" —
// usada quando o caller só quer saber se o valor pode ser nosso (sem
// comprometer-se com validação completa).
//
// `LOCAL_ASSET_UUID_ONLY` é a forma estrita sem sufixo. O manifesto de mídia
// usa esta forma para filtrar entradas que sobrevivem a um round-trip
// pptx/odp sem precisar de rewrite para `crop/`.
//
// Utilitários:
//   - `hasLocalAssetPrefix(value)`        — checa só o prefixo
//   - `isLocalAssetRef(value)`            — validação completa (3 formas)
//   - `extractLocalAssetId(value)`        — uuid ou null (aceita `…/crop/…`)
//   - `parseCropRef(value)`               — `{ id, crop }` ou null
//                                           (só a forma com recorte)
//   - `buildCropRef(id, crop)`            — string; `crop` é a chave textual
//   - `forEachLocalAssetRef(text, fn)`    — itera todas as ocorrências

/**
 * Prefixo solto `localasset://` (ancorado só no início, case-insensitive).
 * Para "este valor é potencialmente nosso?".
 *
 * @type {RegExp}
 */
export const LOCAL_ASSET_PREFIX = /^localasset:\/\//i;

/**
 * O uuid canônico 8-4-4-4-12. Exposto como string para que validações novas
 * possam compor regex sem reinventar o formato.
 */
export const LOCAL_ASSET_UUID =
  "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/**
 * Regex CANÔNICA de validação. Aceita as três formas (uuid, uuid+recorte,
 * pasta/arquivo). SEM grupos de captura — deve permanecer byte a byte igual à
 * regex do sanitizador em `parsers/formats/shared/util.js:52`.
 *
 * @type {RegExp}
 */
export const LOCAL_ASSET_REF = new RegExp(
  `^localasset:\\/\\/(?:${LOCAL_ASSET_UUID}(?:\\/crop\\/-?\\d+_-?\\d+_-?\\d+_-?\\d+)?|[a-z0-9_-]+\\/[a-z0-9._-]+)$`,
  "i",
);

/**
 * Forma estrita uuid puro, sem sufixo. Usada pelo manifesto de mídia para
 * filtrar refs que sobrevivem a um round-trip limpo pelo parser (pptx/odp) —
 * qualquer ref que vire `crop/...` é reescrito separado via `buildCropRef`.
 *
 * @type {RegExp}
 */
export const LOCAL_ASSET_UUID_ONLY = /^localasset:\/\/([0-9a-f-]{36})$/i;

// ----------------------------------------------------------------------------
// Regexes auxiliares (não exportadas): versões com grupos de captura para os
// helpers que precisam extrair dados. Mantidas aqui para que `LOCAL_ASSET_REF`
// possa permanecer sem capturas (lock de bytes com util.js).
// ----------------------------------------------------------------------------

/** Captura o uuid em forma simples ou com `…/crop/…` (sem a forma legada). */
const LOCAL_ASSET_REF_WITH_UUID = new RegExp(
  `^localasset:\\/\\/(${LOCAL_ASSET_UUID})(?:\\/crop\\/-?\\d+_-?\\d+_-?\\d+_-?\\d+)?$`,
  "i",
);

/** Captura (uuid, chave do recorte) na forma com `/crop/…`. */
const LOCAL_ASSET_CROP_REF = new RegExp(
  `^localasset:\\/\\/(${LOCAL_ASSET_UUID})\\/crop\\/(-?\\d+_-?\\d+_-?\\d+_-?\\d+)$`,
  "i",
);

/** Versão não-ancorada do `LOCAL_ASSET_REF` para iteração (sem `^`/`$`). */
const LOCAL_ASSET_REF_GLOBAL = new RegExp(
  LOCAL_ASSET_REF.source.replace(/^\^/, "").replace(/\$$/, ""),
  "gi",
);

/**
 * Verdadeiro quando `value` casa uma das três formas canônicas.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
export function isLocalAssetRef(value) {
  return LOCAL_ASSET_REF.test(String(value == null ? "" : value).trim());
}

/**
 * Verdadeiro quando `value` começa com `localasset://`. Não tenta validar
 * a forma — usada quando o caller só quer saber se vale apurar mais.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
export function hasLocalAssetPrefix(value) {
  return LOCAL_ASSET_PREFIX.test(String(value == null ? "" : value));
}

/**
 * Extrai o uuid de `localasset://<uuid>` ou `localasset://<uuid>/crop/…`.
 * Devolve `null` para a forma legada `localasset://pasta/arquivo` (não tem
 * uuid) e para qualquer entrada que não case.
 *
 * @param {unknown} value
 * @returns {string | null}
 */
export function extractLocalAssetId(value) {
  const trimmed = String(value == null ? "" : value).trim();
  if (!trimmed) return null;
  const match = LOCAL_ASSET_REF_WITH_UUID.exec(trimmed);
  return match ? match[1] : null;
}

/**
 * Decodifica a forma com recorte `localasset://<uuid>/crop/<l>_<t>_<r>_<b>`
 * em `{ id, crop }`. Devolve `null` para refs sem recorte ou com formato
 * inválido (a forma simples tem `parseCropRef(x) === null`, mas o uuid pode
 * ainda ser extraído via `extractLocalAssetId`).
 *
 * @param {unknown} value
 * @returns {{ id: string, crop: string } | null}
 */
export function parseCropRef(value) {
  const trimmed = String(value == null ? "" : value).trim();
  if (!trimmed) return null;
  const match = LOCAL_ASSET_CROP_REF.exec(trimmed);
  return match ? { id: match[1], crop: match[2] } : null;
}

/**
 * Constrói `localasset://<uuid>/crop/<chave>` a partir do uuid e da chave
 * textual (formato `<l>_<t>_<r>_<b>` produzido por `cropKeyOf` no manifesto
 * de mídia). A chave é inserida literalmente — o caller é responsável por
 * garantir o formato.
 *
 * @param {string} id
 * @param {string} crop
 * @returns {string}
 */
export function buildCropRef(id, crop) {
  const uuid = String(id == null ? "" : id).trim();
  const key = String(crop == null ? "" : crop).trim();
  if (!uuid) return "";
  if (!key) return `localasset://${uuid}`;
  return `localasset://${uuid}/crop/${key}`;
}

/**
 * Itera todas as ocorrências de refs canônicas em `text`, chamando `fn`
 * com a string completa e o uuid extraído. Para refs no formato legada o
 * `uuid` passado à callback é `null`.
 *
 * @param {string} text
 * @param {(ref: string, uuid: string | null) => void} fn
 * @returns {void}
 */
export function forEachLocalAssetRef(text, fn) {
  if (typeof fn !== "function") return;
  const source = String(text == null ? "" : text);
  if (!source) return;
  const pattern = new RegExp(
    LOCAL_ASSET_REF_GLOBAL.source,
    LOCAL_ASSET_REF_GLOBAL.flags,
  );
  let match;
  while ((match = pattern.exec(source)) !== null) {
    const ref = match[0];
    // Refs no formato legada (pasta/arquivo) casam `LOCAL_ASSET_REF` mas
    // não têm uuid para extrair.
    const uuid = extractLocalAssetId(ref);
    fn(ref, uuid);
    if (match.index === pattern.lastIndex) {
      // Defesa contra match de largura zero — a pattern atual nunca produz
      // isso, mas mantém o iterador honesto se alguém compor com nova fonte.
      pattern.lastIndex += 1;
    }
  }
}
