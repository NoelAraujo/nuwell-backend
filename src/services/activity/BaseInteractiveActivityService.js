import { randomBytes } from "crypto";
import { pickAnimalName } from "../../lib/animalNames.js";
import { AppError } from "../../errors/AppError.js";

export const ACTIVITY_TTL_SECONDS = 14400;

/**
 * Gera o código de sessão de 8 caracteres hexadecimais (ex.: 'A3F9B21C'), o mesmo tamanho que o
 * frontend gera. A separação 'XXXX-XXXX' é só de exibição; o código guardado não tem hífen.
 */
export function buildSessionCode() {
  return randomBytes(4).toString("hex").toUpperCase();
}

/**
 * Base class for interactive real-time activities (Quiz, Poll, OpenResponse, Code).
 * Encapsulates nickname assignment/caching, conflict assertion, and session code generation.
 */
export class BaseInteractiveActivityService {
  constructor({ redis, logger, ttlSeconds = ACTIVITY_TTL_SECONDS }) {
    this.redis = redis;
    this.logger = logger;
    this.ttlSeconds = ttlSeconds;
  }

  /**
   * Asserts that no conflicting activity is currently active across the given repositories.
   */
  async assertNoConflictingActivity(sessionId, ...repositories) {
    for (const repository of repositories) {
      if (!repository || typeof repository.getActiveActivity !== "function") {
        continue;
      }
      const existing = await repository.getActiveActivity(sessionId);
      if (existing?.status === "active") {
        throw AppError.conflict("Ja existe uma atividade ativa nesta sessao");
      }
    }
  }

  /**
   * Resolves existing animal nickname for student, or assigns a unique one and caches in Redis.
   */
  async resolveStudentName({
    sessionId,
    studentId,
    studentName = null,
    currentAnswers = [],
  }) {
    const existing = currentAnswers.find(
      (answer) => answer.studentId === studentId,
    );
    if (existing?.studentName) {
      return existing.studentName;
    }

    const nameKey = `session:${sessionId}:student:${studentId}:name`;
    const storedName = await this.redis.get(nameKey);
    if (storedName) {
      return storedName;
    }

    const usedNames = currentAnswers
      .filter((answer) => answer.studentId !== studentId)
      .map((answer) => answer.studentName);

    const generatedName = pickAnimalName(usedNames, studentName);
    await this.redis.setEx(nameKey, this.ttlSeconds, generatedName);
    return generatedName;
  }
}
