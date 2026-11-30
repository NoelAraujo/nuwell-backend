const DEFAULT_ACTIVITY_TTL_SECONDS = 14400;

function parseJson(value, fallback = null) {
  if (!value) return fallback;

  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

export class RedisActivityRepository {
  constructor({
    redis,
    namespace = "activity",
    ttlSeconds = DEFAULT_ACTIVITY_TTL_SECONDS,
  }) {
    this.redis = redis;
    this.namespace = namespace;
    this.ttlSeconds = ttlSeconds;
  }

  activeActivityKey(sessionId) {
    return `${this.namespace}:session:${sessionId}:active`;
  }

  activityKey(sessionId, activityId) {
    return `${this.namespace}:session:${sessionId}:activity:${activityId}`;
  }

  studentProgressKey(sessionId, activityId) {
    return `${this.namespace}:session:${sessionId}:activity:${activityId}:students`;
  }

  async saveActiveActivity(sessionId, activity) {
    await this.redis.setEx(
      this.activeActivityKey(sessionId),
      this.ttlSeconds,
      JSON.stringify(activity),
    );
  }

  async saveActivity(sessionId, activityId, activity) {
    await this.redis.setEx(
      this.activityKey(sessionId, activityId),
      this.ttlSeconds,
      JSON.stringify(activity),
    );
  }

  async getActiveActivity(sessionId) {
    return parseJson(await this.redis.get(this.activeActivityKey(sessionId)));
  }

  async getActivity(sessionId, activityId) {
    return parseJson(
      await this.redis.get(this.activityKey(sessionId, activityId)),
    );
  }

  async deleteActiveActivity(sessionId) {
    return this.redis.del(this.activeActivityKey(sessionId));
  }

  async touchStudentProgress(sessionId, activityId) {
    return this.redis.expire(
      this.studentProgressKey(sessionId, activityId),
      this.ttlSeconds,
    );
  }

  async listStudentProgress(sessionId, activityId) {
    const rawStudents = await this.redis.hVals(
      this.studentProgressKey(sessionId, activityId),
    );
    return rawStudents.map((value) => parseJson(value)).filter(Boolean);
  }

  async saveStudentProgress(sessionId, activityId, studentId, progress) {
    const progressKey = this.studentProgressKey(sessionId, activityId);
    await this.redis.hSet(progressKey, studentId, JSON.stringify(progress));
    await this.redis.expire(progressKey, this.ttlSeconds);
  }

  /**
   * Grava o progresso do aluno, a menos que o registro atual já esteja num dos
   * `protectedStatuses` — checagem e gravação num único passo no Redis.
   *
   * Existe para as gravações "de piso" (`join`, `typing`). Os serviços também
   * checam o status antes, mas numa leitura feita no começo do pedido: um
   * `join` que viajava junto com a resposta lia o aluno ainda sem resposta e
   * gravava `connected` por cima dela (medido: 1 de 6 respostas perdida).
   *
   * @returns {Promise<boolean>} `true` se gravou; `false` se o status protegia
   */
  async saveStudentProgressUnlessStatus(
    sessionId,
    activityId,
    studentId,
    progress,
    protectedStatuses,
  ) {
    const progressKey = this.studentProgressKey(sessionId, activityId);
    const written = await this.redis.eval(SAVE_UNLESS_STATUS_SCRIPT, {
      keys: [progressKey],
      arguments: [
        studentId,
        JSON.stringify(progress),
        String(this.ttlSeconds),
        ...protectedStatuses,
      ],
    });
    return Number(written) === 1;
  }
}

/**
 * KEYS[1] hash de progresso; ARGV[1] aluno; ARGV[2] JSON novo; ARGV[3] TTL;
 * ARGV[4..] status que não podem ser sobrescritos.
 */
const SAVE_UNLESS_STATUS_SCRIPT = `
local current = redis.call('HGET', KEYS[1], ARGV[1])
if current then
  local ok, parsed = pcall(cjson.decode, current)
  if ok and type(parsed) == 'table' then
    for i = 4, #ARGV do
      if parsed['status'] == ARGV[i] then
        return 0
      end
    end
  end
end
redis.call('HSET', KEYS[1], ARGV[1], ARGV[2])
redis.call('EXPIRE', KEYS[1], tonumber(ARGV[3]))
return 1
`;
