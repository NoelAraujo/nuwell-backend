import { container } from "../config/container.js";

/**
 * Controller handling liveness/readiness checks for the API.
 *
 * Aggregates process memory, uptime, and a Redis ping into the canonical
 * payload served at `GET /health`.
 */
export class HealthController {
  check = async (req, res) => {
    try {
      const redisClient = req.container?.getRedis?.() || container.getRedis();
      const redisStatus = await redisClient.ping();
      const memoryUsage = process.memoryUsage();
      const uptime = process.uptime();

      res.status(200).json({
        status: "ok",
        timestamp: new Date().toISOString(),
        uptime: Math.round(uptime),
        memory: {
          used: Math.round(memoryUsage.heapUsed / 1024 / 1024),
          total: Math.round(memoryUsage.heapTotal / 1024 / 1024),
          percentage: Math.round(
            (memoryUsage.heapUsed / memoryUsage.heapTotal) * 100,
          ),
        },
        redis: redisStatus ? "connected" : "disconnected",
      });
    } catch (err) {
      res.status(503).json({ message: "Redis offline", error: err.message });
    }
  };
}
