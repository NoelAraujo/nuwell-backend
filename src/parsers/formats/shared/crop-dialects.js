// Conhecedor único dos dialetos de recorte de imagem usados pelos parsers
// PPTX (`a:srcRect`) e ODP (`fo:clip`). Cada formato traz o recorte em
// unidades diferentes e exige fatores diferentes; este módulo isola esse
// conhecimento para que os parsers só precisem extrair o nodo cru e delegar
// a aritmética aqui.
//
// A normalização (`normalizeCropRatios`) continua vivendo em
// `src/utils/image-crop.js` porque é compartilhada com o executor físico do
// recorte (`cropImageBuffer`) — este módulo apenas conhece a tradução do
// dialeto para os ratios.

import { normalizeCropRatios } from "../../../utils/image-crop.js";

/**
 * `a:srcRect` no PPTX/DrawingML é expresso em "percentual mil": cada lado é
 * a porcentagem multiplicada por 100000 (16% → `16000`). O sinal é
 * preservado: negativo expande a área visível além da imagem (preenchimento).
 */
export const PPTX_SRC_RECT_UNITS = 100000;

/**
 * `fo:clip` no ODP é expresso em centímetros; o parser converte para pixels
 * CSS a 96 DPI (mesma convenção do layout intermediário do PPTX).
 *
 * `cmToPx(cm) = cm * 96 / 2.54` ⇒ fator por cm é `96 / 2.54`.
 *
 * Sinal preservado: `fo:clip` negativo significa que o quadro mostra mais área
 * do que a imagem tem (preenchimento).
 */
export const ODP_CLIP_UNITS_PER_CM = 96 / 2.54;

/**
 * Converte centímetros em pixels CSS (96 dpi). Espelha `cmToPx` em
 * `odp-styles.js:56` — duplicado aqui para que `crop-dialects.js` seja um
 * módulo-folha, sem dependência de nenhum dos parsers que dele dependem.
 *
 * @param {number} cm
 * @returns {number}
 */
function cmToPx(cm) {
  return cm * ODP_CLIP_UNITS_PER_CM;
}

/**
 * Converte um nodo `a:srcRect` em ratios de recorte PPTX.
 *
 * Retorna `null` se o nodo for ausente — quem chama já deve ter extraído o
 * filho `srcRect` do `blipFill` correspondente.
 *
 * @param {object | null | undefined} srcRect Nodo `a:srcRect` (objeto cru do
 *   fast-xml-parser; atributos prefixados com `@_`)
 * @returns {{ leftRatio: number, topRatio: number, rightRatio: number, bottomRatio: number } | null}
 */
export function cropRatiosFromPptxSrcRect(srcRect) {
  if (!srcRect) return null;
  const l = Number(srcRect["@_l"]) || 0;
  const t = Number(srcRect["@_t"]) || 0;
  const r = Number(srcRect["@_r"]) || 0;
  const b = Number(srcRect["@_b"]) || 0;
  // Sinal preservado: `a:srcRect` negativo expande a área visível além da
  // imagem (preenchimento), e o limite é aplicado ao par de lados oposto —
  // não a cada lado isolado.
  return normalizeCropRatios({
    leftRatio: l / PPTX_SRC_RECT_UNITS,
    topRatio: t / PPTX_SRC_RECT_UNITS,
    rightRatio: r / PPTX_SRC_RECT_UNITS,
    bottomRatio: b / PPTX_SRC_RECT_UNITS,
  });
}

/**
 * Converte um `fo:clip` em cm mais as dimensões em pixels da imagem em
 * ratios de recorte ODP.
 *
 * Retorna `null` quando `clip` está ausente ou quando a imagem crua tem
 * largura/altura zero (não há o que cortar).
 *
 * @param {object} params
 * @param {{ topCm: number, rightCm: number, bottomCm: number, leftCm: number } | null | undefined} params.clip
 * @param {number} params.rawWidthPx Largura em pixels do buffer da imagem
 * @param {number} params.rawHeightPx Altura em pixels do buffer da imagem
 * @returns {{ leftRatio: number, topRatio: number, rightRatio: number, bottomRatio: number } | null}
 */
export function cropRatiosFromOdpClip({ clip, rawWidthPx, rawHeightPx }) {
  if (!clip || !rawWidthPx || !rawHeightPx) return null;

  const topPx = Math.round(cmToPx(clip.topCm || 0));
  const bottomPx = Math.round(cmToPx(clip.bottomCm || 0));
  const leftPx = Math.round(cmToPx(clip.leftCm || 0));
  const rightPx = Math.round(cmToPx(clip.rightCm || 0));

  // O sinal é preservado: `fo:clip` negativo significa que o quadro mostra
  // mais área do que a imagem tem (preenchimento). Zerar só o lado negativo
  // mantendo o positivo distorceria a proporção final.
  return normalizeCropRatios({
    leftRatio: leftPx / rawWidthPx,
    rightRatio: rightPx / rawWidthPx,
    topRatio: topPx / rawHeightPx,
    bottomRatio: bottomPx / rawHeightPx,
  });
}

/**
 * Variante de `cropRatiosFromOdpClip` que recebe as dimensões cruas em cm
 * (em vez de pixels). Útil para o teste de equivalência entre dialetos, pois
 * elimina o arredondamento intermediário da conversão cm→px e permite
 * comparar ratios exatos contra o caminho PPTX (`l / 100000`).
 *
 * A aritmética é equivalente ao caminho em pixels quando não há perda de
 * arredondamento: `cm * (96/2.54) ÷ (cmWidth * 96/2.54)` colapsa para
 * `cm ÷ cmWidth` no caso exato.
 *
 * @param {object} params
 * @param {{ topCm: number, rightCm: number, bottomCm: number, leftCm: number } | null | undefined} params.clip
 * @param {number} params.rawWidthCm Largura da imagem em centímetros
 * @param {number} params.rawHeightCm Altura da imagem em centímetros
 * @returns {{ leftRatio: number, topRatio: number, rightRatio: number, bottomRatio: number } | null}
 */
export function cropRatiosFromOdpClipCm({ clip, rawWidthCm, rawHeightCm }) {
  if (!clip || !rawWidthCm || !rawHeightCm) return null;
  return normalizeCropRatios({
    leftRatio: (clip.leftCm || 0) / rawWidthCm,
    rightRatio: (clip.rightCm || 0) / rawWidthCm,
    topRatio: (clip.topCm || 0) / rawHeightCm,
    bottomRatio: (clip.bottomCm || 0) / rawHeightCm,
  });
}
