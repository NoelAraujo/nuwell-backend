import { describe, it, expect, vi, beforeEach } from "vitest";
import { createClient } from "redis";
import { container } from "../config/container.js";

vi.mock("redis", () => ({
  createClient: vi.fn(() => ({
    on: vi.fn(),
  })),
}));

describe("Dependency Injection (container.js)", () => {
  beforeEach(() => {
    container.redisClient = null;
    container.redisPubClient = null;
    container.redisSubClient = null;
    container.logger = null;
    vi.clearAllMocks();
  });

  it("container.getLogger() retorna instância válida", () => {
    const logger = container.getLogger();
    expect(logger).toBeDefined();
    expect(typeof logger.info).toBe("function");
    expect(typeof logger.error).toBe("function");
  });

  it("container.getRedis() está configurado com URL correta", () => {
    const redisClient = container.getRedis();
    expect(redisClient).toBeDefined();
    expect(createClient).toHaveBeenCalledOnce();

    // As configuration is passed as { url: config.REDIS_URL }, we check that createClient was called
    const mockCallArgs = vi.mocked(createClient).mock.calls[0];
    expect(mockCallArgs[0]).toHaveProperty("url");
  });
});
