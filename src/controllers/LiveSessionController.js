import {
  disconnectStudents,
  isSessionPaused,
  restartSession,
  setSessionPaused,
} from "../services/liveSessionService.js";

/**
 * Controle da sessão ao vivo pelo professor: pausar/retomar, desconectar alunos
 * e reiniciar com um código novo. A autorização (`requireTeacher`) roda no
 * router, antes deste controller.
 */
export class LiveSessionController {
  getState = async (req, res, next) => {
    try {
      const sessionId = req.params.sessionId;
      const redis = req.container.getRedis();
      res.status(200).json({
        success: true,
        data: { sessionId, paused: await isSessionPaused(redis, sessionId) },
        requestId: req.id,
      });
    } catch (err) {
      next(err);
    }
  };

  pause = async (req, res, next) => {
    try {
      const sessionId = req.params.sessionId;
      const result = await setSessionPaused(
        req.container.getRedis(),
        sessionId,
        true,
      );
      res.status(200).json({
        success: true,
        data: result,
        requestId: req.id,
      });
    } catch (err) {
      next(err);
    }
  };

  resume = async (req, res, next) => {
    try {
      const sessionId = req.params.sessionId;
      const result = await setSessionPaused(
        req.container.getRedis(),
        sessionId,
        false,
      );
      res.status(200).json({
        success: true,
        data: result,
        requestId: req.id,
      });
    } catch (err) {
      next(err);
    }
  };

  disconnectStudents = async (req, res, next) => {
    try {
      const sessionId = req.params.sessionId;
      const result = await disconnectStudents({
        redis: req.container.getRedis(),
        io: req.app.get("io"),
        tokenService: req.container.getTokenService(),
        sessionId,
      });
      res.status(200).json({
        success: true,
        data: result,
        requestId: req.id,
      });
    } catch (err) {
      next(err);
    }
  };

  restart = async (req, res, next) => {
    try {
      const sessionId = req.params.sessionId;
      const result = await restartSession({
        redis: req.container.getRedis(),
        io: req.app.get("io"),
        tokenService: req.container.getTokenService(),
        sessionId,
      });
      req.container.getLogger?.()?.info("[live-session] sessão reiniciada", {
        sessionId,
      });
      res.status(200).json({
        success: true,
        data: { ...result, newSessionId: req.body.newSessionId },
        requestId: req.id,
      });
    } catch (err) {
      next(err);
    }
  };
}
