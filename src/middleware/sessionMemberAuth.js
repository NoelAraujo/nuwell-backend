import { AppError } from "../errors/AppError.js";
import {
  assertTokenSession,
  resolveTokenUser,
} from "../controllers/activityRequest.js";
import { resolveActivityAuthMode, studentIdentityOf } from "./activityAuth.js";

const ROLES = new Set(["teacher", "student"]);

function logWouldDeny(req, mode, reason) {
  req.container?.getLogger?.()?.warn("[activity-auth] chamada seria negada", {
    event: "activity_auth_would_deny",
    mode,
    requiredRole: "teacher|student",
    reason,
    method: req.method,
    path: req.baseUrl || "",
  });
}

/**
 * Identidades que um aluno pode ter gravado como dono de uma imagem: o
 * `studentKey` estável e o `jti` (fallback do upload sem `studentId`).
 *
 * @param {{ studentKey?: string, jti?: string }} user
 */
export function studentImageOwners(user) {
  return [studentIdentityOf(user), user?.jti].filter(Boolean);
}

/**
 * Exige Bearer de professor ou aluno DA SESSÃO da rota. Em `enforce` nega com
 * 401/403 (E_AUTH); em `warn` só loga `activity_auth_would_deny`; `off` não faz
 * nada. Quando o token é válido, deixa o usuário em `req.sessionMember` para o
 * controller aplicar a regra de posse (aluno só lê a própria imagem).
 *
 * @param {{ mode?: string }} [options]
 */
export function requireSessionMember({ mode } = {}) {
  const resolvedMode = resolveActivityAuthMode(mode);

  return async (req, _res, next) => {
    if (resolvedMode === "off") return next();

    let denial = null;
    let user = null;
    try {
      user = await resolveTokenUser(req, { required: true });
      if (!ROLES.has(user?.role)) {
        denial = AppError.forbidden(
          "Token sem permissao para esta acao",
          "E_AUTH",
        );
        denial.reason = "role_mismatch";
      } else {
        assertTokenSession(user, req.params.sessionId);
      }
    } catch (err) {
      denial = err;
    }

    if (denial) {
      if (resolvedMode === "warn") {
        logWouldDeny(
          req,
          resolvedMode,
          denial.reason || denial.code || "denied",
        );
        return next();
      }
      const status = denial.statusCode ?? denial.status;
      if (denial instanceof AppError) return next(denial);
      return next(
        status === 401 || denial?.name?.includes("Token")
          ? AppError.unauthorized(
              denial?.name === "TokenExpiredError"
                ? "Token expirado"
                : "Token invalido",
              "E_AUTH",
            )
          : AppError.unauthorized("Token invalido", "E_AUTH"),
      );
    }

    req.sessionMember = user;
    return next();
  };
}
