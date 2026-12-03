import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import request from "supertest";
import { app } from "../index.js";
import { container } from "../config/container.js";
import crypto from "crypto";
import jwt from "jsonwebtoken";

vi.mock("redis", () => {
  const store = new Map();
  const mockClient = {
    on: vi.fn(),
    connect: vi.fn(),
    quit: vi.fn(),
    get: vi.fn(async (key) => store.get(key)),
    set: vi.fn(async (key, value) => store.set(key, value)),
    setEx: vi.fn(async (key, sec, value) => store.set(key, value)),
    del: vi.fn(async (key) => store.delete(key)),
    keys: vi.fn(async (pattern) =>
      Array.from(store.keys()).filter((k) =>
        k.startsWith(pattern.replace("*", "")),
      ),
    ),
    duplicate: vi.fn(function () {
      return mockClient;
    }),
    zAdd: vi.fn(async () => 1),
    sAdd: vi.fn(async () => 1),
    expire: vi.fn(async () => 1),
    sMembers: vi.fn(async () => []),
    zRangeByScore: vi.fn(async () => []),
    zRem: vi.fn(async () => 1),
  };
  return {
    createClient: vi.fn(() => mockClient),
  };
});

describe("Auth & Capabilities Token Suite (Phase 5)", () => {
  let redisClient;
  let tokenService;

  beforeEach(async () => {
    redisClient = container.getRedis();
    if (!redisClient.isOpen) await redisClient.connect();
    tokenService = container.getTokenService();
  });

  afterEach(async () => {
    // Clean up mocking for Redis keys
    try {
      const keys = await redisClient.keys("trl:*");
      if (keys.length) await redisClient.del(keys);
    } catch {
      // Ignore cleanup error if keys don't exist or client is closed
    }
  });

  describe("TokenService (Unit Tests)", () => {
    it("deve gerar token com os campos corretos", () => {
      const payload = {
        sessionId: "sess-123",
        scope: "room-a",
        role: "student",
      };
      const token = tokenService.createCapabilityToken(payload);

      expect(typeof token).toBe("string");
      let decoded = jwt.decode(token);

      expect(decoded).toMatchObject(payload);
      expect(decoded.jti).toBeDefined(); // O identificador único de JWT precisa existir
      expect(decoded.exp).toBeGreaterThan(Math.floor(Date.now() / 1000));
    });

    it("deve retornar falha se o token for mal assinado", () => {
      const invalidToken = jwt.sign({ data: true }, "senha-errada");

      expect(() => tokenService.verifyTokenSignature(invalidToken)).toThrow();
    });

    it("deve inserir token revogado na TRL (Token Revocation List)", async () => {
      const jti = crypto.randomUUID();
      await tokenService.revokeToken(jti);

      const revoked = await tokenService.isTokenRevoked(jti);
      expect(revoked).toBe(true);
    });

    it("deve retornar falso na TRL caso o token seja válido e limpo", async () => {
      const jti = crypto.randomUUID();
      const revoked = await tokenService.isTokenRevoked(jti);
      expect(revoked).toBe(false);
    });
  });

  describe("Rotas HTTP Auth (Integration Tests)", () => {
    let validToken;
    let validJTI;

    beforeEach(() => {
      const payload = {
        sessionId: "550e8400-e29b-41d4-a716-446655440000",
        role: "teacher",
        scope: "full",
      };
      validToken = tokenService.createCapabilityToken(payload);
      const dec = jwt.decode(validToken);
      validJTI = dec.jti;
    });

    it("POST /api/auth retorna novo token canônico com TTL e 200", async () => {
      const sessionId = "123e4567-e89b-12d3-a456-426614174000";
      const teacherRes = await request(app).post("/api/auth").send({
        role: "teacher",
        sessionId,
      });
      expect(teacherRes.status).toBe(200);

      const res = await request(app).post("/api/auth").send({
        role: "student",
        sessionId,
      });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.token).toBeDefined();
      expect(res.body.data.expiresIn).toBe(14400);
    });

    it("POST /api/auth rejeita aluno com código de sessão inexistente (404)", async () => {
      const res = await request(app).post("/api/auth").send({
        role: "student",
        sessionId: "ZZZZ9999",
      });

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.error.message).toMatch(/Sessão não encontrada/i);
    });

    it("POST /api/auth/create-token sai do contrato canônico e retorna 404", async () => {
      const res = await request(app).post("/api/auth/create-token").send({
        role: "student",
        scope: "read",
        sessionId: "123e4567-e89b-12d3-a456-426614174000",
      });

      expect(res.status).toBe(404);
    });

    it("POST /api/auth rejeita inputs inválidos sem schema Zod", async () => {
      const res = await request(app).post("/api/auth").send({
        role: "not-a-role", // Invalid Zod Enums
        userId: "123",
      });

      expect(res.status).toBe(400); // Bad Request Validation
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe("E_VALIDATION");
    });

    it("POST /api/auth/validate-token verifica se está válido via header", async () => {
      const res = await request(app)
        .post("/api/auth/validate-token")
        .set("Authorization", `Bearer ${validToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.valid).toBe(true);
    });

    it("POST /api/auth/revoke-token mancha o TRL corretamente via Redis", async () => {
      // 1. Revogar o Token
      const res = await request(app)
        .post("/api/auth/revoke-token")
        .set("Authorization", `Bearer ${validToken}`)
        .send({ tokenId: validJTI });
      expect(res.status).toBe(200);

      // 2. Validar que ele passa a retornar 'valid: false' no validate-token subsequente
      const validateRes = await request(app)
        .post("/api/auth/validate-token")
        .set("Authorization", `Bearer ${validToken}`);

      expect(validateRes.status).toBe(200); // Rota retorna 200 OK mas valida o conteudo 'false'
      expect(validateRes.body.data.valid).toBe(false);
    });

    it("GET /api/auth/protected bloqueia acesso sem ou com token inválido e TRL no Redis", async () => {
      await tokenService.revokeToken(validJTI); // Revoguei o professor

      // Tentativa de invadir a rota protegida
      const res = await request(app)
        .get("/api/auth/protected")
        .set("Authorization", `Bearer ${validToken}`);

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe("E_AUTH");
    });
  });
});
