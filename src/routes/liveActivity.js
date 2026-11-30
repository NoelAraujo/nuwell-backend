import { Router } from "express";
import multer from "multer";
import { createRateLimiter } from "../middleware/rateLimiter.js";
import {
  requireStudentOfSession,
  requireTeacher,
  resolveActivityAuthMode,
} from "../middleware/activityAuth.js";
import { requireSessionMember } from "../middleware/sessionMemberAuth.js";
import { ActivityBroadcaster } from "../services/activity/activityBroadcaster.js";
import { createDefaultActivityRegistry } from "../services/activity/defaultActivityRegistry.js";
import { LiveActivityController } from "../controllers/LiveActivityController.js";
import { validateActivityBody } from "../controllers/activityRequest.js";

const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024,
    files: 1,
  },
});

const writeLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  limit: 120,
  message: "Muitas interacoes. Aguarde alguns segundos e tente novamente.",
});

// Teto mais baixo e específico para criação de atividades
const startActivityLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  limit: 20,
  message:
    "Muitas atividades iniciadas. Aguarde alguns segundos e tente novamente.",
});

const uploadLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  limit: 20,
  message: "Muitos uploads. Aguarde alguns segundos e tente novamente.",
});

export function createLiveActivityRouter({
  activityRegistry = createDefaultActivityRegistry(),
  createBroadcaster = (req) =>
    new ActivityBroadcaster({ io: req.app.get("io"), activityRegistry }),
  activityAuthMode,
} = {}) {
  const router = Router();
  const resolvedActivityAuthMode = resolveActivityAuthMode(activityAuthMode);
  // O controller usa o modo para saber se a identidade do aluno vem do `jti`
  // (enforce) ou do `studentId` estável já vinculado ao token (warn/off).
  router.use((req, _res, next) => {
    req.activityAuthMode = resolvedActivityAuthMode;
    next();
  });
  const controller = new LiveActivityController({
    activityRegistry,
    createBroadcaster,
  });

  router.post(
    "/start",
    writeLimiter,
    startActivityLimiter,
    requireTeacher({ mode: activityAuthMode, sessionFrom: "body" }),
    validateActivityBody(activityRegistry, (body) => body?.kind, "start"),
    controller.start,
  );

  router.get("/:sessionId/progress", controller.getProgress);

  router.post(
    "/:sessionId/progress",
    writeLimiter,
    requireStudentOfSession({ mode: activityAuthMode }),
    validateActivityBody(
      activityRegistry,
      (body) => body?.kind,
      "reportProgress",
    ),
    controller.reportProgress,
  );

  router.post(
    "/:sessionId/end",
    writeLimiter,
    requireTeacher({ mode: activityAuthMode, sessionFrom: "params" }),
    validateActivityBody(activityRegistry, (body) => body?.kind, "end"),
    controller.end,
  );

  router.post(
    "/:sessionId/open-response-image",
    uploadLimiter,
    uploadMiddleware.single("image"),
    controller.saveImage,
  );

  router.get(
    "/:sessionId/open-response/:activityId/image/:contentKey",
    requireSessionMember({ mode: activityAuthMode }),
    controller.getImage,
  );

  router.get(
    "/:sessionId/open-response/:activityId/prompt-html",
    controller.getPromptHtml,
  );

  router.post("/:sessionId/student/rename", writeLimiter, controller.rename);

  return router;
}

export default createLiveActivityRouter();
