import { AppError } from "../errors/AppError.js";
import { RedisActivityRepository } from "./activity/redisActivityRepository.js";
import { pickAnimalName } from "../lib/animalNames.js";

const ACTIVITY_TTL_SECONDS = 14400;

/**
 * Service managing student identity, nickname changes, and cross-activity
 * state synchronization across live-activity and code-activity namespaces.
 */
export class StudentSessionService {
  constructor({ redis, logger = null }) {
    this.redis = redis;
    this.logger = logger;
  }

  /**
   * Atribui ao aluno um nome de animal ainda não usado na sessão, sem pedir
   * nenhum dado pessoal. Idempotente: se o aluno já tem nome, devolve o mesmo.
   * O nome só é reservado se `SADD` confirmar que ninguém o pegou antes.
   */
  async assignAnimalName({ sessionId, studentId }) {
    const nameKey = `session:${sessionId}:student:${studentId}:name`;
    const existing = await this.redis.get(nameKey);
    if (existing) return { success: true, name: existing };

    const namesKey = `session:${sessionId}:student-names`;
    let chosen = null;
    for (let attempt = 0; attempt < 5 && !chosen; attempt += 1) {
      const used = await this.redis.sMembers(namesKey);
      const candidate = pickAnimalName(used);
      if ((await this.redis.sAdd(namesKey, candidate)) === 1)
        chosen = candidate;
    }
    chosen ??= pickAnimalName([]);
    await this.redis.expire(namesKey, ACTIVITY_TTL_SECONDS);
    await this.redis.setEx(nameKey, ACTIVITY_TTL_SECONDS, chosen);
    return { success: true, name: chosen };
  }

  /**
   * Renames a student within a session, enforcing a max of 10 renames,
   * updating Redis state in all active activities, and broadcasting real-time progress.
   */
  async renameStudent({
    sessionId,
    studentId,
    name,
    broadcaster,
    activityRegistry,
  }) {
    const trimmed = String(name || "").trim();
    if (!trimmed) {
      throw AppError.badRequest("Nome inválido", "E_VALIDATION");
    }
    if (trimmed.length > 64) {
      throw AppError.badRequest("Nome muito longo", "E_VALIDATION");
    }

    const limitKey = `session:${sessionId}:student:${studentId}:rename-count`;
    const currentCount = parseInt((await this.redis.get(limitKey)) || "0", 10);
    if (currentCount >= 10) {
      throw AppError.badRequest(
        "Limite de 10 alterações de nome atingido.",
        "E_RENAME_LIMIT_EXCEEDED",
      );
    }

    await this.redis.incr(limitKey);
    await this.redis.expire(limitKey, ACTIVITY_TTL_SECONDS);

    const nameKey = `session:${sessionId}:student:${studentId}:name`;
    const namesKey = `session:${sessionId}:student-names`;
    const previous = await this.redis.get(nameKey);
    if (previous && previous !== trimmed)
      await this.redis.sRem(namesKey, previous);
    await this.redis.sAdd(namesKey, trimmed);
    await this.redis.expire(namesKey, ACTIVITY_TTL_SECONDS);
    await this.redis.setEx(nameKey, ACTIVITY_TTL_SECONDS, trimmed);

    // 1. Atualizar live-activity ativa se houver
    const liveRepo = new RedisActivityRepository({
      redis: this.redis,
      namespace: "live-activity",
      ttlSeconds: ACTIVITY_TTL_SECONDS,
    });

    const activeLiveActivity = await liveRepo.getActiveActivity(sessionId);
    if (activeLiveActivity) {
      const studentProgressKey = liveRepo.studentProgressKey(
        sessionId,
        activeLiveActivity.id,
      );
      const progressJson = await this.redis.hGet(studentProgressKey, studentId);

      if (progressJson) {
        const progress = JSON.parse(progressJson);
        progress.studentName = trimmed;
        progress.updatedAt = Date.now();
        await liveRepo.saveStudentProgress(
          sessionId,
          activeLiveActivity.id,
          studentId,
          progress,
        );

        const service = activityRegistry.createService(
          activeLiveActivity.kind,
          { redis: this.redis, logger: this.logger },
        );
        const fullProgress = await service.getProgress(
          sessionId,
          activeLiveActivity.id,
        );

        if (broadcaster) {
          broadcaster.emitActivity(sessionId, "progress", fullProgress);
        }
      }
    }

    // 2. Atualizar code-activity ativa se houver
    const codeRepo = new RedisActivityRepository({
      redis: this.redis,
      namespace: "code-activity",
      ttlSeconds: ACTIVITY_TTL_SECONDS,
    });

    const activeCodeActivity = await codeRepo.getActiveActivity(sessionId);
    if (activeCodeActivity) {
      const studentProgressKey = codeRepo.studentProgressKey(
        sessionId,
        activeCodeActivity.id,
      );
      const progressJson = await this.redis.hGet(studentProgressKey, studentId);

      if (progressJson) {
        const progress = JSON.parse(progressJson);
        progress.studentName = trimmed;
        progress.updatedAt = Date.now();
        await codeRepo.saveStudentProgress(
          sessionId,
          activeCodeActivity.id,
          studentId,
          progress,
        );

        const service = activityRegistry.createService(
          activeCodeActivity.kind,
          { redis: this.redis, logger: this.logger },
        );
        const fullProgress = await service.getProgress(
          sessionId,
          activeCodeActivity.id,
        );

        if (broadcaster) {
          broadcaster.emitActivity(sessionId, "progress", fullProgress);
        }
      }
    }

    return { success: true, name: trimmed };
  }
}

export default StudentSessionService;
