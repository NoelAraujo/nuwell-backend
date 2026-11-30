import { createHash } from "node:crypto";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { readImageDimensions } from "../utils/image-dimensions.js";
import { config } from "../config/env.js";

const __dirname = fileURLToPath(new URL(".", import.meta.url));

// Assets registrados vivem em memoria durante o processo, mas as URLs geradas
// (`/api/assets/<uuid>`) sao persistidas dentro das apresentacoes publicadas.
// Sem um espelho em disco, qualquer restart do backend transformava toda imagem
// remota ja baixada em 404 ("Imagem nao encontrada") — inclusive GIFs que foram
// baixados com sucesso na hora do build.
// O default é resolvido a partir do arquivo (não do cwd), portanto não pode
// viver no schema: env.js não conhece a posição do AssetRegistryService.
// `config.ASSET_CACHE_DIR` vazio cai no fallback local.
const ASSET_CACHE_DIR =
  config.ASSET_CACHE_DIR || path.join(__dirname, "../../asset_cache");
const ASSET_ID_PATTERN = /^[0-9a-f-]{36}$/i;

/**
 * Backend Asset Registry: Centralized asset tracking and deduplication.
 *
 * Parsers register assets by content hash and receive a stable UUID.
 * This enables:
 * - Deduplication across parsers (same image uploaded separately)
 * - Version tracking (asset hash stays same if content doesn't change)
 * - Frontend asset resolution (UUID → URL at render time)
 * - Asset metadata tracking (mime type, size, source parser)
 */
class AssetRegistryService {
  constructor() {
    // In-memory registry; in production would be persisted to database
    // Map<contentHash, { assetId, contentHash, filename, mimeType, sizeBytes, registeredAt }>
    this.registry = new Map();

    // Map<assetId, Buffer>
    this.assetBuffers = new Map();

    // Track which parsers have registered which assets
    // Map<assetId, { parsers: Set<parserType>, sourceFileIds: Set<uuid> }>
    this.assetUsage = new Map();

    this.cacheDir = ASSET_CACHE_DIR;
    this._restoreFromDisk();
  }

  /**
   * Caminho do par metadado/bytes de um asset no espelho em disco.
   * @private
   */
  _cachePaths(assetId) {
    return {
      meta: path.join(this.cacheDir, `${assetId}.json`),
      bin: path.join(this.cacheDir, `${assetId}.bin`),
    };
  }

  /**
   * Espelha um asset recem-registrado em disco. Falhas aqui nunca podem quebrar
   * o build: o asset continua servivel pela memoria deste processo.
   * @private
   */
  _persistToDisk(metadata, buffer) {
    try {
      fs.mkdirSync(this.cacheDir, { recursive: true });
      const { meta, bin } = this._cachePaths(metadata.assetId);
      fs.writeFileSync(bin, buffer);
      fs.writeFileSync(meta, JSON.stringify(metadata), "utf8");
    } catch (error) {
      console.warn(
        `[asset-registry] Falha ao persistir asset ${metadata.assetId}:`,
        error.message,
      );
    }
  }

  /**
   * Recarrega os metadados persistidos na inicializacao. Os bytes ficam em disco
   * e sao lidos sob demanda para nao inflar a memoria do processo.
   * @private
   */
  _restoreFromDisk() {
    let entries;
    try {
      entries = fs
        .readdirSync(this.cacheDir)
        .filter((name) => name.endsWith(".json"));
    } catch {
      return; // cache ainda nao existe: nada a restaurar
    }

    for (const entry of entries) {
      try {
        const metadata = JSON.parse(
          fs.readFileSync(path.join(this.cacheDir, entry), "utf8"),
        );
        if (!metadata?.assetId || !metadata?.contentHash) continue;
        if (!fs.existsSync(this._cachePaths(metadata.assetId).bin)) continue;
        this.registry.set(metadata.contentHash, metadata);
        this.assetUsage.set(metadata.assetId, {
          parsers: new Set(),
          sourceFileIds: new Set(),
        });
      } catch (error) {
        console.warn(
          `[asset-registry] Ignorando cache invalido ${entry}:`,
          error.message,
        );
      }
    }
  }

  /**
   * Compute content hash for deduplication.
   * @private
   * @param {Buffer} buffer - Asset content
   * @returns {string} SHA256 hash (hex)
   */
  _computeContentHash(buffer) {
    return createHash("sha256").update(buffer).digest("hex");
  }

  /**
   * Register an asset by content, returning a stable UUID.
   * If identical content already exists, returns the existing assetId.
   *
   * @param {Buffer} buffer - Asset content bytes
   * @param {string} filename - Original filename (for metadata)
   * @param {string} mimeType - MIME type (optional, inferred from filename if not provided)
   * @param {Object} context - Additional context { parserType, sourceFileId }
   * @returns {string} Stable asset UUID (deduplicated)
   */
  register(buffer, filename, mimeType = null, context = {}) {
    if (!Buffer.isBuffer(buffer)) {
      throw new TypeError("Asset buffer must be a Buffer instance");
    }

    const contentHash = this._computeContentHash(buffer);

    // Uploads chegam do multer com "application/octet-stream" quando o browser
    // nao informa o tipo. Servir a imagem com esse mime faz o <img> nao renderizar,
    // entao nesse caso preferimos inferir pelo nome do arquivo.
    const isGenericMime =
      !mimeType ||
      String(mimeType).toLowerCase() === "application/octet-stream";
    const resolvedMimeType = isGenericMime
      ? this._inferMimeType(filename)
      : mimeType;
    const dimensions = readImageDimensions(buffer);

    // Check if this exact content is already registered
    if (this.registry.has(contentHash)) {
      const existing = this.registry.get(contentHash);
      if (dimensions && (!existing.width || !existing.height)) {
        existing.width = dimensions.width;
        existing.height = dimensions.height;
      }

      // Update usage tracking
      if (context.parserType || context.sourceFileId) {
        const usage = this.assetUsage.get(existing.assetId) || {
          parsers: new Set(),
          sourceFileIds: new Set(),
        };
        if (context.parserType) usage.parsers.add(context.parserType);
        if (context.sourceFileId) usage.sourceFileIds.add(context.sourceFileId);
        this.assetUsage.set(existing.assetId, usage);
      }

      return existing.assetId;
    }

    // New asset: generate UUID and track it
    const assetId = randomUUID();
    const now = new Date().toISOString();

    const metadata = {
      assetId,
      contentHash,
      filename: String(filename || "asset").trim(),
      mimeType: resolvedMimeType,
      sizeBytes: buffer.length,
      width: dimensions?.width ?? null,
      height: dimensions?.height ?? null,
      registeredAt: now,
    };
    this.registry.set(contentHash, metadata);
    this.assetBuffers.set(assetId, Buffer.from(buffer));
    this._persistToDisk(metadata, buffer);

    // Initialize usage tracking
    const usage = { parsers: new Set(), sourceFileIds: new Set() };
    if (context.parserType) usage.parsers.add(context.parserType);
    if (context.sourceFileId) usage.sourceFileIds.add(context.sourceFileId);
    this.assetUsage.set(assetId, usage);

    return assetId;
  }

  /**
   * Retrieve metadata for a registered asset.
   * @param {string} assetId - Asset UUID
   * @returns {Object | null} Asset metadata or null if not found
   */
  getAssetMetadata(assetId) {
    for (const [, metadata] of this.registry.entries()) {
      if (metadata.assetId === assetId) {
        return {
          ...metadata,
          usage: this.assetUsage.get(assetId) || {
            parsers: new Set(),
            sourceFileIds: new Set(),
          },
        };
      }
    }
    return null;
  }

  /**
   * Retrieve raw bytes for a registered asset.
   * @param {string} assetId - Asset UUID
   * @returns {Buffer | null} Asset bytes or null if not found
   */
  getAssetBuffer(assetId) {
    const id = String(assetId || "").trim();
    const buffer = this.assetBuffers.get(id);
    if (Buffer.isBuffer(buffer)) return Buffer.from(buffer);

    // Nao esta em memoria: pode ser um asset registrado antes de um restart.
    if (!ASSET_ID_PATTERN.test(id)) return null;
    try {
      const restored = fs.readFileSync(this._cachePaths(id).bin);
      this.assetBuffers.set(id, restored);
      return Buffer.from(restored);
    } catch {
      return null;
    }
  }

  /**
   * Retrieve metadata and bytes together for an asset-serving route.
   * @param {string} assetId - Asset UUID
   * @returns {Object | null} Asset payload including raw bytes
   */
  getAssetPayload(assetId) {
    const metadata = this.getAssetMetadata(assetId);
    const buffer = this.getAssetBuffer(assetId);
    if (!metadata || !buffer) {
      return null;
    }

    return {
      ...metadata,
      buffer,
    };
  }

  /**
   * Retrieve metadata for a content hash.
   * @param {Buffer} buffer - Asset content
   * @returns {Object | null} Asset metadata or null if not found
   */
  getAssetByContent(buffer) {
    const contentHash = this._computeContentHash(buffer);
    const metadata = this.registry.get(contentHash);
    if (!metadata) return null;

    return {
      ...metadata,
      usage: this.assetUsage.get(metadata.assetId) || {
        parsers: new Set(),
        sourceFileIds: new Set(),
      },
    };
  }

  /**
   * List all registered assets (for debugging/admin).
   * @returns {Array<Object>} Array of asset metadata
   */
  listAssets() {
    return Array.from(this.registry.values()).map((metadata) => ({
      ...metadata,
      usage: this.assetUsage.get(metadata.assetId) || {
        parsers: new Set(),
        sourceFileIds: new Set(),
      },
    }));
  }

  /**
   * Get statistics on registry state.
   * @returns {Object} Registry statistics
   */
  getStatistics() {
    const assets = Array.from(this.registry.values());
    const totalBytes = assets.reduce((sum, a) => sum + (a.sizeBytes || 0), 0);
    const parserUsage = {};

    for (const [, usage] of this.assetUsage.entries()) {
      for (const parser of usage.parsers) {
        parserUsage[parser] = (parserUsage[parser] || 0) + 1;
      }
    }

    return {
      totalAssets: assets.length,
      totalSizeBytes: totalBytes,
      uniqueParsers: Object.keys(parserUsage),
      parserUsage,
      registeredAt: new Date().toISOString(),
    };
  }

  /**
   * Clear all registrations (for testing).
   */
  clear() {
    this.registry.clear();
    this.assetBuffers.clear();
    this.assetUsage.clear();
  }

  /**
   * Infer MIME type from filename extension.
   * @private
   */
  _inferMimeType(filename) {
    if (!filename) return "application/octet-stream";

    const ext = String(filename || "")
      .split(".")
      .pop()
      .toLowerCase();
    const mimeTypes = {
      jpg: "image/jpeg",
      jpeg: "image/jpeg",
      png: "image/png",
      gif: "image/gif",
      webp: "image/webp",
      svg: "image/svg+xml",
      pdf: "application/pdf",
      mp4: "video/mp4",
      webm: "video/webm",
      mp3: "audio/mpeg",
      wav: "audio/wav",
      json: "application/json",
      csv: "text/csv",
      xml: "application/xml",
      yaml: "application/yaml",
      txt: "text/plain",
      md: "text/markdown",
    };

    return mimeTypes[ext] || "application/octet-stream";
  }
}

export default new AssetRegistryService();
