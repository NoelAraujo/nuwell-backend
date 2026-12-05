export const SESSION_LIFECYCLE_REASONS = new Set(["ended", "restarted"]);

export {
  resolveTokenUser,
  createActivityDependencies,
  validateActivityBody,
} from "./activityRequest.js";
import {
  resolveTokenUser,
  createActivityDependencies,
} from "./activityRequest.js";
import { studentIdentityOf } from "../middleware/activityAuth.js";
import { CodeDraftService } from "../services/codeDraftService.js";

export function createService(req, activityRegistry, kind = "code.typing") {
  const dependencies = createActivityDependencies(req);
  return activityRegistry.createService(kind, dependencies);
}

export function resolveCodeKindFromMode(body) {
  return `code.${body?.mode || ""}`;
}

function emitActivityUpdate(
  req,
  createBroadcaster,
  sessionId,
  phase,
  progress,
) {
  const broadcaster = createBroadcaster(req);
  broadcaster.emitActivity(sessionId, phase, progress);
}

function emitSessionLifecycleUpdate(req, createBroadcaster, sessionId, reason) {
  const broadcaster = createBroadcaster(req);
  return broadcaster.emit(sessionId, "session:lifecycle", {
    sessionId,
    reason,
    updatedAt: Date.now(),
  });
}

/**
 * Controller handling the code-activity HTTP endpoints exposed under
 * `/api/code-activity/*` (start, progress, end, session lifecycle).
 *
 * The corresponding route (`src/routes/codeActivity.js`) is responsible only
 * for wiring middlewares (rate limit) and for providing the activity registry
 * / broadcaster factories.
 */
export class CodeActivityController {
  constructor({
    activityRegistry,
    createBroadcaster,
    createDraftBroadcaster = null,
  }) {
    this.activityRegistry = activityRegistry;
    this.createBroadcaster = createBroadcaster;
    this.createDraftBroadcaster = createDraftBroadcaster;
  }

  _createService(req, kind) {
    return createService(req, this.activityRegistry, kind);
  }

  _createDraftService(req) {
    // O serviço também pode liberar uma reserva vencida antes do comando; nesse
    // caso ele mesmo emite `code:draft:changed`. O broadcast normal do PATCH
    // continua sendo feito pelo controller depois do CAS.
    return new CodeDraftService({
      redis: req.container.getRedis(),
      logger: req.container.getLogger(),
      broadcaster: this.createDraftBroadcaster?.(req) ?? null,
    });
  }

  start = async (req, res, next) => {
    try {
      const user = await resolveTokenUser(req);
      const service = this._createService(req, req.activityKind);
      const progress = await service.start({
        ...req.body,
        sessionId: user?.sessionId || req.body.sessionId,
      });

      emitActivityUpdate(
        req,
        this.createBroadcaster,
        progress.activity.sessionId,
        "started",
        progress,
      );
      res.status(201).json(progress);
    } catch (err) {
      next(err);
    }
  };

  getProgress = async (req, res, next) => {
    try {
      const service = this._createService(req, "code.typing");
      const progress = await service.getProgress(
        req.params.sessionId,
        req.query.activityId || null,
      );

      // Em `enforce` o middleware já validou o token e preencheu `req.user`.
      const enforced = Boolean(req.user);
      const user = req.user ?? (await resolveTokenUser(req).catch(() => null));
      if (user && user.role === "student") {
        // Visão limpa: em `enforce` o aluno vê só o próprio registro.
        const ownId = studentIdentityOf(user);
        const own = enforced
          ? (progress.students || []).filter((s) => s.studentId === ownId)
          : [];
        return res.status(200).json({
          activity: progress.activity,
          students: own,
          summary: { connected: 0, completed: 0, total: 0, averageProgress: 0 },
        });
      }

      res.status(200).json(progress);
    } catch (err) {
      next(err);
    }
  };

  reportProgress = async (req, res, next) => {
    try {
      const service = this._createService(req, req.activityKind);
      const progress = await service.reportProgress(
        req.params.sessionId,
        req.body,
      );

      emitActivityUpdate(
        req,
        this.createBroadcaster,
        req.params.sessionId,
        "progress",
        progress,
      );

      // Clean up response for the student to minimize data flow
      res.status(200).json({
        activity: progress.activity,
        students: [],
        summary: { connected: 0, completed: 0, total: 0, averageProgress: 0 },
      });
    } catch (err) {
      next(err);
    }
  };

  end = async (req, res, next) => {
    try {
      const service = this._createService(req, req.activityKind);
      const progress = await service.end(
        req.params.sessionId,
        req.body.activityId || null,
      );

      emitActivityUpdate(
        req,
        this.createBroadcaster,
        req.params.sessionId,
        "ended",
        progress,
      );
      res.status(200).json(progress);
    } catch (err) {
      next(err);
    }
  };

  /**
   * GET do documento individual. A rota usa `requireSessionMember` em modo
   * `enforce` fixo, portanto `req.user` sempre existe aqui, mesmo quando a
   * flag geral `ACTIVITY_AUTH` está em warn/off.
   */
  getDraft = async (req, res, next) => {
    try {
      const user =
        req.user ?? (await resolveTokenUser(req, { required: true }));
      const service = this._createDraftService(req);
      const { documento } = await service.loadDocument({
        sessionId: req.params.sessionId,
        activityId: req.query.activityId,
        user,
        requestedStudentId: req.query.studentId,
      });

      res.setHeader("Cache-Control", "private, no-store");
      res.status(200).json({ documento });
    } catch (err) {
      next(err);
    }
  };

  /**
   * PATCH de comando no documento. Só emite `code:draft:changed` depois que o
   * serviço retorna sucesso, isto é, depois do CAS atômico do Redis.
   */
  patchDraft = async (req, res, next) => {
    try {
      const user =
        req.user ?? (await resolveTokenUser(req, { required: true }));
      const service = this._createDraftService(req);
      const result = await service.applyCommand({
        sessionId: req.params.sessionId,
        activityId: req.body.activityId,
        user,
        requestedStudentId: req.body.studentId,
        comando: req.body.comando,
      });

      // O documento já foi gravado pelo CAS; falha de socket não pode
      // transformar uma edição confirmada em erro HTTP.
      try {
        this.createDraftBroadcaster?.(req)?.emitChanged?.({
          sessionId: result.activity.sessionId,
          activityId: result.activity.id,
          studentId: result.studentId,
          documento: result.documento,
        });
      } catch (err) {
        req.container
          ?.getLogger?.()
          ?.warn("Falha ao emitir code:draft:changed", {
            error: err?.message,
          });
      }

      res.status(200).json({ documento: result.documento });
    } catch (err) {
      next(err);
    }
  };

  sessionLifecycle = async (req, res, next) => {
    try {
      const sessionId = String(req.params.sessionId || "").trim();
      const reason = SESSION_LIFECYCLE_REASONS.has(req.body?.reason)
        ? req.body.reason
        : "ended";

      if (!sessionId || sessionId.length > 64) {
        const err = new Error("Código de sessão inválido");
        err.status = 400;
        err.code = "E_VALIDATION";
        throw err;
      }

      const notified = emitSessionLifecycleUpdate(
        req,
        this.createBroadcaster,
        sessionId,
        reason,
      );
      res.status(200).json({ sessionId, reason, notified });
    } catch (err) {
      next(err);
    }
  };
}
