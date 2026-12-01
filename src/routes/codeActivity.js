import { Router } from "express";
import { createRateLimiter } from "../middleware/rateLimiter.js";
import {
  requireSessionMember,
  requireStudentOfSession,
  requireTeacher,
} from "../middleware/activityAuth.js";
import { ActivityBroadcaster } from "../services/activity/activityBroadcaster.js";
import { createDefaultActivityRegistry } from "../services/activity/defaultActivityRegistry.js";
import {
  CodeActivityController,
  resolveCodeKindFromMode,
  validateActivityBody,
} from "../controllers/CodeActivityController.js";
import { requireSessionNotPaused } from "../middleware/sessionPaused.js";

const sessionLifecycleLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  limit: 30,
  message:
    "Muitas alterações de sessão. Aguarde alguns segundos e tente novamente.",
});

export function createCodeActivityRouter({
  activityRegistry = createDefaultActivityRegistry(),
  createBroadcaster = (req) =>
    new ActivityBroadcaster({ io: req.app.get("io"), activityRegistry }),
  activityAuthMode,
} = {}) {
  const router = Router();
  const controller = new CodeActivityController({
    activityRegistry,
    createBroadcaster,
  });

  router.post(
    "/start",
    requireTeacher({ mode: activityAuthMode, sessionFrom: "body" }),
    validateActivityBody(activityRegistry, resolveCodeKindFromMode, "start"),
    controller.start,
  );

  router.get(
    "/:sessionId/progress",
    requireSessionMember({ mode: activityAuthMode }),
    controller.getProgress,
  );

  router.post(
    "/:sessionId/progress",
    requireStudentOfSession({ mode: activityAuthMode }),
    requireSessionNotPaused(),
    validateActivityBody(
      activityRegistry,
      () => "code.typing",
      "reportProgress",
    ),
    controller.reportProgress,
  );

  router.post(
    "/:sessionId/end",
    requireTeacher({ mode: activityAuthMode, sessionFrom: "params" }),
    validateActivityBody(activityRegistry, () => "code.typing", "end"),
    controller.end,
  );

  router.post(
    "/:sessionId/session",
    sessionLifecycleLimiter,
    requireTeacher({ mode: activityAuthMode, sessionFrom: "params" }),
    controller.sessionLifecycle,
  );

  return router;
}

export default createCodeActivityRouter();
