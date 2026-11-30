import { socketAuthSchema } from "../../schemas/socket.js";

/**
 * Resolves the client IP address from proxy headers or socket handshake.
 */
export function resolveSocketIp(socket) {
  const forwarded = socket.handshake.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.length > 0) {
    return forwarded.split(",")[0].trim();
  }
  return socket.handshake.address;
}

/**
 * Creates Socket.IO authentication middleware validating tokens, TRL and IP/JTI abuse list.
 */
export function createSocketAuthMiddleware({
  tokenService,
  abuseListService,
  logger,
}) {
  return async (socket, next) => {
    try {
      // 1. Zod Struct Validation
      const authData = socketAuthSchema.parse(socket.handshake.auth);

      // 2. Lista de abuso por IP: bloqueia antes mesmo de verificar o token
      const ip = resolveSocketIp(socket);
      if (ip && (await abuseListService.isFlagged(`ip:${ip}`))) {
        throw new Error("IP na lista de abuso");
      }

      // 3. JWT Verification
      const decoded = tokenService.verifyTokenSignature(authData.token);

      // 4. TRL Inspection (Token Revocation List)
      if (decoded.jti && (await tokenService.isTokenRevoked(decoded.jti))) {
        logger.warn("Socket connection rejected: Token revoked in TRL", {
          socketId: socket.id,
          jti: decoded.jti,
        });
        return next(new Error("Token revoked"));
      }

      // 5. Lista de abuso por identidade (jti)
      if (
        decoded.jti &&
        (await abuseListService.isFlagged(`jti:${decoded.jti}`))
      ) {
        throw new Error("Identidade na lista de abuso");
      }

      // 6. Attach state safely
      socket.data.user = decoded;
      socket.data.tokenJti = decoded.jti;
      socket.data.ip = ip;
      next();
    } catch (err) {
      if (err.name === "ZodError") {
        logger.warn("Socket connection rejected: Invalid auth struct", {
          socketId: socket.id,
          errors: err.errors,
        });
      } else {
        logger.warn(`Socket connection rejected: ${err.message}`, {
          socketId: socket.id,
        });
      }
      next(new Error("Authentication error"));
    }
  };
}
