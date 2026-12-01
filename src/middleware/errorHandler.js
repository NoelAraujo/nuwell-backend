import { container } from "../config/container.js";
import * as Sentry from "@sentry/node";

/**
 * Mapeamento de tipos de erro em string.
 */
export const ErrorCodes = {
  VALIDATION: "E_VALIDATION",
  AUTH: "E_AUTH",
  NOT_FOUND: "E_NOT_FOUND",
  CONFLICT: "E_CONFLICT",
  SERVER: "E_SERVER",
};

/**
 * Manipulador global de erros capturados, não tratados pelo Node/Express.
 * Garante padronização `Canonical Payload`, enviando JSON estruturado mesmo em crashes.
 */
let errorCount = 0;
let rateLimitWindowStart = Date.now();

export const errorHandler = (err, req, res, _next) => {
  const logger = container.getLogger();

  // Rate Limiting de Erros: DDoS interno / Loop Alert
  const now = Date.now();
  if (now - rateLimitWindowStart > 60000) {
    errorCount = 0; // Reseta a janela de 1 minuto
    rateLimitWindowStart = now;
  }

  errorCount++;
  if (errorCount > 100) {
    logger.warn("ALERTA: Mais de 100 erros detectados no último minuto!");
    Sentry.captureMessage(
      "ALERTA Alta taxa de erros: >100 erros/minuto",
      "warning",
    );
    errorCount = 0;
    rateLimitWindowStart = now;
  }

  // Acoplamento do Sentry explicitamente pelo requestId
  Sentry.withScope((scope) => {
    scope.setTag("request_id", req.id);
    Sentry.captureException(err);
  });

  // Log error: Mensagem base vai pra ERROR
  logger.error(err.message || "Erro Interno", {
    requestId: req.id,
  });

  // Log trace: Stack trace vai pra DEBUG level (evitando poluir o console)
  if (err.stack) {
    logger.debug("Stack trace", {
      requestId: req.id,
      stack: err.stack,
    });
  }

  let statusCode = err.status || 500;
  let code = err.code || ErrorCodes.SERVER;

  // Resolução canônica de códigos baseada em tipos conhecidos
  if (
    err.name === "ZodError" ||
    err.code === "E_VALIDATION" ||
    err.message === "Validation failed"
  ) {
    code = ErrorCodes.VALIDATION;
    statusCode = 400;
  } else if (statusCode === 400 && code === ErrorCodes.SERVER) {
    code = ErrorCodes.VALIDATION;
  } else if (statusCode === 401 || statusCode === 403) {
    code = ErrorCodes.AUTH;
  } else if (statusCode === 404) {
    code = ErrorCodes.NOT_FOUND;
  } else if (statusCode === 409 && code === ErrorCodes.SERVER) {
    code = ErrorCodes.CONFLICT;
  }

  res.locals.hasSentCanonical = true; // Para o middleware canonicalPayload ignorar essa resposta

  return res.status(statusCode).json({
    success: false,
    error: {
      code,
      message: err.message || "Ocorreu um erro ao processar a requisição",
      details: err.details || null,
    },
    requestId: req.id,
  });
};
