/**
 * @interface IEphemeralStorageService
 * @description Standardizes the interaction with temporary file storage (S3, Local, etc.).
 * Guarantees that the underlying storage enforces the Stateless / 12-factor pattern.
 * Files are designed to be ephemeral (TTL max 4 hours).
 */
export class IEphemeralStorageService {
  /**
   * Upload a file buffer to storage.
   * @param {string} key - Unique identifier or object key.
   * @param {Buffer} buffer - File data.
   * @param {string} [mimetype] - File MIME type.
   * @returns {Promise<string>} Public URL or unique identifier after successful upload.
   * @throws {Error} If upload fails.
   */
  async upload(_key, _buffer, _mimetype) {
    throw new Error("Method not implemented.");
  }

  /**
   * Retrieves a file buffer from storage by key.
   * @param {string} key - Unique identifier or object key.
   * @returns {Promise<Buffer|null>} The file data as Buffer, or null if not found.
   */
  async download(_key) {
    throw new Error("Method not implemented.");
  }

  /**
   * Deletes a file from storage.
   * @param {string} key - Unique identifier or object key.
   * @returns {Promise<void>}
   */
  async delete(_key) {
    throw new Error("Method not implemented.");
  }

  /**
   * Checks if a file exists in the storage.
   * @param {string} key - Unique identifier or object key.
   * @returns {Promise<boolean>}
   */
  async exists(_key) {
    throw new Error("Method not implemented.");
  }

  /**
   * Cleans up expired ephemeral files or performs storage housekeeping.
   * @returns {Promise<void>}
   */
  async cleanupExpired() {
    // Default implementation does nothing
  }
}
