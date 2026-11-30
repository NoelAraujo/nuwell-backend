import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { errorHandler } from "../middleware/errorHandler.js";
import { requireRevokeTokenAuth } from "../middleware/revokeTokenAuth.js";
import { AuthController } from "../controllers/AuthController.js";

const TOKENS = {
  "student-a": { role: "student", sessionId: "S1", jti: "jti-a" },
  "teacher-1": { role: "teacher", sessionId: "S1", jti: "jti-t1" },
  "teacher-2": { role: "teacher", sessionId: "S2", jti: "jti-t2" },
  revoked: { role: "teacher", sessionId: "S1", jti: "jti-rev" },
};

function createApp(mode) {
  const sets = new Map([["session:S1:tokens", new Set(["jti-a", "jti-t1"])]]);
  const revokeToken = vi.fn(async () => {});
  const tokenService = {
    verifyTokenSignature: vi.fn((t) => {
      if (t === "expired") {
        throw Object.assign(new Error("x"), { name: "TokenExpiredError" });
      }
      if (!TOKENS[t]) throw new Error("bad");
      return { ...TOKENS[t] };
    }),
    isTokenRevoked: vi.fn(async (jti) => jti === "jti-rev"),
    revokeToken,
  };
  const redis = {
    sIsMember: vi.fn(async (k, m) => Boolean(sets.get(k)?.has(m))),
  };
  const logger = { warn: vi.fn(), info: vi.fn(), error: vi.fn() };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.container = {
      getTokenService: () => tokenService,
      getRedis: () => redis,
      getLogger: () => logger,
    };
    next();
  });
  app.post(
    "/revoke",
    requireRevokeTokenAuth({ mode }),
    AuthController.revokeToken,
  );
  app.use(errorHandler);
  return { app, revokeToken, logger };
}

const call = (app, token, tokenId) => {
  const r = request(app).post("/revoke");
  if (token) r.set("Authorization", `Bearer ${token}`);
  return r.send({ tokenId });
};

describe("revoke-token: autorização (enforce)", () => {
  it("nega sem Bearer, token inválido e expirado com 401 E_AUTH", async () => {
    const { app, revokeToken } = createApp("enforce");
    for (const t of [null, "lixo", "expired"]) {
      const res = await call(app, t, "jti-a");
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe("E_AUTH");
    }
    expect(revokeToken).not.toHaveBeenCalled();
  });

  it("nega token já revogado (403)", async () => {
    const { app, revokeToken } = createApp("enforce");
    const res = await call(app, "revoked", "jti-a");
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("E_AUTH");
    expect(revokeToken).not.toHaveBeenCalled();
  });

  it("permite revogar o próprio jti", async () => {
    const { app, revokeToken } = createApp("enforce");
    const res = await call(app, "student-a", "jti-a");
    expect(res.status).toBe(200);
    expect(revokeToken).toHaveBeenCalledWith(
      "jti-a",
      "manual",
      "user requested logout",
    );
  });

  it("aluno não revoga jti de outro", async () => {
    const { app, revokeToken } = createApp("enforce");
    const res = await call(app, "student-a", "jti-t1");
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("E_AUTH");
    expect(revokeToken).not.toHaveBeenCalled();
  });

  it("professor revoga jti da própria sessão", async () => {
    const { app, revokeToken } = createApp("enforce");
    const res = await call(app, "teacher-1", "jti-a");
    expect(res.status).toBe(200);
    expect(revokeToken).toHaveBeenCalledTimes(1);
  });

  it("professor de outra sessão não revoga", async () => {
    const { app, revokeToken } = createApp("enforce");
    const res = await call(app, "teacher-2", "jti-a");
    expect(res.status).toBe(403);
    expect(revokeToken).not.toHaveBeenCalled();
  });

  it("professor não revoga jti fora do conjunto da sessão", async () => {
    const { app, revokeToken } = createApp("enforce");
    const res = await call(app, "teacher-1", "jti-desconhecido");
    expect(res.status).toBe(403);
    expect(revokeToken).not.toHaveBeenCalled();
  });
});

describe("revoke-token: warn e off", () => {
  it("warn deixa passar e loga activity_auth_would_deny", async () => {
    const { app, revokeToken, logger } = createApp("warn");
    const res = await call(app, null, "jti-a");
    expect(res.status).toBe(200);
    expect(revokeToken).toHaveBeenCalled();
    expect(logger.warn.mock.calls[0][1]).toMatchObject({
      event: "activity_auth_would_deny",
      reason: "missing_token",
    });
  });

  it("off não checa nada", async () => {
    const { app, revokeToken, logger } = createApp("off");
    const res = await call(app, null, "jti-a");
    expect(res.status).toBe(200);
    expect(revokeToken).toHaveBeenCalled();
    expect(logger.warn).not.toHaveBeenCalled();
  });
});
