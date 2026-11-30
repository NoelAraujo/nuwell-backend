import { container } from "../config/container.js";

/**
 * Resposta genérica de erro 500 para bloqueio silencioso de abuso.
 * Não revela ao chamador que ele foi explicitamente barrado.
 */
function genericServerErrorResponse(req, res) {
  res.status(500).json({
    success: false,
    error: {
      code: "E_SERVER",
      message: "Ocorreu um erro ao processar a requisição",
      details: null,
    },
    requestId: req.id,
  });
}

/**
 * Middleware de contenção de abuso (Block F):
 * Bloqueia silenciosamente IPs ou identidades (JTI) marcadas por abuso repetido no Redis.
 * Aplica política fail-open em caso de indisponibilidade transitória do Redis.
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
export const abuseContainment = async (req, res, next) => {
  try {
    const abuseListService =
      req.container?.getAbuseListService?.() || container.getAbuseListService();
    const ip = req.ip;

    if (ip && (await abuseListService.isFlagged(`ip:${ip}`))) {
      return genericServerErrorResponse(req, res);
    }

    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith("Bearer ")) {
      try {
        const tokenService =
          req.container?.getTokenService?.() || container.getTokenService();
        const decoded = tokenService.verifyTokenSignature(authHeader.slice(7));
        if (
          decoded.jti &&
          (await abuseListService.isFlagged(`jti:${decoded.jti}`))
        ) {
          return genericServerErrorResponse(req, res);
        }
      } catch {
        // Token inválido/expirado: deixa a checagem normal de auth da rota tratar.
      }
    }

    next();
  } catch {
    // Falha ao consultar lista de abuso: fail-open para não derrubar tráfego normal
    next();
  }
};
