import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
} from "@aws-sdk/client-s3";
import { IEphemeralStorageService } from "./IEphemeralStorageService.js";
import { container } from "../../config/container.js";
import { config } from "../../config/env.js";

/**
 * @class S3StorageAdapter
 * @implements {IEphemeralStorageService}
 * @description S3 implementation. Offloads object lifecycle directly to bucket rules
 * or Redis tracking. Designed for stateless horizonal scaling on Heroku/Railway.
 */
export class S3StorageAdapter extends IEphemeralStorageService {
  /**
   * @param {object} [options]
   * @param {any} [options.redis]
   * @param {any} [options.logger]
   * @param {S3Client} [options.s3Client]
   * @param {string} [options.bucket]
   */
  constructor({ redis, logger, s3Client, bucket } = {}) {
    super();
    this.redis = redis || null;
    this.logger = logger || null;
    this.client =
      s3Client ||
      new S3Client({
        region: config.AWS_REGION,
        credentials: {
          accessKeyId: config.AWS_ACCESS_KEY_ID,
          secretAccessKey: config.AWS_SECRET_ACCESS_KEY,
        },
      });
    this.bucket = bucket || config.AWS_S3_BUCKET;
  }

  _getLogger() {
    return this.logger || container.getLogger();
  }

  _getRedis() {
    return this.redis || container.getRedis();
  }

  /**
   * Uploads file to S3 and registers TTL to Redis.
   * @param {string} key
   * @param {Buffer} buffer
   * @param {string} [mimetype]
   * @returns {Promise<string>}
   */
  async upload(key, buffer, mimetype = "application/octet-stream") {
    const redis = this._getRedis();
    const logger = this._getLogger();

    try {
      const command = new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: buffer,
        ContentType: mimetype,
      });
      await this.client.send(command);

      // Stored in Redis with 4h TTL because ephemeral storages must be cleaned
      await redis.set(`storage:file:${key}:ttl`, "active", { EX: 14400 });

      logger.debug(`File ${key} uploaded to S3`, { key });
      return key;
    } catch (error) {
      logger.error(`S3 Upload failed for key ${key}`, {
        error: error.message,
      });
      throw new Error(`S3 Upload failed: ${error.message}`, { cause: error });
    }
  }

  /**
   * Downloads stream into buffer
   */
  async download(key) {
    try {
      const command = new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
      });
      const response = await this.client.send(command);

      const chunks = [];
      for await (const chunk of response.Body) {
        chunks.push(chunk);
      }
      return Buffer.concat(chunks);
    } catch (error) {
      if (error.name === "NoSuchKey") return null;
      throw error;
    }
  }

  /**
   * Deletes object from S3 and TTL from Redis
   */
  async delete(key) {
    const redis = this._getRedis();
    const logger = this._getLogger();
    try {
      const command = new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: key,
      });
      await this.client.send(command);
      await redis.del(`storage:file:${key}:ttl`);
      logger.debug(`File ${key} deleted from S3`);
    } catch (error) {
      logger.error(`S3 Deletion failed for key ${key}`, {
        error: error.message,
      });
      throw error;
    }
  }

  /**
   * Checks existence of object via HEAD
   */
  async exists(key) {
    try {
      const command = new HeadObjectCommand({
        Bucket: this.bucket,
        Key: key,
      });
      await this.client.send(command);
      return true;
    } catch (error) {
      if (error.name === "NotFound") return false;
      throw error;
    }
  }

  /**
   * S3 expiration is handled natively via bucket lifecycle policies.
   */
  async cleanupExpired() {
    // S3 lifecycle rule handles automatic deletion
  }
}
