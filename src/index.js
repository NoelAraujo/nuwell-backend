import { createServer } from "http";
import { app } from "./app.js";
import { container } from "./config/container.js";
import { config } from "./config/env.js";
import { setupWebsocket } from "./services/websocket.js";
import { startSessionWorker } from "./services/sessionWorker.js";
import { setupColabSocket } from "./services/colab/colabSocket.js";

const server = createServer(app);
const logger = container.getLogger();

const redisClient = container.getRedis();
const pubClient = container.getRedisPubClient();
const subClient = container.getRedisSubClient();

async function bootstrap() {
  try {
    await redisClient.connect();
    await pubClient.connect();
    await subClient.connect();

    // Iniciar Workers Backend (BullMQ) para Expiração Limpa
    startSessionWorker(redisClient, {
      logger,
      tokenService: container.getTokenService(),
      storage: container.getStorage(),
    });

    const io = setupWebsocket(server, container);
    app.set("io", io);

    if (config.COLAB_ENABLED === "true") {
      const salas = container.getSalaService();
      salas.iniciar();
      setupColabSocket(server, {
        salas,
        logger,
        origens: config.CORS_ORIGIN.split(",")
          .map((origem) => origem.trim())
          .filter((origem) => origem && origem !== "*"),
      });
    }

    server.listen(config.PORT, () => {
      logger.info(`Server listening on port ${config.PORT}`);
    });
  } catch (error) {
    logger.error("Fatal: bootstrap failed", error);
    process.exit(1);
  }
}

// Graceful Shutdown & Error Captures
if (process.env.NODE_ENV !== "test") {
  process.on("uncaughtException", (err) => {
    logger.error("Uncaught Exception", { stack: err.stack });
    process.exit(1);
  });

  process.on("unhandledRejection", (reason, promise) => {
    logger.error("Unhandled Rejection", { reason, promise });
    process.exit(1);
  });
}

const signals = ["SIGTERM", "SIGINT"];
signals.forEach((signal) => {
  process.on(signal, async () => {
    logger.info(`Received ${signal}, shutting down gracefully...`);
    server.close(() => {
      if (redisClient.isOpen) redisClient.quit();
      if (pubClient.isOpen) pubClient.quit();
      if (subClient.isOpen) subClient.quit();
      logger.info("Graceful shutdown completed.");
      process.exit(0);
    });
  });
});

if (process.env.NODE_ENV !== "test") {
  bootstrap().catch((err) => {
    logger.error("Fatal bootstrap initialization error", err);
    process.exit(1);
  });
}

export { app, server, bootstrap };
