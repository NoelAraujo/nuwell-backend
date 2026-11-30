import { getCoalescerForIo } from "../activity/progressCoalescer.js";

const ACTIVITY_TTL_SECONDS = 14400;

/**
 * Quanto esperar pela volta do professor antes de encerrar as atividades.
 *
 * Era 2 s, e uma queda curta — aba em segundo plano, wifi oscilando, o proxy
 * do Railway derrubando o websocket — encerrava o quiz recém-aberto sem aviso
 * (medido: queda de 2,6 s → atividade encerrada). A reconexão do cliente leva
 * até 5 s entre tentativas, e navegadores estrangulam timers de abas ocultas
 * para ~1/min; 60 s cobre os dois. Deixar a atividade aberta um minuto a mais
 * quando o professor saiu de verdade não prejudica ninguém.
 */
export const TEACHER_RECONNECT_GRACE_MS = 60_000;

/**
 * Handles automatic teardown and status updates of active activities
 * when teacher leaves the session.
 */
export class ActivityLifecycleHandler {
  constructor({
    redisClient,
    presenceManager,
    logger,
    reconnectGraceMs = process.env.NODE_ENV === "test"
      ? 0
      : TEACHER_RECONNECT_GRACE_MS,
  }) {
    this.redisClient = redisClient;
    this.presenceManager = presenceManager;
    this.logger = logger;
    this.reconnectGraceMs = reconnectGraceMs;
  }

  lastTeacherDisconnectKey(sessionId) {
    return `session:${sessionId}:teacher-last-disconnect`;
  }

  /**
   * Schedules a check after teacher disconnect. If no teacher remains, auto-ends all active activities.
   *
   * Cada queda agenda o próprio timer, então só a queda MAIS RECENTE decide:
   * sem isso, cair, voltar e cair de novo perto do fim da janela deixava o
   * timer da primeira queda encerrar tudo com o professor fora só há segundos.
   */
  scheduleTeacherDisconnectCleanup({ sessionId, io, room }) {
    const delay = this.reconnectGraceMs;
    const disconnectedAt = Date.now();
    const lastDisconnectKey = this.lastTeacherDisconnectKey(sessionId);
    const recorded = Promise.resolve(
      this.redisClient.setEx(
        lastDisconnectKey,
        ACTIVITY_TTL_SECONDS,
        String(disconnectedAt),
      ),
    ).catch((err) => {
      this.logger.error("Failed to record teacher disconnect time", err);
    });

    setTimeout(async () => {
      try {
        await recorded;
        const hasTeacher =
          await this.presenceManager.hasActiveTeacher(sessionId);
        const latestDisconnectAt = Number(
          await this.redisClient.get(lastDisconnectKey),
        );
        const supersededByLaterDisconnect =
          Number.isFinite(latestDisconnectAt) &&
          latestDisconnectAt > disconnectedAt;
        this.logger.info("[live-debug] cleanup pós-queda do professor", {
          sessionId,
          delayMs: delay,
          hasTeacher,
          supersededByLaterDisconnect,
          decision:
            hasTeacher || supersededByLaterDisconnect
              ? "mantém atividades"
              : "encerra atividades",
        });
        if (hasTeacher || supersededByLaterDisconnect) {
          return;
        }

        this.logger.info(
          `No active teacher presence found for session ${sessionId}. Cleaning up active activities.`,
        );

        await this.autoEndLiveActivity(sessionId, io, room);
        await this.autoEndCodeActivity(sessionId, io, room);
      } catch (err) {
        this.logger.error(
          "Error auto-ending activities on teacher disconnect",
          err,
        );
      }
    }, delay);
  }

  async autoEndLiveActivity(sessionId, io, room) {
    const liveActiveKey = `live-activity:session:${sessionId}:active`;
    const liveActiveStr = await this.redisClient.get(liveActiveKey);
    if (!liveActiveStr) return;

    try {
      const activity = JSON.parse(liveActiveStr);
      if (activity && activity.status === "active") {
        this.logger.warn("[live-debug] atividade encerrada AUTOMATICAMENTE", {
          sessionId,
          activityId: activity.id,
          kind: activity.kind,
          ageMs: Date.now() - activity.startedAt,
        });
        activity.status = "ended";
        activity.endedAt = Date.now();
        const activityHistoryKey = `live-activity:session:${sessionId}:activity:${activity.id}`;
        await this.redisClient.setEx(
          activityHistoryKey,
          ACTIVITY_TTL_SECONDS,
          JSON.stringify(activity),
        );
        await this.redisClient.del(liveActiveKey);

        const eventPrefix =
          activity.activityType === "quiz"
            ? "quiz"
            : activity.activityType === "pool"
              ? "pool"
              : "open-response";

        getCoalescerForIo(io)?.cancelSession(sessionId);
        io.to(room).emit("update", {
          success: true,
          data: {
            event: `${eventPrefix}:ended`,
            payload: {
              activity,
            },
          },
        });
        this.logger.info(
          `Live activity ${activity.id} automatically ended due to teacher disconnect.`,
        );
      }
    } catch (err) {
      this.logger.error(
        "Failed to auto-end live activity on teacher disconnect",
        err,
      );
    }
  }

  async autoEndCodeActivity(sessionId, io, room) {
    const codeActiveKey = `code-activity:session:${sessionId}:active`;
    const codeActiveStr = await this.redisClient.get(codeActiveKey);
    if (!codeActiveStr) return;

    try {
      const activity = JSON.parse(codeActiveStr);
      if (activity && activity.status === "active") {
        activity.status = "ended";
        activity.endedAt = Date.now();
        const activityHistoryKey = `code-activity:session:${sessionId}:activity:${activity.id}`;
        await this.redisClient.setEx(
          activityHistoryKey,
          ACTIVITY_TTL_SECONDS,
          JSON.stringify(activity),
        );
        await this.redisClient.del(codeActiveKey);

        getCoalescerForIo(io)?.cancelSession(sessionId);
        io.to(room).emit("update", {
          success: true,
          data: {
            event: "code-activity:ended",
            payload: {
              activity,
            },
          },
        });
        this.logger.info(
          `Code activity ${activity.id} automatically ended due to teacher disconnect.`,
        );
      }
    } catch (err) {
      this.logger.error(
        "Failed to auto-end code activity on teacher disconnect",
        err,
      );
    }
  }
}

export default ActivityLifecycleHandler;
