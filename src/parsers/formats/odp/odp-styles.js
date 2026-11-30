// Resolução de estilos ODF usada pelo parser ODP.
//
// O ODF guarda estilos em `office:styles` (styles.xml) e
// `office:automatic-styles` (content.xml e styles.xml). Cada `style:style`
// tem `style:name` + `style:family` e pode herdar de um pai via
// `style:parent-style-name`. Estes helpers resolvem tamanho de página,
// cor de fundo do slide, font-size de spans/parágrafos e cores de formas —
// tudo o que o parser precisa para montar o layout intermediário.

export {
  parseMeasurementToCm,
  cmToPx,
  normalizeOdpColor,
  parseFoClip,
} from "./odp-styles-values.js";
export {
  buildOdpStyleContext,
  findStyleEntry,
  buildStyleChain,
} from "./odp-styles-chain.js";
export {
  resolveSlideSizePx,
  resolveDrawingPageBackground,
  resolveGraphicColors,
  resolveGraphicClip,
  calculateOdpCropRatios,
} from "./odp-styles-layout.js";
export {
  resolveFontSizePt,
  resolveTextFontSizePx,
  buildOdpListStyleMap,
  resolveTextBold,
  resolveTextAlign,
} from "./odp-styles-text.js";
