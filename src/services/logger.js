import winston from "winston";
import { config } from "../config/env.js";

const customLevels = {
  levels: {
    error: 0,
    warn: 1,
    info: 2,
    debug: 3,
    trace: 4,
  },
  colors: {
    error: "red",
    warn: "yellow",
    info: "green",
    debug: "blue",
    trace: "magenta",
  },
};

winston.addColors(customLevels.colors);

/**
 * Cria e configura a instância centralizada do logger Winston.
 * O output é estritamente limitado ao stdout/stderr sem retenção local de arquivos
 * (Cloud-Agnostic, 12-factor compliance).
 *
 * @returns {winston.Logger} Logger configurado
 */
export const createLogger = () => {
  return winston.createLogger({
    levels: customLevels.levels,
    level: config.LOG_LEVEL,
    format: winston.format.combine(
      winston.format.timestamp(),
      winston.format.errors({ stack: true }),
      winston.format.json(),
    ),
    transports: [
      new winston.transports.Console({
        // Console transport automaticamente escreve error em stderr, o resto em stdout
        stderrLevels: ["error"],
      }),
    ],
  });
};

/**
 * Utilitário para injetar contexto (requestId, userId, etc.)
 * e logar respeitando o formato JSON definido.
 *
 * @param {winston.Logger} logger Instância principal do logger
 * @param {Object} context Metadados da requisição, ex: { requestId, userId }
 * @returns {Object} Wrapper que provê métodos de log com contexto inserido dinamicamente
 */
export const withContext = (logger, context = {}) => {
  const logWithContext = (level, message, meta = {}) => {
    logger.log(level, message, { ...context, ...meta });
  };

  return {
    error: (msg, meta) => logWithContext("error", msg, meta),
    warn: (msg, meta) => logWithContext("warn", msg, meta),
    info: (msg, meta) => logWithContext("info", msg, meta),
    debug: (msg, meta) => logWithContext("debug", msg, meta),
    trace: (msg, meta) => logWithContext("trace", msg, meta),
  };
};
