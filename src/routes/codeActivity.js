import { Router } from "express";
import { createRateLimiter } from "../middleware/rateLimiter.js";
import {
  requireSessionMember,
  requireStudentOfSession,
  requireTeacher,
} from "../middleware/activityAuth.js";
import { ActivityBroadcaster } from "../services/activity/activityBroadcaster.js";
import { CodeDraftBroadcaster } from "../services/activity/codeDraftBroadcaster.js";
import { createDefaultActivityRegistry } from "../services/activity/defaultActivityRegistry.js";
import {
  CodeActivityController,
  resolveCodeKindFromMode,
  validateActivityBody,
} from "../controllers/CodeActivityController.js";
import { requireSessionNotPaused } from "../middleware/sessionPaused.js";
import { validateBody, validateQuery } from "../middleware/validate.js";
import {
  CodeDraftPatchSchema,
  CodeDraftQuerySchema,
} from "../schemas/codeDraft.js";

const sessionLifecycleLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  limit: 30,
  message:
    "Muitas alterações de sessão. Aguarde alguns segundos e tente novamente.",
});

// Rascunho carrega código privado: a rota usa autenticação fixa em `enforce`
// e não herda `ACTIVITY_AUTH=warn|off`. O limite abaixo incide sobre comandos
// de texto (e também sobre assumir/devolver/entregar, que são raros).
const draftWriteLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  limit: 120,
  message:
    "Muitas atualizações de rascunho. Aguarde alguns segundos e tente novamente.",
});

export function createCodeActivityRouter({
  activityRegistry = createDefaultActivityRegistry(),
  createBroadcaster = (req) =>
    new ActivityBroadcaster({ io: req.app.get("io"), activityRegistry }),
  createDraftBroadcaster = (req) =>
    new CodeDraftBroadcaster({ io: req.app.get("io") }),
  activityAuthMode,
} = {}) {
  const router = Router();
  const controller = new CodeActivityController({
    activityRegistry,
    createBroadcaster,
    createDraftBroadcaster,
  });

  // `mode: "enforce"` explícito: rascunho nunca aceita anônimo, mesmo com a
  // compatibilidade geral em warn/off. A validação do corpo só roda depois da
  // autenticação, para não vazar pistas de contrato a quem não tem token.
  router.get(
    "/:sessionId/draft",
    requireSessionMember({ mode: "enforce" }),
    validateQuery(CodeDraftQuerySchema),
    controller.getDraft,
  );

  router.patch(
    "/:sessionId/draft",
    draftWriteLimiter,
    requireSessionMember({ mode: "enforce" }),
    validateBody(CodeDraftPatchSchema),
    controller.patchDraft,
  );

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
