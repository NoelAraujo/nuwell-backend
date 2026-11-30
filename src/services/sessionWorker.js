import { Worker, Queue } from "bullmq";
import { config } from "../config/env.js";
import { container } from "../config/container.js";

export const SESSION_PURGE_QUEUE = "session-purge";

/**
 * Registers the BullMQ worker for session expiration and storage housekeeping.
 * Sweeps active session keys to find expired ones and delegates cleanup to the ephemeral storage service.
 *
 * @param {import('redis').RedisClientType|object} redisOrOptions - Redis client or options object
 * @param {object} [options] - Injected services
 * @param {any} [options.logger]
 * @param {any} [options.tokenService]
 * @param {any} [options.storage]
 */
export const startSessionWorker = (redisOrOptions, options = {}) => {
  const isDirectClient =
    redisOrOptions && typeof redisOrOptions.zRangeByScore === "function";
  const redisClient = isDirectClient
    ? redisOrOptions
    : redisOrOptions?.redisClient || container.getRedis();
  const opts = isDirectClient ? options : redisOrOptions || {};
  const logger = opts.logger || container.getLogger();
  const tokenService = opts.tokenService || container.getTokenService();
  const storage = opts.storage || container.getStorage();

  const connection = {
    // BullMQ requires ioredis-like config, we can provide url directly since we use bullmq > 5
    url: config.REDIS_URL,
  };

  const queue = new Queue(SESSION_PURGE_QUEUE, { connection });

  // Job scheduler: a cada 1 hora executa SCAN buscando chaves de sessão expiradas
  queue.add(
    "scan-expired",
    {},
    {
      repeat: {
        pattern: "0 * * * *", // every hour
      },
    },
  );

  const worker = new Worker(
    SESSION_PURGE_QUEUE,
    async (job) => {
      if (job.name === "scan-expired") {
        logger.info("Iniciando varredura de sessões (sessionPurge Worker)");

        const now = Date.now();

        // Busca todas as sessões que expiraram (Timestamp <= Date.now())
        const expiredSessions = await redisClient.zRangeByScore(
          "sessions:expires",
          0,
          now,
        );

        for (const sessionId of expiredSessions) {
          logger.debug(`Expurgando sessão inativa: ${sessionId}`);

          // Revogar todos os tokens desta sessão que possam estar órfãos
          const tokens = await redisClient.sMembers(
            `session:${sessionId}:tokens`,
          );
          for (const jti of tokens) {
            await tokenService.revokeToken(
              jti,
              "system",
              "session expired worker purge",
            );
          }

          await redisClient.del(`session:${sessionId}`);
          await redisClient.del(`session:${sessionId}:tokens`);
          // Remove from the index ZSET
          await redisClient.zRem("sessions:expires", sessionId);
        }

        // Delegar o cleanup de ephemeral storage ao adapter configurado
        if (storage && typeof storage.cleanupExpired === "function") {
          try {
            await storage.cleanupExpired();
          } catch (storageErr) {
            logger.warn(
              "Failed during storage cleanupExpired",
              storageErr.message,
            );
          }
        }

        logger.info(
          `Varredura concluída. ${expiredSessions.length} sessões expurgadas.`,
        );
      }
    },
    { connection },
  );

  worker.on("failed", (job, err) => {
    logger.error(`Job ${job.id} falhou:`, err);
  });

  return { queue, worker };
};
