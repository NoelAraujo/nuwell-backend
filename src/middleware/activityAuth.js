import { AppError } from "../errors/AppError.js";
import { config } from "../config/env.js";

/**
 * Modos suportados pela flag `ACTIVITY_AUTH`.
 *
 * - `enforce`: nega a chamada com 401/403.
 * - `warn`: deixa passar e registra no logger que a chamada seria negada.
 * - `off`: não faz nenhuma checagem (rollback).
 */
export const ACTIVITY_AUTH_MODES = Object.freeze(["enforce", "warn", "off"]);

/**
 * Normaliza a flag. Qualquer valor inesperado cai em `warn` para não derrubar
 * o boot nem transformar um typo em bloqueio de produção.
 *
 * @param {string} [override] valor explícito (usado pelos testes)
 * @returns {"enforce"|"warn"|"off"}
 */
export function resolveActivityAuthMode(override) {
  const raw = String(
    override ?? process.env.ACTIVITY_AUTH ?? config?.ACTIVITY_AUTH ?? "warn",
  )
    .trim()
    .toLowerCase();
  return ACTIVITY_AUTH_MODES.includes(raw) ? raw : "warn";
}

/**
 * Identidade do aluno derivada do token: o `studentKey` estável emitido em
 * `/api/auth` (sobrevive a tokens novos) ou, na falta dele, o `jti`.
 *
 * @param {{ studentKey?: string, jti?: string }|null|undefined} user
 */
export function studentIdentityOf(user) {
  return user?.studentKey || user?.jti;
}

/**
 * Extrai o Bearer token do mesmo header que o frontend usa (`apiFetch`).
 *
 * @param {import("express").Request} req
 * @returns {{ token: string|null, reason: string|null }}
 */
function readBearerToken(req) {
  const authHeader = req.headers?.authorization;
  if (typeof authHeader !== "string" || !authHeader.startsWith("Bearer ")) {
    return { token: null, reason: "missing_token" };
  }

  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) {
    return { token: null, reason: "missing_token" };
  }
  return { token, reason: null };
}

/**
 * Verifica assinatura, expiração e TRL usando os claims reais do token.
 * Não lança: devolve um resultado discriminado para o chamador decidir entre
 * negar (`enforce`) e apenas logar (`warn`).
 *
 * @param {import("express").Request} req
 */
async function resolveActivityUser(req) {
  const { token, reason } = readBearerToken(req);
  if (!token) {
    return { ok: false, status: 401, reason };
  }

  let tokenService;
  try {
    tokenService = req.container?.getTokenService?.();
  } catch {
    tokenService = null;
  }
  if (!tokenService) {
    return { ok: false, status: 500, reason: "token_service_unavailable" };
  }

  let user;
  try {
    user = tokenService.verifyTokenSignature(token);
  } catch (err) {
    return {
      ok: false,
      status: 401,
      reason:
        err?.name === "TokenExpiredError" ? "expired_token" : "invalid_token",
    };
  }

  if (!user || typeof user !== "object" || Array.isArray(user)) {
    return { ok: false, status: 401, reason: "invalid_token" };
  }

  if (user.jti) {
    try {
      if (await tokenService.isTokenRevoked(user.jti)) {
        return { ok: false, status: 403, reason: "revoked_token" };
      }
    } catch {
      return { ok: false, status: 500, reason: "revocation_check_failed" };
    }
  }

  return { ok: true, user };
}

/**
 * Lê o `sessionId` da origem combinada com a rota.
 *
 * @param {import("express").Request} req
 * @param {"body"|"params"} source
 * @returns {string|null}
 */
function readSessionId(req, source) {
  const value = source === "body" ? req.body?.sessionId : req.params?.sessionId;
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed || null;
}

/**
 * Converte a recusa em erro canônico, mantendo o envelope já usado pelo
 * `errorHandler` (`E_AUTH`).
 *
 * @param {{ status: number, reason: string }} denial
 */
function toAppError(denial) {
  if (denial.reason === "revoked_token") {
    return AppError.forbidden("Token revogado", "E_AUTH");
  }
  if (denial.reason === "session_mismatch") {
    return AppError.forbidden("Token nao pertence a esta sessao", "E_AUTH");
  }
  if (denial.reason === "role_mismatch" || denial.reason === "missing_jti") {
    return AppError.forbidden("Token sem permissao para esta acao", "E_AUTH");
  }
  if (denial.status === 401) {
    return AppError.unauthorized(
      denial.reason === "expired_token" ? "Token expirado" : "Token invalido",
      "E_AUTH",
    );
  }
  return AppError.internal("Falha ao validar token da atividade", "E_AUTH");
}

/**
 * Log estruturado do modo `warn`. Não inclui token, corpo, nome, `jti` ou
 * `sessionId` — só o necessário para medir o rollout.
 *
 * @param {import("express").Request} req
 * @param {{ mode: string, requiredRole: string, reason: string }} entry
 */
function logWouldDeny(req, entry) {
  req.container?.getLogger?.()?.warn("[activity-auth] chamada seria negada", {
    event: "activity_auth_would_deny",
    mode: entry.mode,
    requiredRole: entry.requiredRole,
    reason: entry.reason,
    method: req.method,
    path: req.baseUrl || "",
  });
}

function createGuard({
  requiredRole,
  sessionFrom = "params",
  forceStudentId = false,
  mode,
}) {
  const resolvedMode = resolveActivityAuthMode(mode);
  const allowedRoles = Array.isArray(requiredRole)
    ? requiredRole
    : [requiredRole];
  const roleLabel = allowedRoles.join("|");

  return async (req, _res, next) => {
    if (resolvedMode === "off") {
      return next();
    }

    const result = await resolveActivityUser(req);
    if (!result.ok) {
      if (resolvedMode === "warn") {
        logWouldDeny(req, {
          mode: resolvedMode,
          requiredRole: roleLabel,
          reason: result.reason,
        });
        return next();
      }
      return next(toAppError(result));
    }

    const { user } = result;
    if (!allowedRoles.includes(user.role)) {
      if (resolvedMode === "warn") {
        logWouldDeny(req, {
          mode: resolvedMode,
          requiredRole: roleLabel,
          reason: "role_mismatch",
        });
        return next();
      }
      return next(toAppError({ status: 403, reason: "role_mismatch" }));
    }

    const sessionId = readSessionId(req, sessionFrom);
    if (
      sessionId &&
      String(user.sessionId ?? "").trim() !== String(sessionId).trim()
    ) {
      if (resolvedMode === "warn") {
        logWouldDeny(req, {
          mode: resolvedMode,
          requiredRole: roleLabel,
          reason: "session_mismatch",
        });
        return next();
      }
      return next(toAppError({ status: 403, reason: "session_mismatch" }));
    }

    if (resolvedMode === "enforce") {
      req.user = user;
      if (forceStudentId) {
        if (!user.jti) {
          return next(toAppError({ status: 403, reason: "missing_jti" }));
        }
        // A identidade nunca vem do corpo: o schema Zod roda depois e mantém
        // este valor. `req.body` pode não existir em requisições sem JSON.
        const body =
          req.body && typeof req.body === "object" && !Array.isArray(req.body)
            ? req.body
            : {};
        req.body = { ...body, studentId: studentIdentityOf(user) };
      }
    }

    return next();
  };
}

/**
 * Exige token de professor e, quando a rota identifica a sessão, que o token
 * seja daquela sessão.
 *
 * @param {{ mode?: string, sessionFrom?: "body"|"params" }} [options]
 */
export function requireTeacher({ mode, sessionFrom = "body" } = {}) {
  return createGuard({ requiredRole: "teacher", sessionFrom, mode });
}

/**
 * Exige token de aluno da sessão e força `studentId` para o `jti` do token.
 *
 * @param {{ mode?: string }} [options]
 */
export function requireStudentOfSession({ mode } = {}) {
  return createGuard({
    requiredRole: "student",
    sessionFrom: "params",
    forceStudentId: true,
    mode,
  });
}

/**
 * Exige token de professor OU de aluno da sessão da rota (`:sessionId`).
 * Em `enforce`, `req.user` fica preenchido para o controller decidir entre a
 * visão completa (professor) e a visão limpa do próprio aluno.
 *
 * @param {{ mode?: string }} [options]
 */
export function requireSessionMember({ mode } = {}) {
  return createGuard({
    requiredRole: ["teacher", "student"],
    sessionFrom: "params",
    mode,
  });
}
