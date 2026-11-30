import { config } from "../../config/env.js";
import { LocalStorageAdapter } from "./LocalStorageAdapter.js";
import { S3StorageAdapter } from "./S3StorageAdapter.js";

/**
 * StorageFactory abstracts away instantiation of environment-specific Ephemeral Storage
 * Ensures we adhere to the 12-factor standard by injecting configuration contextually.
 */
export class StorageFactory {
  /**
   * Spawns the appropriate storage adapter
   * @param {object} [options]
   * @param {string} [options.storageType]
   * @param {any} [options.redis]
   * @param {any} [options.logger]
   * @returns {import('./IEphemeralStorageService.js').IEphemeralStorageService}
   */
  static getStorage({ storageType, redis, logger } = {}) {
    const type = storageType || config.STORAGE_TYPE;
    if (type === "s3") {
      return new S3StorageAdapter({ redis, logger });
    }
    return new LocalStorageAdapter({ redis, logger });
  }
}
