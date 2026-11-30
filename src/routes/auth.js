import { Router } from "express";
import { createRateLimiter } from "../middleware/rateLimiter.js";
import { validateBody } from "../middleware/validateBody.js";
import { authenticateToken } from "../middleware/authenticateToken.js";
import { requireRevokeTokenAuth } from "../middleware/revokeTokenAuth.js";
import { AuthController } from "../controllers/AuthController.js";
import {
  CreateCapabilityTokenSchema,
  RevokeTokenSchema,
} from "../schemas/auth.js";

const router = Router();

// Dificulta a geração em massa de identidades (aluno ou professor) via IP.
const issueTokenLimiter = createRateLimiter({
  limit: 20,
  windowMs: 60 * 1000,
  message: "Muitas requisições. Aguarde alguns segundos e tente novamente.",
});

/**
 * POST /api/auth
 * Endpoint canônico para gerar token de capacidade e guardar metadados da sessão.
 */
router.post(
  "/",
  issueTokenLimiter,
  validateBody(CreateCapabilityTokenSchema),
  AuthController.issueCapabilityToken,
);

/**
 * POST /api/auth/revoke-token
 * Revoga manualmente um token (adicionando-o na TRL). Exige Bearer: só o
 * próprio jti ou, sendo professor da sessão, um jti dela (ACTIVITY_AUTH).
 */
router.post(
  "/revoke-token",
  validateBody(RevokeTokenSchema),
  requireRevokeTokenAuth(),
  AuthController.revokeToken,
);

/**
 * POST /api/auth/validate-token
 * Verifica se um token criptografado está na validade e não na TRL.
 */
router.post("/validate-token", AuthController.validateToken);

/**
 * GET /api/protected (Test endpoint for authentication integration)
 */
router.get("/protected", authenticateToken, AuthController.getProtected);

export default router;
