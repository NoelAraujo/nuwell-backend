import { AppError } from "../errors/AppError.js";
import { resolveActivityAuthMode } from "./activityAuth.js";

/**
 * Guarda de `POST /api/auth/revoke-token`.
 *
 * Exige `Authorization: Bearer` válido (assinatura, expiração, não revogado) e
 * só deixa revogar (a) o PRÓPRIO `jti` do token ou (b) um `jti` da mesma sessão
 * quando o chamador é professor dela (pertença confirmada no conjunto Redis
 * `session:<id>:tokens`). Respeita `ACTIVITY_AUTH`: `enforce` nega, `warn` só
 * loga `activity_auth_would_deny`, `off` não faz nada.
 */

function readBearer(req) {
  const header = req.headers?.authorization;
  if (typeof header !== "string" || !header.startsWith("Bearer ")) return null;
  return header.slice("Bearer ".length).trim() || null;
}

async function authorize(req) {
  const token = readBearer(req);
  if (!token) return { status: 401, reason: "missing_token" };

  let tokenService;
  try {
    tokenService = req.container?.getTokenService?.();
  } catch {
    tokenService = null;
  }
  if (!tokenService)
    return { status: 500, reason: "token_service_unavailable" };

  let user;
  try {
    user = tokenService.verifyTokenSignature(token);
  } catch (err) {
    return {
      status: 401,
      reason:
        err?.name === "TokenExpiredError" ? "expired_token" : "invalid_token",
    };
  }
  if (!user || typeof user !== "object" || Array.isArray(user)) {
    return { status: 401, reason: "invalid_token" };
  }

  try {
    if (user.jti && (await tokenService.isTokenRevoked(user.jti))) {
      return { status: 403, reason: "revoked_token" };
    }
  } catch {
    return { status: 500, reason: "revocation_check_failed" };
  }

  const target = String(req.body?.tokenId ?? "");
  if (user.jti && target === user.jti) return { user };

  const sessionId = String(user.sessionId ?? "").trim();
  if (user.role !== "teacher" || !sessionId) {
    return { status: 403, reason: "not_owner" };
  }

  try {
    const redis = req.container.getRedis();
    const member = await redis.sIsMember(`session:${sessionId}:tokens`, target);
    if (!member) return { status: 403, reason: "token_not_in_session" };
  } catch {
    return { status: 500, reason: "session_lookup_failed" };
  }
  return { user };
}

function toAppError({ status, reason }) {
  if (status === 401) {
    return AppError.unauthorized(
      reason === "expired_token" ? "Token expirado" : "Token invalido",
      "E_AUTH",
    );
  }
  if (status === 403) {
    return AppError.forbidden(
      reason === "revoked_token"
        ? "Token revogado"
        : "Token sem permissao para revogar este token",
      "E_AUTH",
    );
  }
  return AppError.internal("Falha ao validar token", "E_AUTH");
}

/** @param {{ mode?: string }} [options] */
export function requireRevokeTokenAuth({ mode } = {}) {
  const resolvedMode = resolveActivityAuthMode(mode);

  return async (req, _res, next) => {
    if (resolvedMode === "off") return next();

    const result = await authorize(req);
    if (!result.reason) return next();

    if (resolvedMode === "warn") {
      req.container
        ?.getLogger?.()
        ?.warn("[activity-auth] chamada seria negada", {
          event: "activity_auth_would_deny",
          mode: resolvedMode,
          requiredRole: "owner_or_session_teacher",
          reason: result.reason,
          method: req.method,
          path: req.baseUrl || "",
        });
      return next();
    }
    return next(toAppError(result));
  };
}
