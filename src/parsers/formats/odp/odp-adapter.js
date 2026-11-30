// Adaptador de formato ODP (OpenDocument Presentation) para o pipeline de
// apresentação. Segue o mesmo ciclo de vida do adaptador PPTX:
//   probe → ingest → parse → normalize → collectAssets → emitDiagnostics
//
// O `normalize` converte cada slide parseado em markdown intermediário
// (via shared/markdown-intermediate.js) antes de virar slide final — a
// convenção de todos os formatos do NuWell.
import { defineParserAdapter } from "../../parser-adapter.js";
import { parseOdp } from "./odp-parser.js";
import ParserValidationService from "../../shared/parser-validation.js";
import {
  collectMarkdownIntermediateAssets,
  dedupeAssetDescriptors,
  normalizeMarkdownIntermediateSlides,
} from "../shared/markdown-intermediate.js";
import {
  buildBrowserLocalAssetDescriptor,
  mediaDebug,
} from "../shared/media-manifest.js";
import { PPTX_STANDALONE_URL_IMAGE_ROLE } from "../../../contracts/asset-roles.js";
import {
  buildVideoEmbedHtml,
  resolveVideoEmbed,
} from "../shared/video-embed.js";
import { prepareSlides, renderDeckMarkdown } from "../shared/layout-engine.js";

function decodeEmbeddedAsset(asset) {
  const base64 = String(asset?.base64 || "").trim();
  if (!base64) return null;

  try {
    const buffer = Buffer.from(base64, "base64");
    return buffer.length > 0 ? buffer : null;
  } catch {
    return null;
  }
}

/**
 * Roda o motor de layout sobre os frames do parser e devolve um markdown por
 * slide (tabelas para colunas/grades, headings, pares rótulo/descrição).
 *
 * Qualquer falha cai no markdown linear do parser — o motor é um refinamento,
 * não um requisito.
 *
 * @param {object[]} parsedSlides
/**
 * Roda o motor de layout sobre os frames do parser e devolve um markdown por
 * slide (tabelas para colunas/grades, headings, pares rótulo/descrição).
 *
 * Qualquer falha cai no markdown linear do parser — o motor é um refinamento,
 * não um requisito.
 *
 * @param {object[]} parsedSlides
 * @returns {{ markdownList: string[], preparedSlides: object[] }}
 */
function buildLayout(parsedSlides) {
  try {
    const slidesWithIndex = (parsedSlides || []).map((slide, index) => ({
      frames: Array.isArray(slide?.frames) ? slide.frames : [],
      widthPx: slide?.widthPx,
      heightPx: slide?.heightPx,
      name: slide?.name || slide?.slidePath || `slide-${index + 1}`,
      originalIndex: index,
    }));
    const prepared = prepareSlides(slidesWithIndex);
    const mdList = renderDeckMarkdown(prepared);
    return {
      markdownList: mdList,
      preparedSlides: prepared,
    };
  } catch {
    return {
      markdownList: [],
      preparedSlides: [],
    };
  }
}

function toIntermediateOdpSlide(slide, index, layoutMarkdown, preparedSlide) {
  let title = slide.title;
  if (!title && layoutMarkdown) {
    const headingMatch = layoutMarkdown.match(/^##\s+([^\n\r]+)/m);
    if (headingMatch) {
      title = headingMatch[1].trim();
    }
  }

  const bgImage =
    preparedSlide?.backgroundImages?.[0] || slide.backgroundImage || undefined;

  return {
    title: title || `Slide ${index + 1}`,
    content: layoutMarkdown || slide.content || slide.markdown || "",
    isSubtopic: false,
    pptxMeta: {
      layoutName:
        typeof slide.pptxLayout?.layoutName === "string"
          ? slide.pptxLayout.layoutName
          : undefined,
      backgroundColor: slide.backgroundColor,
      backgroundImage: bgImage,
      backgroundImages:
        preparedSlide?.backgroundImages?.length > 0
          ? preparedSlide.backgroundImages
          : undefined,
      speakerNotes: slide.notesText || undefined,
      layout: slide.pptxLayout ?? undefined,
    },
  };
}

export const odpAdapter = defineParserAdapter({
  parserType: "odp",
  async probe({ file }) {
    return file.extension === "odp";
  },
  async ingest({ buffer }) {
    return { buffer: Buffer.from(buffer || Buffer.alloc(0)) };
  },
  async parse({ ingestion }) {
    const result = await parseOdp(ingestion.buffer, {
      includeAssetData: true,
    });
    return {
      slides: result.slides || [],
      assets: result.assets || [],
    };
  },
  async normalize({ parsed, file, tikzRenderer, parseSettings }) {
    const layout = buildLayout(parsed.slides);
    const slides = await normalizeMarkdownIntermediateSlides({
      sourceSlides: parsed.slides.map((slide, index) =>
        toIntermediateOdpSlide(
          slide,
          index,
          layout.markdownList[index],
          layout.preparedSlides[index],
        ),
      ),
      file,
      parserType: "odp",
      tikzRenderer,
      parseSettings,
      decorateSlide: ({ sourceSlide }) => ({
        pptxMeta: sourceSlide.pptxMeta,
      }),
    });

    // Mesmo workaround do adaptador PPTX: quando o body markdown fica vazio
    // porque o(s) textbox(es) do slide foi(ram) promovido(s) a
    // standalone-url-image (URLs colados pelo professor), sintetiza o body
    // como `![url](url)` e remove esses elements do layout (senão o frontend
    // que renderiza layout desenharia a imagem DUAS vezes).
    for (const slide of slides) {
      const urlElements = Array.isArray(slide?.pptxMeta?.layout?.elements)
        ? slide.pptxMeta.layout.elements.filter(
            (el) =>
              el?.type === "image" &&
              el?.role === PPTX_STANDALONE_URL_IMAGE_ROLE &&
              el?.src,
          )
        : [];
      if (!urlElements.length) continue;

      const urlLines = urlElements
        .map((el) => {
          const embed = resolveVideoEmbed(el.src);
          return embed ? buildVideoEmbedHtml(embed) : `![${el.src}](${el.src})`;
        })
        .join("\n");
      slide.content = slide.content
        ? `${slide.content}\n\n${urlLines}`
        : urlLines;

      slide.pptxMeta = {
        ...slide.pptxMeta,
        layout: {
          ...(slide.pptxMeta?.layout || {}),
          elements: (slide.pptxMeta?.layout?.elements || []).filter(
            (el) => el?.role !== PPTX_STANDALONE_URL_IMAGE_ROLE,
          ),
        },
      };
    }

    const normalized = {
      title: file.originalName,
      slides,
    };

    const validation = ParserValidationService.validateNormalizedOutput(
      normalized,
      "odp",
    );
    if (!validation.success) {
      throw new Error(
        `ODP adapter output validation failed: ${validation.error.message}`,
      );
    }

    return validation.data;
  },
  async collectAssets({ parsed, file, assetRegistry }) {
    const assets = [];

    for (const asset of Array.isArray(parsed?.assets) ? parsed.assets : []) {
      const assetPath = String(asset?.path || "").trim();
      const buffer = decodeEmbeddedAsset(asset);
      if (!assetPath) continue;

      // Sem bytes no pacote: a mídia ficou no navegador e o manifesto traz a
      // referência local. Nada é registrado no servidor.
      if (!buffer) {
        const localAsset = buildBrowserLocalAssetDescriptor({
          asset,
          assetPath,
          sourceFileId: file?.fileId,
        });
        if (localAsset) assets.push(localAsset);
        continue;
      }

      const assetId = assetRegistry.register(
        buffer,
        assetPath,
        asset?.contentType,
        {
          parserType: "odp",
          sourceFileId: file?.fileId,
        },
      );
      const metadata = assetRegistry.getAssetMetadata(assetId);

      assets.push({
        assetId,
        name: assetPath,
        origin: "embedded",
        status: "generated",
        resolvedUrl: `localasset://${assetId}`,
        mimeType: asset?.contentType,
        sizeBytes: buffer.length,
        width: metadata?.width ?? undefined,
        height: metadata?.height ?? undefined,
      });
    }

    mediaDebug(
      "odp",
      "collectAssets: registrados no servidor x mantidos locais",
      {
        totalAssetsNoParser: Array.isArray(parsed?.assets)
          ? parsed.assets.length
          : 0,
        registradosComBytes: assets.filter((asset) => !asset.localOnly).length,
        locaisSemBytes: assets.filter((asset) => asset.localOnly).length,
        semBytesESemManifesto: (Array.isArray(parsed?.assets)
          ? parsed.assets
          : []
        ).filter((asset) => !asset?.base64 && !asset?.localRef).length,
      },
    );

    const layout = buildLayout(parsed?.slides);
    const markdownAssets = await collectMarkdownIntermediateAssets({
      sourceSlides: (parsed?.slides || []).map((slide, index) =>
        toIntermediateOdpSlide(
          slide,
          index,
          layout.markdownList[index],
          layout.preparedSlides[index],
        ),
      ),
    });

    // URLs standalone não passam pelo markdown intermediário (foram
    // promovidos a layout elements e excluídos do body). Registra as refs
    // para o asset resolver baixar a imagem remota.
    const standaloneUrlAssets = [];
    for (const slide of Array.isArray(parsed?.slides) ? parsed.slides : []) {
      for (const element of Array.isArray(slide?.pptxLayout?.elements)
        ? slide.pptxLayout.elements
        : []) {
        if (
          element?.type === "image" &&
          element?.role === "standalone-url-image" &&
          element?.src
        ) {
          standaloneUrlAssets.push({
            name: String(element.src).trim(),
          });
        }
      }
    }

    return dedupeAssetDescriptors([
      ...assets,
      ...markdownAssets,
      ...standaloneUrlAssets,
    ]);
  },
  async emitDiagnostics({ parsed }) {
    const diagnostics = [];

    const registeredPaths = new Set(
      (parsed?.assets || [])
        .map((a) => String(a?.path || "").trim())
        .filter(Boolean),
    );

    const unresolved = [];
    for (const slide of parsed?.slides || []) {
      const elements = slide?.pptxLayout?.elements ?? [];
      for (const el of elements) {
        if (el.type === "image" && el.src) {
          const src = String(el.src).trim();
          if (src && !registeredPaths.has(src)) {
            unresolved.push(src);
          }
        }
      }
    }

    if (unresolved.length > 0) {
      diagnostics.push({
        level: "warning",
        code: "ODP_UNREGISTERED_LAYOUT_IMAGES",
        message: `${unresolved.length} layout image path(s) were referenced but not extracted as assets. These will render as broken images unless the build layer resolves them externally.`,
        data: { paths: [...new Set(unresolved)] },
      });
    }

    return diagnostics;
  },
});
