// Manifesto de mídia mantida no navegador.
//
// O professor monta a apresentação no PowerPoint/Impress e já tem as imagens no
// disco dele. Subir esses bytes para o servidor só para o parser poder citá-los
// custa a rede de quem envia e enche o `asset_cache` de um conteúdo que nunca
// precisou sair da máquina. O frontend então remove as partes de mídia do
// arquivo ANTES do upload, guarda os bytes no registro local do navegador
// (`localasset://<uuid>`) e deixa este manifesto dentro do próprio arquivo:
//
//   nuwell/media-manifest.json
//   { "version": 1, "media": [ { "path": "ppt/media/image1.png",
//                               "ref": "localasset://<uuid>", ... } ] }
//
// O parser continua lendo todo o XML/relacionamentos (estrutura, geometria,
// texto, recorte) e, quando procura os bytes de uma imagem que não veio, troca
// o caminho do arquivo pela referência local do manifesto. Nada de bytes no
// servidor; o slide renderiza a partir do registro do navegador.

import { config } from "../../../config/env.js";

/** Caminho da parte que carrega o manifesto dentro do pacote Office. */
export const MEDIA_MANIFEST_PATH = "nuwell/media-manifest.json";

/** Prefixo do esquema de referência que os slides carregam. */
export const LOCAL_MEDIA_SCHEME = "localasset://";

// O esquema `localasset://` é dono único do módulo de contratos
// `contracts/localasset-ref.js`. Aqui só delegamos — não redefinimos regex.
import {
  LOCAL_ASSET_UUID_ONLY,
  buildCropRef,
  extractLocalAssetId,
} from "../../../contracts/localasset-ref.js";

/**
 * Alias local da regex do manifesto (uuid sem sufixo). Mantido por legibilidade
 * interna; é o mesmo símbolo exportado pelo módulo de contratos.
 */
const LOCAL_REF_PATTERN = LOCAL_ASSET_UUID_ONLY;

/**
 * Diagnóstico do caminho "mídia fica no navegador".
 *
 * Ligue com `DEBUG_MEDIA=1` (ou `DEBUG_ASSETS=1`, que já existia) e o servidor
 * imprime, por arquivo: se achou o manifesto, quantas entradas, quais caminhos
 * casaram com os assets sem bytes e quais ficaram de fora. É o par do
 * `[media:*]` do frontend — com os dois dá para ver se a referência se perdeu
 * no upload, no parser ou na resolução.
 */
const DEBUG_MEDIA = /^(1|true|yes)$/i.test(
  String(config.DEBUG_MEDIA || config.DEBUG_ASSETS || ""),
);

// `DEBUG_MEDIA` é lido direto pelo `mediaDebug` abaixo; não expomos getter —
// nenhum consumidor chamava `isMediaDebugEnabled()` (API morta removida).

export function mediaDebug(scope, message, data) {
  if (!DEBUG_MEDIA) return;
  if (data === undefined) {
    console.log(`[media:${scope}] ${message}`);
  } else {
    console.log(`[media:${scope}] ${message}`, data);
  }
}

/** Normaliza um caminho do pacote para uso como chave de busca. */
export function normalizeManifestPath(value) {
  return String(value || "")
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .trim()
    .toLowerCase();
}

/** Nome base (sem diretório) de um caminho já normalizado. */
function baseNameOf(normalizedPath) {
  const parts = normalizedPath.split("/");
  return parts[parts.length - 1] || normalizedPath;
}

/** Verdadeiro quando `value` é uma referência `localasset://<uuid>`. */
export function isLocalMediaRef(value) {
  return LOCAL_REF_PATTERN.test(String(value || "").trim());
}

/** Extrai o uuid de `localasset://<uuid>`, ou `""`. */
export function extractLocalMediaId(value) {
  return (
    String(value || "")
      .trim()
      .match(LOCAL_REF_PATTERN)?.[1] || ""
  );
}

/**
 * Lê o manifesto de dentro do zip. Devolve um `Map` vazio quando o arquivo não
 * tem manifesto (upload antigo, formato não otimizado) ou quando ele está
 * corrompido — otimização nunca pode derrubar o parse.
 *
 * @param {import('jszip')} zip
 * @returns {Promise<Map<string, object>>} chave normalizada (caminho e nome base)
 */
export async function readMediaManifest(zip) {
  const entries = new Map();
  if (!zip || typeof zip.file !== "function") return entries;

  const manifestFile = zip.file(MEDIA_MANIFEST_PATH);
  if (!manifestFile) {
    mediaDebug(
      "manifest",
      "pacote SEM manifesto (upload antigo ou mídia não removida)",
    );
    return entries;
  }

  let parsed;
  try {
    parsed = JSON.parse(await manifestFile.async("string"));
  } catch (error) {
    mediaDebug("manifest", "manifesto ilegível — ignorando", {
      error: String(error),
    });
    return entries;
  }

  const media = Array.isArray(parsed?.media) ? parsed.media : [];
  for (const item of media) {
    const path = normalizeManifestPath(item?.path);
    const ref = String(item?.ref || "").trim();
    if (!path || !isLocalMediaRef(ref)) continue;

    const record = {
      path,
      ref,
      uuid: extractLocalMediaId(ref),
      mimeType: typeof item?.mimeType === "string" ? item.mimeType : undefined,
      sizeBytes: Number.isFinite(Number(item?.sizeBytes))
        ? Number(item.sizeBytes)
        : undefined,
      width: positiveInteger(item?.width),
      height: positiveInteger(item?.height),
    };

    if (!entries.has(path)) {
      entries.set(path, record);
    }

    const basename = baseNameOf(path);
    // Nome base só entra quando é inequívoco: dois arquivos em pastas
    // diferentes podem compartilhar o mesmo nome, e o caminho completo sempre
    // vence na busca.
    if (!entries.has(basename)) {
      entries.set(basename, record);
    }
  }

  mediaDebug("manifest", "manifesto lido", {
    declared: media.length,
    usaveis: new Set(Array.from(entries.values()).map((item) => item.path))
      .size,
    paths: Array.from(entries.values())
      .map((item) => item.path)
      .slice(0, 8),
  });

  return entries;
}

function positiveInteger(value) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : undefined;
}

/**
 * Resolve o manifesto para o caminho de uma imagem. Tenta o caminho completo e
 * depois o nome base, na mesma convenção usada pelo Zip do pacote.
 *
 * @param {Map<string, object> | undefined} manifest
 * @param {string} assetPath
 * @returns {object | null}
 */
export function findManifestEntry(manifest, assetPath) {
  if (!manifest || typeof manifest.get !== "function") return null;
  const normalized = normalizeManifestPath(assetPath);
  if (!normalized) return null;
  return (
    manifest.get(normalized) || manifest.get(baseNameOf(normalized)) || null
  );
}

/**
 * Troca o caminho de uma imagem sem bytes pela referência do navegador.
 *
 * `finalAssetPath` preserva o nome original porque é ele que aparece no
 * markdown e nos elementos de layout (o compilador reescreve a referência para
 * `resolvedUrl` no fim). O que muda é só de onde os bytes virão.
 *
 * @param {object} asset
 * @param {Map<string, object> | undefined} manifest
 * @returns {object}
 */
export function withManifestFallback(asset, manifest) {
  if (!asset || asset.base64) return asset;

  // Já tem referência local (ex.: recorte, que o parser monta a partir do
  // manifesto): não há o que completar. Sem esta saída, o path `_crop_` não
  // encontra entrada no manifesto e o log acusaria uma quebra que não existe.
  if (asset.localRef) return asset;

  const entry = findManifestEntry(manifest, asset.path);
  if (!entry) {
    // Sem bytes E sem manifesto: este asset vai chegar ao frontend como
    // caminho cru (`Pictures/...`) e o <img> vai falhar. É exatamente o caso
    // "manifesto não bate com o caminho do parser".
    mediaDebug(
      "manifest",
      "asset SEM bytes e SEM entrada no manifesto — vai quebrar",
      {
        path: String(asset.path || ""),
      },
    );
    return asset;
  }

  mediaDebug("manifest", "asset casado com o manifesto → localRef", {
    path: String(asset.path || ""),
    ref: entry.ref,
  });

  return {
    ...asset,
    localRef: entry.ref,
    localUuid: entry.uuid,
    localOnly: true,
    mimeType: asset.mimeType || asset.contentType || entry.mimeType,
    sizeBytes: asset.sizeBytes ?? entry.sizeBytes,
    width: asset.width ?? entry.width,
    height: asset.height ?? entry.height,
  };
}

/**
 * Descritor de asset cujos bytes vivem SÓ no navegador do professor.
 *
 * O adaptador não registra nada no `AssetRegistryService`: quem guarda o arquivo
 * é o IndexedDB do cliente, e a URL `localasset://<uuid>` é exatamente a mesma
 * que o frontend já sabe resolver. `localOnly` impede que a camada de resolução
 * troque a referência por `/api/assets/<uuid>` — uma URL que não existiria no
 * servidor.
 *
 * @param {{ asset: object, assetPath: string, sourceFileId?: string }} params
 * @returns {object | null}
 */
export function buildBrowserLocalAssetDescriptor({
  asset,
  assetPath,
  sourceFileId,
}) {
  const localRef = String(asset?.localRef || "").trim();
  // `extractLocalMediaUuid` (e não `extractLocalMediaId`) para aceitar também a
  // forma com recorte: `localasset://<uuid>/crop/<l>_<t>_<r>_<b>`.
  const assetId = extractLocalMediaUuid(localRef);
  if (!assetId) return null;

  return {
    assetId,
    name: assetPath,
    origin: "embedded",
    status: "resolved",
    sourceFileId,
    resolvedUrl: localRef,
    mimeType: asset?.mimeType || asset?.contentType,
    sizeBytes: asset?.sizeBytes,
    width: asset?.width,
    height: asset?.height,
    localOnly: true,
  };
}

/**
 * Extrai o uuid de uma referência local, aceitando a forma simples
 * (`localasset://<uuid>`) e a de recorte (`localasset://<uuid>/crop/...`).
 *
 * Delegado para `extractLocalAssetId` (dono único), com mapeamento `null → ""`
 * para preservar o retorno histórico deste helper (callers comparam com "").
 */
export function extractLocalMediaUuid(value) {
  return extractLocalAssetId(value) || "";
}

/** Chave estável do recorte, em milésimos (mesma convenção do nome `_crop_`). */
export function cropKeyOf(crop) {
  return [crop?.leftRatio, crop?.topRatio, crop?.rightRatio, crop?.bottomRatio]
    .map((value) => Math.round((Number(value) || 0) * 1000))
    .join("_");
}

/**
 * Referência local que carrega o recorte: `localasset://<uuid>/crop/<l>_<t>_<r>_<b>`.
 *
 * Por que codificar no ref: o backend sabe os ratios (leu o XML) mas NÃO tem os
 * bytes (ficaram no navegador), então não pode cortar. O frontend lê o blob do
 * uuid e aplica o recorte antes de renderizar. Usar um ref distinto (e não o
 * mesmo da imagem original) é essencial para o mesmo arquivo poder aparecer
 * cortado num slide e inteiro noutro.
 *
 * A montagem final delega para `buildCropRef` do módulo de contratos (dono
 * único do esquema `localasset://`). `cropKeyOf` continua aqui — é a
 * convenção do nome `_crop_<key>` em milésimos, independente do ref.
 */
export function buildCroppedLocalRef(baseRef, crop) {
  const uuid = extractLocalMediaUuid(baseRef);
  if (!uuid || !crop) return String(baseRef || "").trim();
  return buildCropRef(uuid, cropKeyOf(crop));
}

/** Dimensões do resultado do recorte (mesma matemática do `cropImageBuffer`). */
export function croppedPixelDimensions(dims, crop) {
  const left = Number(crop?.leftRatio) || 0;
  const top = Number(crop?.topRatio) || 0;
  const right = Number(crop?.rightRatio) || 0;
  const bottom = Number(crop?.bottomRatio) || 0;
  return {
    width: Math.max(
      1,
      Math.round(Number(dims?.width || 0) * (1 - left - right)),
    ),
    height: Math.max(
      1,
      Math.round(Number(dims?.height || 0) * (1 - top - bottom)),
    ),
  };
}
