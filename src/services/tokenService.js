import jwt from "jsonwebtoken";
import crypto from "crypto";

/**
 * Serviço de tokens (Capability Tokens e TRL)
 * Implementa 12-factor gerando tokens JWTS.
 * Armazena expirações de sessão e verifica TRL no Redis.
 */
export class TokenService {
  /**
   * @param {import('redis').RedisClientType} redisClient
   * @param {string} tokenSecret
   */
  constructor(redisClient, tokenSecret) {
    this.redisClient = redisClient;
    this.tokenSecret = tokenSecret;
  }

  /**
   * Gera um Capability Token assinado.
   * Não inclui dados sensíveis.
   * @param {Object} payload
   * @param {string} payload.sessionId
   * @param {string} payload.scope
   * @param {string} payload.role
   * @returns {string} JWT Token
   */
  createCapabilityToken({ sessionId, scope, role, studentKey }) {
    const jti = crypto.randomUUID();
    const claims = { sessionId, scope, role };
    if (role === "student" && studentKey) claims.studentKey = studentKey;
    return jwt.sign(claims, this.tokenSecret, {
      expiresIn: "4h",
      jwtid: jti,
    });
  }

  /**
   * Verifica a validade criptográfica do token, retornando o payload se válido.
   * @param {string} token
   * @throws {jwt.JsonWebTokenError}
   */
  verifyTokenSignature(token) {
    return jwt.verify(token, this.tokenSecret);
  }

  /**
   * Insere um JWT ID na Token Revocation List (TRL).
   * @param {string} jti - JWT ID a ser revogado
   * @param {string} userId - ID do usuário para auditoria
   * @param {string} reason - Razão ('expelled', 'session ended', 'manual')
   */
  async revokeToken(jti, userId = "system", reason = "manual") {
    // TTL base: 4h = 14400s
    await this.redisClient.setEx(
      `trl:${jti}`,
      14400,
      JSON.stringify({
        revokedAt: Date.now(),
        userId,
        reason,
      }),
    );
  }

  /**
   * Verifica se o token está na TRL.
   * @param {string} jti - JWT ID
   * @returns {Promise<boolean>}
   */
  async isTokenRevoked(jti) {
    const isRevoked = await this.redisClient.get(`trl:${jti}`);
    return !!isRevoked;
  }
}
