import { Router } from "express";
import { createRateLimiter } from "../middleware/rateLimiter.js";
import { validateBody, validateQuery } from "../middleware/validate.js";
import { trackEventSchema, statsQuerySchema } from "../schemas/stats.js";
import { StatsController } from "../controllers/StatsController.js";

/**
 * Teto do endpoint de coleta. É alto de propósito: o disparo é fire-and-forget
 * e uma página pode emitir alguns eventos seguidos. O limite existe para conter
 * abuso, não para limitar uso legítimo.
 */
const trackLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  limit: 120,
  message: "Muitos eventos. Aguarde alguns segundos.",
});

/**
 * Rotas públicas de métrica.
 *
 * - `POST /api/stats/track` — coleta um evento anônimo.
 * - `GET  /api/stats`       — devolve o resumo agregado que alimenta a página
 *   pública de números.
 *
 * @param {object} deps
 * @param {import('../services/statsService.js').StatsService} deps.statsService
 * @returns {import('express').Router}
 */
export function createStatsRouter({ statsService }) {
  const router = Router();
  const controller = new StatsController({ statsService });

  router.post(
    "/track",
    trackLimiter,
    validateBody(trackEventSchema),
    controller.track,
  );

  router.get("/", validateQuery(statsQuerySchema), controller.resumo);

  return router;
}

export default createStatsRouter;
