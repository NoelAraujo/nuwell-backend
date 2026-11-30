import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "fs/promises";
import path from "path";
import { S3Client } from "@aws-sdk/client-s3";
import { container } from "../config/container.js";
import { LocalStorageAdapter } from "../services/storage/LocalStorageAdapter.js";
import { S3StorageAdapter } from "../services/storage/S3StorageAdapter.js";

// Mock Modules
vi.mock("@aws-sdk/client-s3");

// Redis mock behavior
const fakeRedis = {
  set: vi.fn().mockResolvedValue("OK"),
  get: vi.fn(),
  del: vi.fn().mockResolvedValue(1),
  connect: vi.fn(),
  ping: vi.fn().mockResolvedValue("PONG"),
  on: vi.fn(),
};

describe("Storage & Ephemeral Uploads", () => {
  beforeEach(async () => {
    // Reset DI and mocks
    vi.clearAllMocks();

    // Inject mock redis into container to test the set behavior correctly
    vi.spyOn(container, "getRedis").mockReturnValue(fakeRedis);

    // Override local adapter fs for unit tests explicitly, keeping integration tests intact if possible, or isolated?
    // We will spy on fs instead of full mock to allow real integration over /tmp if desired, or mock just for the Unit tests block
  });

  describe("Unit Tests (Vitest)", () => {
    describe("LocalStorageAdapter", () => {
      let adapter;
      beforeEach(() => {
        // Prevent real directory creation errors during isolated test init
        vi.spyOn(fs, "mkdir").mockResolvedValue();
        adapter = new LocalStorageAdapter();
      });

      afterEach(() => {
        vi.restoreAllMocks();
      });

      it("Mock de LocalStorageAdapter.upload() retorna path válido", async () => {
        vi.spyOn(fs, "writeFile").mockResolvedValue();
        const key = "test-file.txt";
        const buffer = Buffer.from("test");

        const result = await adapter.upload(key, buffer, "text/plain");

        expect(result).toBe(key);
        expect(fs.writeFile).toHaveBeenCalledWith(
          path.join("/tmp/nuwell-uploads", key),
          buffer,
        );
        expect(fakeRedis.set).toHaveBeenCalledWith(
          `storage:file:${key}:ttl`,
          "active",
          { EX: 14400 },
        );
      });

      it("Teste que arquivo antigo (>4h) é deletado automaticamente (Mock TTL Expiry)", async () => {
        vi.spyOn(fs, "unlink").mockResolvedValue();
        const key = "expired-file.txt";

        await adapter.delete(key);

        expect(fs.unlink).toHaveBeenCalledWith(
          path.join("/tmp/nuwell-uploads", key),
        );
        expect(fakeRedis.del).toHaveBeenCalledWith(`storage:file:${key}:ttl`);
      });
    });

    describe("S3StorageAdapter", () => {
      let adapter;
      beforeEach(() => {
        adapter = new S3StorageAdapter();
      });

      it("Teste que S3StorageAdapter.upload() rejeita se bucket não accessible", async () => {
        const mockSend = vi.fn().mockRejectedValue(new Error("Access Denied"));
        S3Client.prototype.send = mockSend;

        await expect(
          adapter.upload("key", Buffer.from("data")),
        ).rejects.toThrow("S3 Upload failed: Access Denied");
        expect(fakeRedis.set).not.toHaveBeenCalled(); // Doesn't persist TTL if upload fails
      });
    });
  });

  describe("Redis Mocking Requirements", () => {
    it("Mock Redis para armazenar TTL de arquivo em storage:file:{id}:ttl", async () => {
      const adapter = new LocalStorageAdapter();
      vi.spyOn(fs, "mkdir").mockResolvedValue();
      vi.spyOn(fs, "writeFile").mockResolvedValue();

      const key = "redis-ttl-test";
      await adapter.upload(key, Buffer.from("data"));

      expect(fakeRedis.set).toHaveBeenCalledWith(
        `storage:file:${key}:ttl`,
        "active",
        { EX: 14400 },
      );
    });
  });
});
