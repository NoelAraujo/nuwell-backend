/**
 * Middleware de Validação de Capability Token.
 * Enforça presença de TRL e injeta 'req.user' com sessões.
 * @param {import('express').Request} req - Req express
 * @param {import('express').Response} res - Res express
 * @param {import('express').NextFunction} next - Middleware Next
 */
export const authenticateToken = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(403).json({
        success: false,
        error: {
          code: "E_AUTH",
          message: "Token não fornecido ou formato inválido",
        },
      });
    }

    const token = authHeader.split(" ")[1];

    /** @type {import("../services/tokenService.js").TokenService} */
    const tokenService = req.container.getTokenService();
    let decoded;

    try {
      decoded = tokenService.verifyTokenSignature(token);
    } catch (err) {
      if (err.name === "TokenExpiredError") {
        return res.status(403).json({
          success: false,
          error: { code: "E_AUTH", message: "Token expirado" },
        });
      }
      return res.status(403).json({
        success: false,
        error: { code: "E_AUTH", message: "Token inválido" },
      });
    }

    const { jti } = decoded;

    const isRevoked = await tokenService.isTokenRevoked(jti);
    if (isRevoked) {
      return res.status(403).json({
        success: false,
        error: { code: "E_AUTH", message: "Token revogado" },
      });
    }

    // Passa o token validado para os controladores seguintes
    req.user = decoded;
    next();
  } catch (err) {
    next(err);
  }
};
