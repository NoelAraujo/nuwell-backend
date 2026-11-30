import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const redisSetMock = vi.fn();
const redisDelMock = vi.fn();
const loggerMock = {
  debug: vi.fn(),
  error: vi.fn(),
};

vi.mock("../config/container.js", () => ({
  container: {
    getLogger: () => loggerMock,
    getRedis: () => ({
      set: redisSetMock,
      del: redisDelMock,
    }),
  },
}));

import { LocalStorageAdapter } from "../services/storage/LocalStorageAdapter.js";

const uploadRoot = "/tmp/nuwell-uploads";

describe("LocalStorageAdapter", () => {
  beforeEach(async () => {
    redisSetMock.mockReset();
    redisDelMock.mockReset();
    loggerMock.debug.mockReset();
    loggerMock.error.mockReset();
    await fs.rm(uploadRoot, { recursive: true, force: true });
  });

  afterEach(async () => {
    await fs.rm(uploadRoot, { recursive: true, force: true });
  });

  it("uploads nested presentation-builder keys by creating parent directories", async () => {
    const adapter = new LocalStorageAdapter();
    const key = "presentation-builder/test-batch/test-file-aula.md";

    const storedKey = await adapter.upload(
      key,
      Buffer.from("# aula"),
      "text/markdown",
    );
    const filePath = path.join(uploadRoot, key);
    const restored = await fs.readFile(filePath, "utf8");

    expect(storedKey).toBe(key);
    expect(restored).toBe("# aula");
    expect(redisSetMock).toHaveBeenCalledWith(
      `storage:file:${key}:ttl`,
      "active",
      { EX: 14400 },
    );
  });
});
