import { AppError } from "../errors/AppError.js";
import { isSessionPaused } from "../services/liveSessionService.js";

/**
 * Recusa envios de aluno (respostas/progresso) enquanto o professor pausou a
 * sessão. Responde 409 `E_SESSION_PAUSED` com mensagem clara para a tela do
 * aluno. O professor continua podendo encerrar/gerenciar a sessão.
 */
export function requireSessionNotPaused() {
  return async (req, _res, next) => {
    try {
      const sessionId = String(req.params?.sessionId || "").trim();
      if (!sessionId) return next();
      const redis = req.container?.getRedis?.();
      if (!redis) return next();
      if (await isSessionPaused(redis, sessionId)) {
        return next(
          AppError.conflict(
            "Sessão pausada pelo professor. Aguarde a retomada para enviar.",
            "E_SESSION_PAUSED",
          ),
        );
      }
      return next();
    } catch (err) {
      return next(err);
    }
  };
}
