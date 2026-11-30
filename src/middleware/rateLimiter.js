import rateLimit from "express-rate-limit";

/**
 * Cria um middleware de rate limit com resposta canônica padronizada para HTTP 429.
 *
 * @param {object} options
 * @param {number} [options.limit] - Máximo de requisições permitidas na janela.
 * @param {number} [options.max] - Alias para limit.
 * @param {number} [options.windowMs=60000] - Duração da janela em ms (padrão: 1 minuto).
 * @param {string} [options.message] - Mensagem de erro amigável ao usuário.
 * @param {any} [options.store] - Store opcional (RedisStore ou MemoryStore).
 * @param {function} [options.skip] - Função condicional de bypass.
 * @returns {import('express').RequestHandler}
 */
export function createRateLimiter({
  limit,
  max,
  windowMs = 60 * 1000,
  message = "Muitas requisições. Aguarde alguns segundos e tente novamente.",
  store,
  skip,
  ...rest
} = {}) {
  const effectiveLimit = limit ?? max ?? 100;

  return rateLimit({
    windowMs,
    limit: effectiveLimit,
    standardHeaders: true,
    legacyHeaders: false,
    ...(store ? { store } : {}),
    ...(skip ? { skip } : {}),
    ...rest,
    handler: (req, res) => {
      res.status(429).json({
        success: false,
        error: {
          code: "E_RATE_LIMIT",
          message,
          details: null,
        },
        requestId: req.id,
      });
    },
  });
}
