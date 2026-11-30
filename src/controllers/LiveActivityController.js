import { studentImageOwners } from "../middleware/sessionMemberAuth.js";
import { AppError } from "../errors/AppError.js";
import { studentIdentityOf } from "../middleware/activityAuth.js";
import { StudentSessionService } from "../services/StudentSessionService.js";
import { getStudentSummaryShape } from "../contracts/activities/quiz.envelope.js";
import {
  resolveTokenUser,
  requireRole,
  assertTokenSession,
} from "./activityRequest.js";

const ALLOWED_IMAGE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

const STUDENT_IDENTITY_TTL_SECONDS = 14_400;

function studentIdentityKey(sessionId, jti) {
  return `session:${sessionId}:student-identity:${jti}`;
}

/**
 * Em `warn`/`off` o progresso é gravado com o `studentId` estável do navegador,
 * mas o token só carrega o `jti`. Guardamos o vínculo por token para que o GET
 * use o mesmo identificador da gravação. Em `enforce` a identidade é o `jti`
 * (forçado pelo middleware), então o corpo nunca escolhe o identificador.
 */
async function bindStudentIdentity(req, sessionId, user, requestedStudentId) {
  if (!user?.jti) return requestedStudentId;
  if (req.activityAuthMode === "enforce") return studentIdentityOf(user);

  const studentId = String(requestedStudentId || user.jti);
  if (studentId === user.jti) return studentId;

  try {
    const redis = req.container.getRedis();
    const key = studentIdentityKey(sessionId, user.jti);
    const existing = await redis.get(key);
    if (existing) return existing;
    await redis.setEx(key, STUDENT_IDENTITY_TTL_SECONDS, studentId);
  } catch {
    // Sem o vínculo o GET cai no `jti`; não derruba a gravação do progresso.
  }
  return studentId;
}

async function resolveStudentIdentity(req, sessionId, user) {
  if (!user?.jti) return user?.jti;
  if (req.activityAuthMode === "enforce") return studentIdentityOf(user);

  try {
    const stored = await req.container
      .getRedis()
      .get(studentIdentityKey(sessionId, user.jti));
    return stored || user.jti;
  } catch {
    return user.jti;
  }
}

export {
  resolveTokenUser,
  requireRole,
  assertTokenSession,
} from "./activityRequest.js";

export function cleanLiveProgressForStudent(progress, studentId) {
  let summary = { connected: 0, completed: 0, total: 0, averageProgress: 0 };
  // O envelope do quiz fornece o shape `{ optionCounts, totalAnswered,
  // totalStudents }`. Para outros kinds o helper retorna `null` e mantemos o
  // switch legado — o pool compartilha o mesmo shape do quiz mas só será
  // movido para o envelope em uma fatia futura.
  const envelopeSummary = getStudentSummaryShape(progress.activity.kind);
  if (envelopeSummary) {
    summary = envelopeSummary;
  } else if (
    progress.activity.activityType === "quiz" ||
    progress.activity.activityType === "pool"
  ) {
    summary = { optionCounts: {}, totalAnswered: 0, totalStudents: 0 };
  } else if (progress.activity.activityType === "open-response") {
    summary = {
      totalResponses: 0,
      typingStudents: 0,
      connectedStudents: 0,
      totalStudents: 0,
    };
  }

  const cleaned = {
    activity: progress.activity,
    summary,
  };
  if (progress.students) {
    cleaned.students = progress.students.filter(
      (s) => s.studentId === studentId,
    );
  }
  if (progress.responses) {
    cleaned.responses = progress.responses.filter(
      (r) => r.studentId === studentId,
    );
  }
  return cleaned;
}

/**
 * Controller handling live interactive activities (start, report progress,
 * end, images, prompt HTML, and student rename).
 */
export class LiveActivityController {
  constructor({ activityRegistry, createBroadcaster }) {
    this.activityRegistry = activityRegistry;
    this.createBroadcaster = createBroadcaster;
  }

  _createService(req, kind) {
    return this.activityRegistry.createService(kind, {
      redis: req.container.getRedis(),
      logger: req.container.getLogger(),
    });
  }

  _emitActivityUpdate(req, sessionId, phase, progress) {
    const broadcaster = this.createBroadcaster(req);
    broadcaster.emitActivity(sessionId, phase, progress);
  }

  _debug(req, message, data) {
    req.container.getLogger?.()?.info(`[live-debug] ${message}`, data);
  }

  start = async (req, res, next) => {
    try {
      const user = await resolveTokenUser(req);
      this._debug(req, "start: pedido", {
        kind: req.activityKind,
        sessionId: req.body.sessionId,
        tokenRole: user.role,
        tokenSession: user.sessionId,
      });
      requireRole(user, "teacher");
      const sessionId = req.body.sessionId || user.sessionId;
      assertTokenSession(user, sessionId);

      const service = this._createService(req, req.activityKind);
      const progress = await service.start({ ...req.body, sessionId });
      this._debug(req, "start: iniciada", {
        sessionId,
        activityId: progress.activity.id,
      });

      this._emitActivityUpdate(
        req,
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
      const user = await resolveTokenUser(req);
      assertTokenSession(user, req.params.sessionId);
      const kind = String(req.query.kind || "").trim();

      if (!kind) {
        throw AppError.badRequest(
          "Tipo de atividade obrigatorio",
          "E_VALIDATION",
        );
      }

      const service = this._createService(req, kind);
      const progress = await service.getProgress(
        req.params.sessionId,
        req.query.activityId || null,
      );

      if (user && user.role === "student") {
        const studentId = await resolveStudentIdentity(
          req,
          req.params.sessionId,
          user,
        );
        return res
          .status(200)
          .json(cleanLiveProgressForStudent(progress, studentId));
      }

      res.status(200).json(progress);
    } catch (err) {
      next(err);
    }
  };

  reportProgress = async (req, res, next) => {
    try {
      const user = await resolveTokenUser(req);
      requireRole(user, "student");
      assertTokenSession(user, req.params.sessionId);

      const service = this._createService(req, req.activityKind);
      const studentId = await bindStudentIdentity(
        req,
        req.params.sessionId,
        user,
        req.body.studentId || user.jti,
      );
      const progress = await service.reportProgress(req.params.sessionId, {
        ...req.body,
        studentId,
      });
      // W6.9typingbe: a telemetria de digitação real viaja pelo evento
      // `progress` (que carrega `summary.typingStudents` no payload) — o
      // evento Socket.IO de fase morta foi removido do contrato.
      const phase = "progress";
      if (req.body.action !== "typing") {
        const entry = [
          ...(progress.students || []),
          ...(progress.responses || []),
        ].find((item) => item.studentId === studentId);
        this._debug(req, "report", {
          sessionId: req.params.sessionId,
          activityId: progress.activity.id,
          action: req.body.action,
          studentId: `…${String(studentId).slice(-6)}`,
          // 'join' respondendo 'connected' logo depois de um 'answer' é a
          // gravação concorrente apagando a resposta.
          statusAfter: entry?.status ?? null,
          totalAnswered:
            progress.summary?.totalAnswered ?? progress.summary?.totalResponses,
        });
      }

      this._emitActivityUpdate(req, req.params.sessionId, phase, progress);

      res.status(200).json(cleanLiveProgressForStudent(progress, studentId));
    } catch (err) {
      next(err);
    }
  };

  end = async (req, res, next) => {
    try {
      const user = await resolveTokenUser(req);
      requireRole(user, "teacher");
      assertTokenSession(user, req.params.sessionId);

      this._debug(req, "end: pedido", {
        sessionId: req.params.sessionId,
        activityId: req.body.activityId,
        tokenRole: user.role,
      });
      const service = this._createService(req, req.activityKind);
      const progress = await service.end(
        req.params.sessionId,
        req.body.activityId || null,
      );

      this._emitActivityUpdate(req, req.params.sessionId, "ended", progress);
      res.status(200).json(progress);
    } catch (err) {
      next(err);
    }
  };

  saveImage = async (req, res, next) => {
    try {
      const user = await resolveTokenUser(req);
      requireRole(user, "student");
      assertTokenSession(user, req.params.sessionId);

      if (!req.file) {
        throw AppError.badRequest("Imagem obrigatoria", "E_VALIDATION");
      }

      if (!ALLOWED_IMAGE_TYPES.has(req.file.mimetype)) {
        throw AppError.badRequest("Tipo de imagem invalido", "E_VALIDATION");
      }

      const service = this._createService(req, "open-response.text");
      const metadata = await service.saveImage({
        sessionId: req.params.sessionId,
        activityId: req.body.activityId || null,
        studentId: req.body.studentId || user.jti,
        fileName: req.file.originalname || "resposta.png",
        mimeType: req.file.mimetype,
        sizeBytes: req.file.size,
        buffer: req.file.buffer,
      });

      res.status(201).json(metadata);
    } catch (err) {
      next(err);
    }
  };

  getImage = async (req, res, next) => {
    try {
      const service = this._createService(req, "open-response.text");
      const image = await service.getImage(
        req.params.sessionId,
        req.params.activityId,
        req.params.contentKey,
      );

      if (!image) {
        throw AppError.notFound("Imagem nao encontrada", "E_NOT_FOUND");
      }

      // Aluno só lê a imagem da própria resposta; professor lê qualquer uma.
      const viewer = req.sessionMember;
      if (
        viewer?.role === "student" &&
        !studentImageOwners(viewer).includes(image.studentId)
      ) {
        if (req.activityAuthMode === "enforce") {
          throw AppError.forbidden(
            "Token sem permissao para esta acao",
            "E_AUTH",
          );
        }
        req.container
          ?.getLogger?.()
          ?.warn("[activity-auth] chamada seria negada", {
            event: "activity_auth_would_deny",
            mode: req.activityAuthMode,
            requiredRole: "teacher|student",
            reason: "image_owner_mismatch",
            method: req.method,
            path: req.baseUrl || "",
          });
      }

      res.setHeader("Content-Type", image.mimeType);
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "private, no-store");
      // O app roda cross-origin isolated (COEP: require-corp, pelo WASM do
      // extrator de curvas). Sem CORP o <img> da resposta do aluno é barrado
      // com ERR_BLOCKED_BY_RESPONSE e a imagem some do monitor do professor —
      // que ficava só com o nome do arquivo. Mesmo motivo/cabeçalho de
      // `routes/assets.js`.
      res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
      res.status(200).send(Buffer.from(image.data, "base64"));
    } catch (err) {
      next(err);
    }
  };

  getPromptHtml = async (req, res, next) => {
    try {
      const user = await resolveTokenUser(req);
      assertTokenSession(user, req.params.sessionId);
      const service = this._createService(req, "open-response.text");
      const promptHtml = await service.getPromptHtml(
        req.params.sessionId,
        req.params.activityId,
      );

      if (!promptHtml) {
        throw AppError.notFound("Prompt nao encontrado", "E_NOT_FOUND");
      }

      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.status(200).send(promptHtml);
    } catch (err) {
      next(err);
    }
  };

  rename = async (req, res, next) => {
    try {
      const user = await resolveTokenUser(req);
      requireRole(user, "student");
      const { sessionId } = req.params;
      assertTokenSession(user, sessionId);

      const studentId = await bindStudentIdentity(
        req,
        sessionId,
        user,
        req.body.studentId && typeof req.body.studentId === "string"
          ? req.body.studentId
          : user.jti,
      );

      const studentSessionService = new StudentSessionService({
        redis: req.container.getRedis(),
        logger: req.container.getLogger(),
      });

      const broadcaster = this.createBroadcaster(req);

      const requestedName =
        typeof req.body.name === "string" ? req.body.name.trim() : "";
      // Sem nome no corpo, o servidor atribui um animal: o aluno entra sem
      // informar nenhum dado pessoal e só depois, se quiser, troca o nome.
      if (!requestedName) {
        res.status(200).json(
          await studentSessionService.assignAnimalName({
            sessionId,
            studentId,
          }),
        );
        return;
      }

      const result = await studentSessionService.renameStudent({
        sessionId,
        studentId,
        name: req.body.name,
        broadcaster,
        activityRegistry: this.activityRegistry,
      });

      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };
}
