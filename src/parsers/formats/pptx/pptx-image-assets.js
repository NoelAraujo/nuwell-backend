// Coleta das imagens de UM slide do PPTX (fundo, p:pic e preenchimento de
// forma), com recorte e referências de asset. Muta a lista de assets do deck.

import path from "path";

import { cropImageBuffer } from "../../../utils/image-crop.js";
import {
  collectShapeFillPictures,
  extractSrcRect,
  extractShapeMask,
} from "./picture-extractor.js";
import {
  findManifestEntry,
  buildCroppedLocalRef,
  croppedPixelDimensions,
  cropKeyOf,
  mediaDebug,
} from "../shared/media-manifest.js";
import { getFirstChild } from "./xml-utils.js";
import { extractNodeBounds } from "./color-resolver.js";
import { contentTypeFromExtension, joinRelTarget } from "./zip-utils.js";
import { emuToPx } from "./pptx-frame-builder.js";

async function collectPptxImageAssets({
  zip,
  slidePath,
  slideRels,
  cSld,
  pictureNodes,
  spTree,
  mediaManifest,
  includeAssetData,
  assets,
}) {
  const imageRefs = [];
  const pictureBlocks = [];

  const bgNode = cSld ? getFirstChild(cSld, "bg") : null;
  const bgPrNode = bgNode ? getFirstChild(bgNode, "bgPr") : null;
  const bgBlipFillNode = bgPrNode ? getFirstChild(bgPrNode, "blipFill") : null;
  const bgBlipNode = bgBlipFillNode
    ? getFirstChild(bgBlipFillNode, "blip")
    : null;
  const bgEmbedId = String(bgBlipNode?.["@_r:embed"] || "").trim();
  if (bgEmbedId) {
    const bgRel = slideRels.get(bgEmbedId);
    if (bgRel) {
      const bgAssetPath = joinRelTarget(slidePath, bgRel.target);
      const bgAssetMeta = {
        relId: bgEmbedId,
        path: bgAssetPath,
        isBackground: true,
        contentType: contentTypeFromExtension(bgAssetPath),
      };

      if (includeAssetData) {
        const assetFile = zip.file(bgAssetPath);
        if (assetFile) {
          bgAssetMeta.base64 = await assetFile.async("base64");
        }
      }

      imageRefs.push(bgAssetMeta);
      assets.push({
        path: bgAssetPath,
        contentType: bgAssetMeta.contentType,
        base64: bgAssetMeta.base64,
      });
    }
  }

  for (const picNode of pictureNodes) {
    const blipFill = getFirstChild(picNode, "blipFill");
    const blip = blipFill ? getFirstChild(blipFill, "blip") : null;
    const embedId = String(blip?.["@_r:embed"] || "").trim();
    if (!embedId) continue;

    const relEntry = slideRels.get(embedId);
    if (!relEntry) continue;
    const assetPath = joinRelTarget(slidePath, relEntry.target);
    const bounds = extractNodeBounds(picNode);
    const crop = extractSrcRect(blipFill);
    const spPr = getFirstChild(picNode, "spPr");
    const mask = extractShapeMask(spPr);

    let finalAssetPath = assetPath;
    let finalBase64 = undefined;
    const contentType = contentTypeFromExtension(assetPath);

    const assetFile = zip.file(assetPath);
    let rawBuffer = null;
    if (assetFile && (includeAssetData || crop)) {
      rawBuffer = await assetFile.async("nodebuffer");
    }

    const manifestEntry = findManifestEntry(mediaManifest, assetPath);

    if (crop && rawBuffer) {
      const croppedRes = cropImageBuffer({
        buffer: rawBuffer,
        contentType,
        filePath: assetPath,
        crop,
      });
      if (croppedRes.cropped) {
        const sourceExt = path.posix.extname(assetPath);
        const base = assetPath.slice(0, -sourceExt.length);
        // O corte pode trocar a extensão: recorte com preenchimento
        // vira PNG para preservar a área transparente.
        const ext = croppedRes.extension || sourceExt;
        finalAssetPath = `${base}_crop_${cropKeyOf(crop)}${ext}`;
        if (includeAssetData) {
          finalBase64 = croppedRes.buffer.toString("base64");
        }
        assets.push({
          path: finalAssetPath,
          contentType: croppedRes.contentType || contentType,
          base64: finalBase64,
          width: croppedRes.width,
          height: croppedRes.height,
        });
      }
    } else if (crop && manifestEntry?.ref) {
      // Sem bytes: o backend não corta; o frontend lê o blob e corta.
      const sourceExt = path.posix.extname(assetPath);
      const base = assetPath.slice(0, -sourceExt.length);
      finalAssetPath = `${base}_crop_${cropKeyOf(crop)}${sourceExt}`;
      const dims =
        manifestEntry.width && manifestEntry.height
          ? croppedPixelDimensions(
              { width: manifestEntry.width, height: manifestEntry.height },
              crop,
            )
          : { width: undefined, height: undefined };
      assets.push({
        path: finalAssetPath,
        contentType,
        localRef: buildCroppedLocalRef(manifestEntry.ref, crop),
        localOnly: true,
        width: dims.width,
        height: dims.height,
      });
      mediaDebug("pptx", "recorte calculado sem bytes → frontend recorta", {
        path: finalAssetPath,
        crop,
      });
    }

    if (!finalBase64 && includeAssetData && rawBuffer && !crop) {
      finalBase64 = rawBuffer.toString("base64");
    }

    const assetMeta = {
      relId: embedId,
      path: finalAssetPath,
      isBackground: false,
      contentType,
      base64: finalBase64,
    };

    imageRefs.push(assetMeta);
    pictureBlocks.push({
      path: finalAssetPath,
      bounds,
      crop,
      mask,
      widthPx: emuToPx(bounds?.cx),
      heightPx: emuToPx(bounds?.cy),
    });
    if (finalAssetPath === assetPath) {
      assets.push({
        path: finalAssetPath,
        contentType: assetMeta.contentType,
        base64: assetMeta.base64,
      });
    }
  }

  // ── Imagens como preenchimento de forma (Canva) ──────────────────────
  // Muitas fotos não são `p:pic` e sim `a:blipFill` num `p:sp`, às vezes
  // dentro de grupo com transform próprio. Sem isto o slide perde a imagem
  // E a estrutura de colunas (texto|imagem deixa de virar tabela).
  const fillPictures = collectShapeFillPictures(spTree);
  for (const fill of fillPictures) {
    const relEntry = slideRels.get(fill.relId);
    if (!relEntry) continue;
    const assetPath = joinRelTarget(slidePath, relEntry.target);
    const crop = fill.crop || null;

    let finalAssetPath = assetPath;
    let finalBase64 = undefined;
    const contentType = contentTypeFromExtension(assetPath);

    const assetFile = zip.file(assetPath);
    let rawBuffer = null;
    if (assetFile && (includeAssetData || crop)) {
      rawBuffer = await assetFile.async("nodebuffer");
    }

    const manifestEntry = findManifestEntry(mediaManifest, assetPath);

    if (crop && rawBuffer) {
      const croppedRes = cropImageBuffer({
        buffer: rawBuffer,
        contentType,
        filePath: assetPath,
        crop,
      });
      if (croppedRes.cropped) {
        const ext = path.posix.extname(assetPath);
        const base = assetPath.slice(0, -ext.length);
        finalAssetPath = `${base}_crop_${cropKeyOf(crop)}${ext}`;
        if (includeAssetData) {
          finalBase64 = croppedRes.buffer.toString("base64");
        }
        assets.push({
          path: finalAssetPath,
          contentType,
          base64: finalBase64,
          width: croppedRes.width,
          height: croppedRes.height,
        });
      }
    } else if (crop && manifestEntry?.ref) {
      // Sem bytes: o backend não corta; o frontend lê o blob e corta.
      const ext = path.posix.extname(assetPath);
      const base = assetPath.slice(0, -ext.length);
      finalAssetPath = `${base}_crop_${cropKeyOf(crop)}${ext}`;
      const dims =
        manifestEntry.width && manifestEntry.height
          ? croppedPixelDimensions(
              { width: manifestEntry.width, height: manifestEntry.height },
              crop,
            )
          : { width: undefined, height: undefined };
      assets.push({
        path: finalAssetPath,
        contentType,
        localRef: buildCroppedLocalRef(manifestEntry.ref, crop),
        localOnly: true,
        width: dims.width,
        height: dims.height,
      });
      mediaDebug("pptx", "recorte calculado sem bytes → frontend recorta", {
        path: finalAssetPath,
        crop,
      });
    }

    if (!finalBase64 && includeAssetData && rawBuffer && !crop) {
      finalBase64 = rawBuffer.toString("base64");
    }

    const assetMeta = {
      relId: fill.relId,
      path: finalAssetPath,
      isBackground: false,
      contentType,
      base64: finalBase64,
    };

    imageRefs.push(assetMeta);
    pictureBlocks.push({
      path: finalAssetPath,
      bounds: fill.bounds,
      crop,
      mask: fill.mask,
      widthPx: emuToPx(fill.bounds?.cx),
      heightPx: emuToPx(fill.bounds?.cy),
    });
    if (finalAssetPath === assetPath) {
      assets.push({
        path: finalAssetPath,
        contentType: assetMeta.contentType,
        base64: assetMeta.base64,
      });
    }
  }

  return { imageRefs, pictureBlocks };
}

export { collectPptxImageAssets };
