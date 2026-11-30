import fs from "fs";
import path from "path";
import { recordBandwidthUsage } from "../middleware/checkBandwidthQuota.js";
import { ModelAssetDownloadService } from "../services/assets/ModelAssetDownloadService.js";

function isSafeFilename(filename) {
  if (!filename || typeof filename !== "string") return false;
  if (
    filename.includes("..") ||
    filename.includes("/") ||
    filename.includes("\\")
  ) {
    return false;
  }
  return path.basename(filename) === filename;
}

function resolveModelContentType(filename) {
  if (filename.endsWith(".js") || filename.endsWith(".mjs")) {
    return "application/javascript; charset=utf-8";
  }
  if (filename.endsWith(".wasm")) {
    return "application/wasm";
  }
  if (filename.endsWith(".json")) {
    return "application/json; charset=utf-8";
  }
  return "application/octet-stream";
}

/**
 * Controller handling model asset endpoints (ONNX models and WASM runtimes)
 * used as fallback by the new frontend's curve/legend extractor.
 */
export class AssetController {
  constructor({ downloadService = new ModelAssetDownloadService() } = {}) {
    this.downloadService = downloadService;
  }

  serveImglyModel = async (req, res, next) => {
    try {
      const filename = req.params.filename;
      if (!isSafeFilename(filename)) {
        return res.status(400).json({
          success: false,
          error: {
            code: "E_VALIDATION",
            message: "Invalid filename",
          },
          requestId: req.id,
        });
      }

      const modelPath = await this.downloadService.ensureImglyModel(filename);
      if (!modelPath || !fs.existsSync(modelPath)) {
        return res.status(404).json({
          success: false,
          error: {
            code: "E_NOT_FOUND",
            message: `Asset ${filename} not found in Google Drive zip or staticimgly CDN`,
          },
          requestId: req.id,
        });
      }

      const redis = req.container?.getRedis?.();
      const stats = fs.statSync(modelPath);
      await recordBandwidthUsage(redis, stats.size);

      res.setHeader("Content-Type", resolveModelContentType(filename));
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");

      const fileStream = fs.createReadStream(modelPath);
      fileStream.pipe(res);
    } catch (err) {
      next(err);
    }
  };

  serveGeneralModel = async (req, res, next) => {
    try {
      const filename = req.params.filename;
      if (!isSafeFilename(filename)) {
        return res.status(400).json({
          success: false,
          error: {
            code: "E_VALIDATION",
            message: "Invalid filename",
          },
          requestId: req.id,
        });
      }

      const modelPath = await this.downloadService.ensureGeneralModel(filename);
      if (!modelPath || !fs.existsSync(modelPath)) {
        return res.status(404).json({
          success: false,
          error: {
            code: "E_NOT_FOUND",
            message: `Asset ${filename} not found in Google Drive zip, CDN, or local backup`,
          },
          requestId: req.id,
        });
      }

      const redis = req.container?.getRedis?.();
      const stats = fs.statSync(modelPath);
      await recordBandwidthUsage(redis, stats.size);

      res.setHeader("Content-Type", resolveModelContentType(filename));
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");

      const fileStream = fs.createReadStream(modelPath);
      fileStream.pipe(res);
    } catch (err) {
      next(err);
    }
  };
}
