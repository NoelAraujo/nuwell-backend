import fs from "fs";
import path from "path";
import { fileURLToPath, URLSearchParams } from "url";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import { exec } from "child_process";
import { promisify } from "util";
import { container } from "../../config/container.js";

const execAsync = promisify(exec);
const __dirname = fileURLToPath(new URL(".", import.meta.url));

export const GOOGLE_DRIVE_IDS = {
  "model_int8.onnx": "1GTnIaAbypWWAnjVYYYwTvtTWoAcKJS4a",
  "onnx_runtime.zip": "1bxyI2z3K0O7Caf_I1HZFzCDXkTEJ4odH",
  "bg_removal.zip": "11zux0PN0rRLLKw13cSDbNpT1rw_xqv-w",
  "legend_models.zip": "1pZKSRVeb64KIY_tF8j0bwga4Yw2bQFrf",
};

export const LEGEND_ASSETS = new Set([
  "det.onnx",
  "cls.onnx",
  "latin_rec.onnx",
  "latin_charset.json",
]);

const DEFAULT_CACHE_DIR = path.resolve(__dirname, "../../../model_cache");
const DEFAULT_LEGEND_DIR = path.resolve(
  __dirname,
  "../../../model_assets/legend",
);
const DEFAULT_FRONTEND_FALLBACK_DIR = path.resolve(
  __dirname,
  "../../../../nuwell-frontend/node_modules/onnxruntime-web/dist",
);

/**
 * Service responsible for downloading, decompressing, and caching large model assets
 * (ONNX models, WebAssembly runtimes, and RapidOCR legend assets) from Google Drive or CDN fallbacks.
 */
export class ModelAssetDownloadService {
  constructor({
    cacheDir = DEFAULT_CACHE_DIR,
    legendDir = DEFAULT_LEGEND_DIR,
    frontendFallbackDir = DEFAULT_FRONTEND_FALLBACK_DIR,
    logger = null,
  } = {}) {
    this.cacheDir = cacheDir;
    this.legendDir = legendDir;
    this.frontendFallbackDir = frontendFallbackDir;
    this.logger = logger;
    this.downloadPromises = new Map();
  }

  _getLogger() {
    return this.logger || container.getLogger?.() || console;
  }

  /**
   * Downloads a single file from Google Drive via direct stream or multi-step confirmation HTML form.
   */
  async downloadGoogleDriveFile(driveId, destPath) {
    const initialUrl = `https://docs.google.com/uc?export=download&id=${driveId}`;
    const firstRes = await fetch(initialUrl);
    if (!firstRes.ok) {
      throw new Error(
        `Failed to initiate download: ${firstRes.status} ${firstRes.statusText}`,
      );
    }

    const contentType = firstRes.headers.get("content-type") || "";
    if (!contentType.includes("text/html") && firstRes.body) {
      const fileStream = fs.createWriteStream(destPath);
      await pipeline(Readable.fromWeb(firstRes.body), fileStream);
      return;
    }

    const cookies = firstRes.headers.getSetCookie
      ? firstRes.headers.getSetCookie()
      : firstRes.headers.get("set-cookie");
    const cookieStr = Array.isArray(cookies)
      ? cookies.join("; ")
      : cookies || "";
    const html = await firstRes.text();

    if (!html.includes("Download anyway") && !html.includes("download-form")) {
      fs.writeFileSync(destPath, Buffer.from(html));
      return;
    }

    const actionMatch = html.match(/action="([^"]+)"/);
    if (!actionMatch) {
      throw new Error("Failed to parse download confirmation form action");
    }
    const actionUrl = actionMatch[1];

    const inputMatches = html.matchAll(
      /<input type="hidden" name="([^"]+)" value="([^"]+)">/g,
    );
    const params = new URLSearchParams();
    for (const match of inputMatches) {
      params.append(match[1], match[2]);
    }

    const downloadUrl = `${actionUrl}?${params.toString()}`;
    const finalRes = await fetch(downloadUrl, {
      headers: {
        Cookie: cookieStr,
      },
    });

    if (!finalRes.ok || !finalRes.body) {
      throw new Error(
        `Failed to download file: ${finalRes.status} ${finalRes.statusText}`,
      );
    }

    const fileStream = fs.createWriteStream(destPath);
    const reader = finalRes.body.getReader();
    const readable = new Readable({
      async read() {
        try {
          const { done, value } = await reader.read();
          if (done) {
            this.push(null);
          } else {
            this.push(Buffer.from(value));
          }
        } catch (err) {
          this.destroy(err);
        }
      },
    });

    await pipeline(readable, fileStream);
  }

  /**
   * Downloads a zip file and extracts it to target directory, removing the zip afterwards.
   */
  async downloadAndUnzip(zipFilename, targetDir) {
    const driveId = GOOGLE_DRIVE_IDS[zipFilename];
    if (!driveId) {
      throw new Error(`No Google Drive ID mapped for ${zipFilename}`);
    }
    const zipPath = path.join(targetDir, zipFilename);

    await this.downloadGoogleDriveFile(driveId, zipPath);

    try {
      await execAsync(`unzip -o "${zipPath}" -d "${targetDir}"`);
    } finally {
      if (fs.existsSync(zipPath)) {
        fs.unlinkSync(zipPath);
      }
    }
  }

  /**
   * Ensures an in-flight operation for the given key is shared across concurrent callers.
   */
  async _runDeduplicated(key, taskFn) {
    let p = this.downloadPromises.get(key);
    if (!p) {
      p = taskFn().catch((err) => {
        this.downloadPromises.delete(key);
        throw err;
      });
      this.downloadPromises.set(key, p);
    }
    try {
      return await p;
    } finally {
      this.downloadPromises.delete(key);
    }
  }

  /**
   * Ensures an imgly background removal asset exists in the cache, downloading if needed.
   */
  async ensureImglyModel(filename) {
    const logger = this._getLogger();
    const cacheDir = path.join(this.cacheDir, "imgly");
    if (!fs.existsSync(cacheDir)) {
      fs.mkdirSync(cacheDir, { recursive: true });
    }
    const modelPath = path.join(cacheDir, filename);

    if (fs.existsSync(modelPath)) {
      return modelPath;
    }

    let fetchedSuccess = false;

    // Step 1: Google Drive zip fallback
    const zipId = GOOGLE_DRIVE_IDS["bg_removal.zip"];
    if (zipId && zipId !== "THE_BG_REMOVAL_ZIP_ID") {
      try {
        await this._runDeduplicated("bg_removal.zip", () =>
          this.downloadAndUnzip("bg_removal.zip", cacheDir),
        );
        if (fs.existsSync(modelPath)) {
          fetchedSuccess = true;
        }
      } catch (e) {
        logger.warn(
          `[assets] Failed to download/unzip bg_removal.zip: ${e.message}`,
        );
      }
    }

    // Step 2: CDN fallback
    if (!fetchedSuccess) {
      try {
        const url = `https://staticimgly.com/@imgly/background-removal-data/1.7.0/dist/${filename}`;
        const response = await fetch(url);
        if (response.ok && response.body) {
          const tmpPath = `${modelPath}.tmp`;
          const fileStream = fs.createWriteStream(tmpPath);
          await pipeline(Readable.fromWeb(response.body), fileStream);
          fs.renameSync(tmpPath, modelPath);
          fetchedSuccess = true;
        }
      } catch (e) {
        logger.warn(
          `[assets] Failed to fetch ${filename} from staticimgly: ${e.message}`,
        );
      }
    }

    return fetchedSuccess ? modelPath : null;
  }

  /**
   * Ensures a general model asset (ONNX model, runtime, or legend OCR asset) exists.
   */
  async ensureGeneralModel(filename) {
    const logger = this._getLogger();
    const cacheDir = this.cacheDir;
    if (!fs.existsSync(cacheDir)) {
      fs.mkdirSync(cacheDir, { recursive: true });
    }
    const modelPath = path.join(cacheDir, filename);

    if (fs.existsSync(modelPath)) {
      return modelPath;
    }

    let fetchedSuccess = false;

    if (filename === "model_int8.onnx") {
      const driveId = GOOGLE_DRIVE_IDS[filename];
      if (driveId) {
        try {
          await this._runDeduplicated(filename, async () => {
            const tmpPath = `${modelPath}.tmp`;
            await this.downloadGoogleDriveFile(driveId, tmpPath);
            fs.renameSync(tmpPath, modelPath);
            fetchedSuccess = true;
          });
        } catch (e) {
          logger.warn(
            `[assets] Failed to fetch ${filename} from Google Drive: ${e.message}`,
          );
        }
      }
    } else if (LEGEND_ASSETS.has(filename)) {
      const zipId = GOOGLE_DRIVE_IDS["legend_models.zip"];
      if (zipId) {
        try {
          await this._runDeduplicated("legend_models.zip", async () => {
            await this.downloadAndUnzip("legend_models.zip", cacheDir);
            if (fs.existsSync(modelPath)) fetchedSuccess = true;
          });
        } catch (e) {
          logger.warn(
            `[assets] Failed to download/unzip legend_models.zip: ${e.message}`,
          );
        }
      }

      if (!fetchedSuccess) {
        try {
          const localPath = path.join(this.legendDir, filename);
          if (fs.existsSync(localPath)) {
            fs.copyFileSync(localPath, modelPath);
            fetchedSuccess = true;
          }
        } catch (e) {
          logger.warn(
            `[assets] Failed to copy ${filename} from model_assets/legend: ${e.message}`,
          );
        }
      }
    } else {
      const zipId = GOOGLE_DRIVE_IDS["onnx_runtime.zip"];
      if (zipId && zipId !== "THE_ONNX_RUNTIME_ZIP_ID") {
        try {
          await this._runDeduplicated("onnx_runtime.zip", async () => {
            await this.downloadAndUnzip("onnx_runtime.zip", cacheDir);
            if (fs.existsSync(modelPath)) {
              fetchedSuccess = true;
            }
          });
        } catch (e) {
          logger.warn(
            `[assets] Failed to download/unzip onnx_runtime.zip: ${e.message}`,
          );
        }
      }
    }

    // Tier 2: CDN fallback for individual file
    if (!fetchedSuccess) {
      try {
        const url = `https://cdn.jsdelivr.net/npm/onnxruntime-web@1.18.0/dist/${filename}`;
        const response = await fetch(url);
        if (response.ok && response.body) {
          const tmpPath = `${modelPath}.tmp`;
          const fileStream = fs.createWriteStream(tmpPath);
          await pipeline(Readable.fromWeb(response.body), fileStream);
          fs.renameSync(tmpPath, modelPath);
          fetchedSuccess = true;
        }
      } catch (e) {
        logger.warn(
          `[assets] Failed to fetch ${filename} from CDN: ${e.message}`,
        );
      }
    }

    // Tier 3: Local node_modules fallback for individual file
    if (!fetchedSuccess) {
      try {
        const localPath = path.join(this.frontendFallbackDir, filename);
        if (fs.existsSync(localPath)) {
          fs.copyFileSync(localPath, modelPath);
          fetchedSuccess = true;
        }
      } catch (e) {
        logger.warn(
          `[assets] Failed to copy ${filename} from local node_modules: ${e.message}`,
        );
      }
    }

    return fetchedSuccess ? modelPath : null;
  }
}

export default ModelAssetDownloadService;
