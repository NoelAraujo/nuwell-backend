import { AppError } from "../errors/AppError.js";

export async function resolveTokenUser(req, { required = false } = {}) {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) {
    if (required) throw AppError.unauthorized("Token obrigatorio", "E_AUTH");
    return null;
  }

  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) throw AppError.unauthorized("Token obrigatorio", "E_AUTH");

  const tokenService = req.container.getTokenService();
  const decoded = tokenService.verifyTokenSignature(token);
  if (decoded.jti && (await tokenService.isTokenRevoked(decoded.jti))) {
    throw AppError.forbidden("Token revogado", "E_AUTH");
  }
  return decoded;
}

export function requireRole(user, expectedRole) {
  if (user?.role !== expectedRole) {
    throw AppError.forbidden("Token sem permissao para esta acao", "E_AUTH");
  }
}

export function assertTokenSession(user, sessionId) {
  if (user?.sessionId !== sessionId) {
    throw AppError.forbidden("Token nao pertence a esta sessao", "E_AUTH");
  }
}

export function createActivityDependencies(req) {
  return {
    redis: req.container.getRedis(),
    logger: req.container.getLogger(),
  };
}

export function validateActivityBody(
  activityRegistry,
  resolveKind,
  schemaName,
) {
  return (req, _res, next) => {
    const kind = resolveKind(req.body, req);
    const adapter = activityRegistry.get(kind);
    if (!adapter || !adapter.schemas?.[schemaName]) {
      return next(
        AppError.badRequest(
          `Tipo de atividade nao registrado: ${kind}`,
          "E_VALIDATION",
        ),
      );
    }

    const result = adapter.schemas[schemaName].safeParse(req.body);
    if (!result.success) {
      const error = AppError.badRequest("Validation failed", "E_VALIDATION");
      error.details = result.error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      }));
      return next(error);
    }

    req.body = result.data;
    req.activityKind = kind;
    return next();
  };
}
