import { defineParserAdapter } from "../../parser-adapter.js";
import { parsePptx } from "./pptx-parser.js";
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
 * slide (colunas/grades viram tabela, títulos e pares rótulo/descrição).
 *
 * Qualquer falha cai no markdown linear do parser — o motor é um refinamento.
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
      name: slide?.slidePath || `slide-${slide.index ?? index + 1}`,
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

function toIntermediatePptxSlide(slide, index, layoutMarkdown, preparedSlide) {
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
    content:
      layoutMarkdown || slide.content || slide.markdown || slide.html || "",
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

export const pptxAdapter = defineParserAdapter({
  parserType: "pptx",
  async probe({ file }) {
    return file.extension === "pptx";
  },
  async ingest({ buffer }) {
    return { buffer: Buffer.from(buffer || Buffer.alloc(0)) };
  },
  async parse({ ingestion }) {
    const result = await parsePptx(ingestion.buffer, {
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
        toIntermediatePptxSlide(
          slide,
          index,
          layout.markdownList[index],
          layout.preparedSlides[index],
        ),
      ),
      file,
      parserType: "pptx",
      tikzRenderer,
      parseSettings,
      decorateSlide: ({ sourceSlide }) => ({
        pptxMeta: sourceSlide.pptxMeta,
      }),
    });

    // Quando o body markdown ficou vazio porque o(s) shape(s) do slide foi
    // promovido(s) a standalone-url-image (URLs colados pelo professor),
    // o slide renderiza em branco nos frontends que NAO leem
    // pptxMeta.layout.elements (caso atual do MarkdownSlide.tsx).
    //
    // Workaround: sintetizar o body markdown como `![url](url)` para cada
    // standalone-url-image element, e remover esses elements do layout
    // (caso contrario o frontend que renderiza layout renderizaria DUAS
    // vezes a imagem).
    //
    // Quando o frontend passar a renderizar layout elements, basta
    // remover este bloco que o caminho via layout volta a funcionar.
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

      // Acumula URLs do textbox no body. Video incorporavel vira o cartao
      // `md-video-embed` direto; imagem continua como `![url](url)` (baixada
      // pelo AssetResolver depois).
      const urlLines = urlElements
        .map((el) => {
          const embed = resolveVideoEmbed(el.src);
          return embed ? buildVideoEmbedHtml(embed) : `![${el.src}](${el.src})`;
        })
        .join("\n");
      slide.content = slide.content
        ? `${slide.content}\n\n${urlLines}`
        : urlLines;

      // Remove esses elements do layout para evitar duplicacao visual.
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

    // Validate against unified contract before returning
    const validation = ParserValidationService.validateNormalizedOutput(
      normalized,
      "pptx",
    );
    if (!validation.success) {
      throw new Error(
        `PPTX adapter output validation failed: ${validation.error.message}`,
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

      // Sem bytes no pacote: a mídia ficou no navegador do professor e o
      // manifesto já traz a referência local. O servidor só guarda o metadado.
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
          parserType: "pptx",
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
      "pptx",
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
        toIntermediatePptxSlide(
          slide,
          index,
          layout.markdownList[index],
          layout.preparedSlides[index],
        ),
      ),
    });

    // URLs standalone NAO vao pelo markdown intermediary (foram promovidos a
    // layout elements e excluidos do bodyLines para nao duplicar no slide).
    // Precisamos adiciona-los aqui para que o asset resolver saiba baixar
    // a imagem remota.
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

    // Collect the set of asset paths that the parser extracted from the zip.
    const registeredPaths = new Set(
      (parsed?.assets || [])
        .map((a) => String(a?.path || "").trim())
        .filter(Boolean),
    );

    // Verify that every image src used in the layout elements has a corresponding
    // registered asset. Paths that are NOT in the asset list indicate an extraction
    // gap — the image bytes were not captured by parsePptx and will be broken links
    // in the rendered output.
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
        code: "PPTX_UNREGISTERED_LAYOUT_IMAGES",
        message: `${unresolved.length} layout image path(s) were referenced but not extracted as assets. These will render as broken images unless the build layer resolves them externally.`,
        data: { paths: [...new Set(unresolved)] },
      });
    }

    return diagnostics;
  },
});
