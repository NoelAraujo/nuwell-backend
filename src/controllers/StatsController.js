/**
 * Controller for public metrics endpoints: event collection
 * (`POST /api/stats/track`) and aggregate summary (`GET /api/stats`).
 *
 * Delegates persistence and aggregation to the injected StatsService; the
 * route is responsible only for wiring middlewares (rate limit, schema
 * validation) and for providing the service instance.
 */
export class StatsController {
  constructor({ statsService }) {
    this.statsService = statsService;
  }

  track = async (req, res, next) => {
    try {
      const { event, format = null, dedupeKey = null } = req.body;

      const resultado = await this.statsService.registrar({
        evento: event,
        formato: format,
        // IP e user-agent entram só aqui, viram hash e morrem nesta requisição.
        ip: req.ip,
        userAgent: req.headers["user-agent"] || "",
        chaveUnica: dedupeKey,
      });

      // 202: o cliente não espera nada e não há recurso criado para devolver.
      res.status(202).json({
        success: true,
        data: { counted: resultado.contabilizado },
        requestId: req.id,
      });
    } catch (err) {
      next(err);
    }
  };

  resumo = async (req, res, next) => {
    try {
      const resumo = await this.statsService.resumo({ dias: req.query.days });
      res.json(resumo);
    } catch (err) {
      next(err);
    }
  };
}
