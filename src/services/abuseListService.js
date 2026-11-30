const ABUSE_TTL_SECONDS = 12 * 60 * 60; // 12h, conforme exigido: entrada expira e some sozinha
const VIOLATION_WINDOW_SECONDS = 5 * 60;
const VIOLATION_THRESHOLD = 3;

/**
 * Contenção de abuso: marca IPs/identidades (jti) que ultrapassaram limiares
 * de uso repetidamente. A marcação expira sozinha via TTL do Redis (sem job de
 * limpeza) e nunca é exposta ao usuário — quem consome `isFlagged` deve
 * responder com uma mensagem de erro genérica, indistinguível de uma falha
 * real de servidor.
 */
export class AbuseListService {
  constructor(redisClient) {
    this.redis = redisClient;
  }

  abuseKey(key) {
    return `abuse:${key}`;
  }

  violationKey(key) {
    return `abuse-violations:${key}`;
  }

  async flag(key, reason) {
    await this.redis.setEx(
      this.abuseKey(key),
      ABUSE_TTL_SECONDS,
      JSON.stringify({ reason, flaggedAt: Date.now() }),
    );
  }

  async isFlagged(key) {
    return Boolean(await this.redis.get(this.abuseKey(key)));
  }

  /**
   * Registra uma violação de limiar (rate-limit excedido). Só marca a chave
   * na lista de abuso após `VIOLATION_THRESHOLD` violações dentro da janela
   * de `VIOLATION_WINDOW_SECONDS` — evita punir um pico casual de rede.
   * @returns {Promise<boolean>} true se o flag foi disparado nesta chamada.
   */
  async recordViolation(key, reason) {
    const violationKey = this.violationKey(key);
    const count = await this.redis.incr(violationKey);
    if (count === 1) {
      await this.redis.expire(violationKey, VIOLATION_WINDOW_SECONDS);
    }
    if (count >= VIOLATION_THRESHOLD) {
      await this.flag(key, reason);
      return true;
    }
    return false;
  }
}
