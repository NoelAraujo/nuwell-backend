import express from "express";
import cors from "cors";
import compression from "compression";
import { randomUUID } from "crypto";
import * as Sentry from "@sentry/node";
import { config } from "./config/env.js";
import { container } from "./config/container.js";
import { canonicalPayload } from "./middleware/canonicalPayload.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { createRateLimiter } from "./middleware/rateLimiter.js";
import authRouter from "./routes/auth.js";
import codeActivityRouter from "./routes/codeActivity.js";
import liveActivityRouter from "./routes/liveActivity.js";
import createAssetRouter from "./routes/assets.js";
import createStatsRouter from "./routes/stats.js";
import healthRouter from "./routes/health.js";
import { createColabRouter } from "./routes/colab.js";
import { abuseContainment } from "./middleware/abuseContainment.js";

function shouldSkipGlobalRateLimit(req, colab) {
  const url = String(req.originalUrl || req.url || "");
  // A edição em grupo tem limites próprios: uma turma inteira sai pelo mesmo IP.
  if (colab && url.startsWith("/api/colab/")) return true;
  return (
    req.method === "GET" && /^\/api\/(code-activity|live-activity)\//.test(url)
  );
}

/**
 * Fábrica da aplicação Express.
 * Monta middlewares globais, contenção de abuso, rate limiting e rotas.
 *
 * @param {object} [options]
 * @param {any} [options.customContainer] - Container de dependências opcional (útil para testes).
 * @returns {import('express').Express}
 */
export function createApp({
  customContainer = container,
  colab = config.COLAB_ENABLED === "true",
} = {}) {
  const app = express();

  // Reverse proxy setup
  // config.TRUST_PROXY carries the value from process.env (or the schema
  // default "false"). The original behavior had a NODE_ENV-conditional
  // fallback inside createApp; we keep that semantic here by promoting the
  // default to "1" in production when the user did not override it.
  const trustProxySetting =
    config.NODE_ENV === "production" && config.TRUST_PROXY === "false"
      ? "1"
      : config.TRUST_PROXY;
  if (trustProxySetting === "true") {
    app.set("trust proxy", true);
  } else if (trustProxySetting === "false") {
    app.set("trust proxy", false);
  } else if (/^\d+$/.test(trustProxySetting)) {
    app.set("trust proxy", Number(trustProxySetting));
  } else {
    app.set("trust proxy", trustProxySetting);
  }

  // Sentry Integration
  const logger = customContainer.getLogger();
  if (!config.SENTRY_DSN && config.NODE_ENV === "production") {
    logger.warn("SENTRY_DSN is required in production environments");
  }
  Sentry.init({
    dsn: config.SENTRY_DSN,
    tracesSampleRate: 1.0,
    enabled: !!config.SENTRY_DSN,
  });

  // CORS & Security
  const allowedOrigins = (
    config.CORS_ORIGIN ||
    "http://localhost:5173,http://localhost:5174,https://nuwell.app,https://www.nuwell.app"
  )
    .split(",")
    .map((o) => o.trim());

  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
        cb(new Error(`CORS: origin ${origin} not allowed`));
      },
      credentials: true,
    }),
  );
  app.use(compression());
  app.use(express.json({ limit: "10mb" }));
  app.use((req, res, next) => {
    req.container = customContainer;
    req.id = randomUUID();
    next();
  });

  app.use(abuseContainment);

  const memoryLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    limit: config.API_RATE_LIMIT_MAX,
    skip: (req) => shouldSkipGlobalRateLimit(req, colab),
  });

  app.use("/api", memoryLimiter);
  app.use(canonicalPayload);

  // Health check endpoint
  app.use("/health", healthRouter);

  // Sentry Error Handler
  Sentry.setupExpressErrorHandler(app);

  // Métricas públicas: só contadores agregados e um esboço por janela. O
  // serviço vive no container porque o AuthController também registra um
  // evento (aula entregue) quando um aluno entra.
  const statsService = customContainer.getStatsService();

  // API Routes
  app.use("/api/auth", authRouter);
  app.use("/api/assets", createAssetRouter());
  app.use("/api/code-activity", codeActivityRouter);
  app.use("/api/live-activity", liveActivityRouter);
  app.use("/api/stats", createStatsRouter({ statsService }));

  if (colab) {
    app.use(
      "/api/colab",
      createColabRouter({ salas: customContainer.getSalaService() }),
    );
  }

  // Global Error Handler
  app.use(errorHandler);

  return app;
}

export const app = createApp();
