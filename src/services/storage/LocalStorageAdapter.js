import fs from "fs/promises";
import path from "path";
import { IEphemeralStorageService } from "./IEphemeralStorageService.js";
import { container } from "../../config/container.js";
import {
  LOCAL_UPLOAD_DIR,
  listLocalUploadFileKeys,
} from "./localUploadCleanup.js";

/**
 * @class LocalStorageAdapter
 * @implements {IEphemeralStorageService}
 * @description Local file system implementation of the Ephemeral Storage Service for development.
 * Storing data in /tmp limits persistence, tracking keys on Redis allows graceful stateless teardown across instances.
 */
export class LocalStorageAdapter extends IEphemeralStorageService {
  /**
   * @param {object} [options]
   * @param {any} [options.redis]
   * @param {any} [options.logger]
   * @param {string} [options.baseDir]
   */
  constructor({ redis, logger, baseDir = LOCAL_UPLOAD_DIR } = {}) {
    super();
    this.redis = redis || null;
    this.logger = logger || null;
    this.baseDir = baseDir;

    // Ensure staging directory exists
    fs.mkdir(this.baseDir, { recursive: true }).catch((err) => {
      this._getLogger().error("Failed to create local storage directory", err);
    });
  }

  _getLogger() {
    return this.logger || container.getLogger();
  }

  _getRedis() {
    return this.redis || container.getRedis();
  }

  /**
   * Uploads a file locally and registers the TTL in Redis.
   * @param {string} key - Unique identifier
   * @param {Buffer} buffer - File data
   * @param {string} [_mimetype] - File MIME type
   * @returns {Promise<string>} The storage path identifier
   */
  async upload(key, buffer, _mimetype) {
    const logger = this._getLogger();
    const redis = this._getRedis();

    // Store in Redis with 4h TTL because ephemeral Railway/Local storages might restart or leak
    try {
      const filePath = path.join(this.baseDir, key);
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.writeFile(filePath, buffer);

      // TTL 14400s (4 hours)
      await redis.set(`storage:file:${key}:ttl`, "active", { EX: 14400 });

      logger.debug(`File ${key} uploaded to local storage`, { key });
      return key;
    } catch (error) {
      logger.error(`Error uploading local file ${key}`, {
        error: error.message,
      });
      throw new Error(`File upload failed: ${error.message}`, { cause: error });
    }
  }

  /**
   * Download the file buffer.
   * @param {string} key
   * @returns {Promise<Buffer|null>}
   */
  async download(key) {
    try {
      const filePath = path.join(this.baseDir, key);
      const buffer = await fs.readFile(filePath);
      return buffer;
    } catch (error) {
      if (error.code === "ENOENT") return null;
      throw error;
    }
  }

  /**
   * Deletes the local file and removes TTL from Redis.
   * @param {string} key
   */
  async delete(key) {
    const redis = this._getRedis();
    try {
      const filePath = path.join(this.baseDir, key);
      await fs.unlink(filePath).catch((e) => {
        if (e.code !== "ENOENT") throw e;
      });
      await redis.del(`storage:file:${key}:ttl`);
    } catch (error) {
      this._getLogger().error(`Error deleting local file ${key}`, {
        error: error.message,
      });
      throw error;
    }
  }

  /**
   * Checks if a file exists locally.
   * @param {string} key
   * @returns {Promise<boolean>}
   */
  async exists(key) {
    try {
      const filePath = path.join(this.baseDir, key);
      await fs.access(filePath);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Scans local upload directory and unlinks orphaned files whose Redis TTL expired.
   */
  async cleanupExpired() {
    const logger = this._getLogger();
    const redis = this._getRedis();

    try {
      const files = await listLocalUploadFileKeys(this.baseDir);
      for (const file of files) {
        const ttlExists = await redis.get(`storage:file:${file}:ttl`);
        if (!ttlExists) {
          logger.debug(`Expurgando arquivo temporário orfão: ${file}`);
          await this.delete(file).catch((e) =>
            logger.warn(`Failed to unlink file ${file}`, e.message),
          );
        }
      }
    } catch (dirErr) {
      if (dirErr.code !== "ENOENT") {
        logger.warn(
          "Failed to read local upload directory for cleanup",
          dirErr.message,
        );
      }
    }
  }
}
