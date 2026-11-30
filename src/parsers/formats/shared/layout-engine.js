// Motor de layout geométrico compartilhado (ODP/PPTX → Markdown).
//
// Porte do experimento `mockup/odp_layout_exp` (Python) para o backend. A ideia:
// apresentações trazem coordenadas exatas de cada frame, então reconhecer o
// layout é um problema **geométrico e determinístico** — colunas viram tabela,
// grades preservam o pareamento, rótulo+descrição viram bullets.
//
// Regras principais (ver README de `odp_layout_exp`):
//   1. eixo do corte por estrutura: grade-de-linhas (>=3 faixas, >=2 divisíveis)
//      ou colunas; elemento largo que bloqueia o corte vertical (L-shape) força
//      o corte em linhas;
//   2. pré-mascaramento de frames que atravessam faixas (foto alta) que voltam
//      como coluna/linha depois;
//   3. faixas de colunas alinhadas viram UMA tabela (clustering por
//      sobreposição horizontal) e colunas com faixas empilhadas viram grade;
//   4. título por `presentation:class` quando existe, senão por tamanho de
//      fonte (mediana do corpo sobre parágrafos);
//   5. subtítulos de corpo e pares rótulo/descrição (negrito) com guarda de
//      repetição — o `bold` de exports do Canva é inconsistente.
//
// Unidades: o motor converte os bounds de px (96dpi) para cm internamente
// (`renderSlideMarkdown` em `layout-emit.js` faz a conversão; a tolerância e
// as heurísticas de segmentação/classificação continuam em cm), para manter
// as tolerâncias iguais às do experimento.
//
// Separação por etapa (cartão BE-03):
//   - `frame-utils.js`   → geometria/predicados puros sobre frames/blocos;
//   - `layout-prepare.js`→ preparação (chrome, decoração, label pairs, fundo);
//   - `layout-emit.js`   → emissão de HTML/Markdown;
//   - `layout-segmentation.js` → splits por eixo e clustering de colunas;
//   - `layout-tree.js`         → masking, `segment` e `normalizeLayout`;
//   - `layout-classify.js`     → títulos/subtítulos/subtítulos de corpo;
//   - este módulo              → re-export do pipeline público.

import {
  chromeKeys,
  decorationAssets,
  dropTablePreviewImages,
  isSlideBackgroundImage,
  mergeLabelPairs,
  prepareSlides,
} from "./layout-prepare.js";
import { renderDeckMarkdown, renderSlideMarkdown } from "./layout-emit.js";

// ──────────────────────────────────────────────────────────── re-exports

// API pública preservada (invariante do cartão BE-03): consumidores externos
// continuam importando daqui.
export { LAYOUT_TOL_CM } from "./layout-segmentation.js";
export { crossLayoutFrames, normalizeLayout, segment } from "./layout-tree.js";
export { classifyTitles, orderTitleFrames } from "./layout-classify.js";
export {
  decorationAssets,
  chromeKeys,
  isSlideBackgroundImage,
  prepareSlides,
  mergeLabelPairs,
  dropTablePreviewImages,
  renderSlideMarkdown,
  renderDeckMarkdown,
};
