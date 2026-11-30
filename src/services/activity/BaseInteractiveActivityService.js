import { randomBytes } from "crypto";
import { pickAnimalName } from "../../lib/animalNames.js";
import { AppError } from "../../errors/AppError.js";

export const ACTIVITY_TTL_SECONDS = 14400;

/**
 * Builds a human-friendly session code in format 'XXXX-XXXX'.
 */
export function buildSessionCode() {
  const rawCode = randomBytes(4).toString("hex").toUpperCase();
  return `${rawCode.slice(0, 4)}-${rawCode.slice(4)}`;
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
