import { describe, it, expect, vi, afterAll } from "vitest";
import request from "supertest";
import { app, server } from "../index.js";
import { container } from "../config/container.js";

vi.mock("redis", () => ({
  createClient: vi.fn(() => ({
    on: vi.fn(),
    connect: vi.fn().mockResolvedValue(true),
    ping: vi.fn().mockResolvedValue("PONG"),
    duplicate: vi.fn().mockReturnThis(),
    psubscribe: vi.fn(),
    punsubscribe: vi.fn(),
    subscribe: vi.fn(),
    unsubscribe: vi.fn(),
    isOpen: false,
    disconnect: vi.fn().mockResolvedValue(true),
  })),
}));

describe("Integration (Supertest) & Redis Mocking", () => {
  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    const redis = container.getRedis();
    if (redis.isOpen) await redis.disconnect();
    vi.clearAllMocks();
  });

  it("GET /health retorna { success: true } e pinga Redis mockado", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe("ok");
    const redis = container.getRedis();
    expect(redis.ping).toHaveBeenCalled();
  });

  it("Verifica que bootstrap conecta ao Redis e Socket.io na startup", async () => {
    const { bootstrap } = await import("../index.js");
    await bootstrap();
    const redis = container.getRedis();
    expect(redis.connect).toHaveBeenCalled();
  });

  it("GET /health retorna 503 se Redis offline", async () => {
    const redis = container.getRedis();
    redis.ping.mockRejectedValueOnce(new Error("Redis offline"));
    const res = await request(app).get("/health");
    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
  });
});
