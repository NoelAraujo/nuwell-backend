// Asset role identifiers shared between parsers and the presentation builder.
//
// These are pure string literals (no runtime dependency), so they belong in the
// contracts layer rather than in services. Keeping them here prevents parsers
// from having to import from `services/` (which would invert the layer
// dependency: parsers are inputs to the builder, not consumers of it).

// Role do pptx layout element quando o parser promoveu um textbox cuja
// unica informacao e' uma URL http(s). Mantem-se sincronizado com o valor
// usado no pptx-parser.js para evitar typos silenciosos.
export const PPTX_STANDALONE_URL_IMAGE_ROLE = "standalone-url-image";

// Source tags usados pelo extractSlideAssetRefs para que o AssetResolverService
// saiba a ORIGEM da referencia e escolha o heuristico de download correto.
export const REF_SOURCE_MARKDOWN_IMAGE = "markdown-image";
export const REF_SOURCE_HTML_IMG = "html-img";
export const REF_SOURCE_HTML_ANCHOR = "html-anchor";
export const REF_SOURCE_DIRECTIVE = "directive";
export const REF_SOURCE_PPTX_PICTURE = "pptx-picture";
export const REF_SOURCE_PPTX_STANDALONE_URL = "pptx-standalone-url";
export const REF_SOURCE_FIGURE = "figure";
