export const BANDWIDTH_KEY = "nuwell:assets:bandwidth:total";
export const BANDWIDTH_LIMIT_2GB = 2 * 1024 * 1024 * 1024; // 2 GB in bytes
export const BANDWIDTH_TTL_SECONDS = 259200; // 72 hours

/**
 * Middleware that checks if cumulative served model bandwidth in the last 72 hours
 * has exceeded the 2GB threshold. If so, sends 503 E_LIMIT_EXCEEDED to trigger frontend fallback.
 */
export function checkBandwidthQuota(limitBytes = BANDWIDTH_LIMIT_2GB) {
  return async (req, res, next) => {
    try {
      const redis = req.container?.getRedis?.();
      if (!redis || redis.isOpen === false) {
        return next();
      }

      const currentBytesStr = await redis.get(BANDWIDTH_KEY);
      const currentBytes = currentBytesStr ? parseInt(currentBytesStr, 10) : 0;

      if (currentBytes >= limitBytes) {
        return res.status(503).json({
          success: false,
          error: {
            code: "E_LIMIT_EXCEEDED",
            message: "Bandwidth limit exceeded. Fallback to classic mode.",
          },
          requestId: req.id,
        });
      }

      next();
    } catch (error) {
      next(error);
    }
  };
}

/**
 * Records downloaded file bytes to Redis and refreshes TTL if new key.
 */
export async function recordBandwidthUsage(redis, fileSize) {
  if (!redis || redis.isOpen === false || !fileSize || fileSize <= 0) {
    return;
  }
  const nextBytes = await redis.incrBy(BANDWIDTH_KEY, fileSize);
  if (nextBytes === fileSize) {
    await redis.expire(BANDWIDTH_KEY, BANDWIDTH_TTL_SECONDS);
  }
}
