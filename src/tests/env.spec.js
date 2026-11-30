import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

describe("Environment Configuration (env.js)", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.resetModules();
    process.env = { ...originalEnv };
    // env.js valida ao ser importado: sem .env (clone limpo) o import precisa de um segredo válido.
    process.env.TOKEN_SECRET = "valid_secret_length_123";
  });

  afterEach(() => {
    process.env = originalEnv;
    delete process.env.PORT;
    delete process.env.TOKEN_SECRET;
  });

  it("carrega variáveis corretas (expect(config.PORT).toBe(3000))", async () => {
    process.env.PORT = "3000";
    process.env.TOKEN_SECRET = "valid_secret_length_123";

    const { config } = await import("../config/env.js");
    expect(config.PORT).toBe(3000);
  });

  it("falha se TOKEN_SECRET estiver ausente (expect(() => loadEnv()).toThrow(...))", async () => {
    const { loadEnv } = await import("../config/env.js");
    delete process.env.TOKEN_SECRET;

    expect(() => loadEnv()).toThrow("TOKEN_SECRET is required");
  });

  it("deve rejeitar PORT negativo", async () => {
    const { loadEnv } = await import("../config/env.js");
    process.env.PORT = "-1";
    expect(() => loadEnv()).toThrow();
  });

  it("deve rejeitar PORT > 65535", async () => {
    const { loadEnv } = await import("../config/env.js");
    process.env.PORT = "99999";
    expect(() => loadEnv()).toThrow();
  });

  it("deve rejeitar REDIS_URL malformada", async () => {
    const { loadEnv } = await import("../config/env.js");
    process.env.REDIS_URL = "invalid-url";
    expect(() => loadEnv()).toThrow();
  });

  it("deve rejeitar LOG_LEVEL inválido", async () => {
    const { loadEnv } = await import("../config/env.js");
    process.env.LOG_LEVEL = "silly";
    expect(() => loadEnv()).toThrow();
  });
});
