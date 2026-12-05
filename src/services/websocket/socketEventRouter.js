import {
  studentAnswerSchema,
  teacherBroadcastSchema,
  NextSlideSchema,
} from "../../schemas/socket.js";
import { isSessionPaused } from "../liveSessionService.js";
import { registerCodeDraftEvents } from "./codeDraftEvents.js";

const MAX_PROFESSOR_NAME_LENGTH = 64;
const ANSWERS_LIST_MAX_LENGTH = 500;
const SESSION_OPS_WINDOW_SECONDS = 60;
const SESSION_OPS_MAX = 2000;

/**
 * Checks session infrastructure ceiling across all events.
 */
export async function withinSessionInfraCeiling(redisClient, sessionId) {
  const key = `session-ops:${sessionId}`;
  const count = await redisClient.incr(key);
  if (count === 1) {
    await redisClient.expire(key, SESSION_OPS_WINDOW_SECONDS);
  }
  return count <= SESSION_OPS_MAX;
}

/**
 * Records violation in abuse list, flags identity and IP if threshold reached, and disconnects.
 */
export async function handleRateLimitViolation({
  socket,
  jti,
  ip,
  reason,
  abuseListService,
  tokenService,
  logger,
}) {
  const identityKey = jti ? `jti:${jti}` : null;
  const ipKey = ip ? `ip:${ip}` : null;

  const results = await Promise.all([
    identityKey ? abuseListService.recordViolation(identityKey, reason) : null,
    ipKey ? abuseListService.recordViolation(ipKey, reason) : null,
  ]);
  const flaggedNow = results.some(Boolean);

  if (flaggedNow) {
    logger.warn("Identidade marcada na lista de abuso", {
      identityKey,
      ipKey,
      reason,
    });

    await Promise.all([
      identityKey ? abuseListService.flag(identityKey, reason) : null,
      ipKey ? abuseListService.flag(ipKey, reason) : null,
    ]);
    if (jti) {
      await tokenService.revokeToken(jti, "system", "abuse threshold");
    }
    socket.disconnect(true);
  }
}

/**
 * Registers student and teacher event listeners on a connected socket.
 */
export function registerSocketEvents({
  socket,
  io,
  redisClient,
  logger,
  tokenService,
  abuseListService,
  presenceManager,
  emitToRoom,
  limiters,
}) {
  const { user, tokenJti, ip } = socket.data;
  const { sessionId, role } = user;
  const room = `session:${sessionId}`;
  const abuseIdentityKey = tokenJti ? `jti:${tokenJti}` : `ip:${ip}`;

  const triggerViolation = (reason) =>
    handleRateLimitViolation({
      socket,
      jti: tokenJti,
      ip,
      reason,
      abuseListService,
      tokenService,
      logger,
    });

  // Student specific handlers
  if (role === "student") {
    socket.on("student:answer", async (payload) => {
      try {
        if (!limiters.studentAnswer.isAllowed(abuseIdentityKey)) {
          await triggerViolation("student:answer rate limit exceeded");
          return;
        }

        const validated = studentAnswerSchema.parse(payload);

        if (await isSessionPaused(redisClient, sessionId)) {
          socket.emit("session:paused", {
            success: false,
            error: {
              code: "E_SESSION_PAUSED",
              message:
                "Sessão pausada pelo professor. Aguarde a retomada para enviar.",
            },
          });
          return;
        }

        const liveActiveStr = await redisClient.get(
          `live-activity:session:${sessionId}:active`,
        );
        const liveActive = liveActiveStr ? JSON.parse(liveActiveStr) : null;
        if (
          !liveActive ||
          liveActive.status !== "active" ||
          liveActive.kind !== "open-response.text"
        ) {
          logger.debug(
            "student:answer descartado: nenhuma atividade de resposta aberta ativa",
            { socketId: socket.id, sessionId },
          );
          return;
        }

        if (!(await withinSessionInfraCeiling(redisClient, sessionId))) {
          return;
        }

        Object.assign(validated, {
          studentId: user.studentKey || tokenJti || socket.id,
        });

        const answersKey = `session:${sessionId}:answers`;
        await redisClient.rPush(answersKey, JSON.stringify(validated));
        await redisClient.lTrim(answersKey, -ANSWERS_LIST_MAX_LENGTH, -1);
        await redisClient.expire(answersKey, 14400);

        emitToRoom(`${room}:teacher`, sessionId, "update", {
          success: true,
          data: {
            event: "student:answer",
            payload: validated,
          },
        });

        logger.debug("Student answer accepted & broadcasted", {
          socketId: socket.id,
          questionId: validated.questionId,
        });
      } catch (err) {
        logger.debug("Invalid student:answer payload, discarding", {
          socketId: socket.id,
          errors: err.errors || err.message,
        });
      }
    });

    socket.on("student:leave", async () => {
      logger.info("Student leaving session", {
        socketId: socket.id,
        sessionId,
      });
      socket.leave(room);

      if (tokenJti) {
        await tokenService.revokeToken(tokenJti, "system", "student left");
      }

      await presenceManager.removePresence({
        socketId: socket.id,
        sessionId,
      });
      socket.disconnect(true);
    });
  }

  // Teacher specific handlers
  if (role === "teacher") {
    socket.on("teacher:next-slide", async (payload) => {
      try {
        if (!limiters.nextSlide.isAllowed(abuseIdentityKey)) {
          await triggerViolation("teacher:next-slide rate limit exceeded");
          return;
        }
        if (!(await withinSessionInfraCeiling(redisClient, sessionId))) {
          return;
        }

        const validated = NextSlideSchema.parse(payload);
        emitToRoom(room, sessionId, "student:slide-updated", {
          success: true,
          data: { slideIndex: validated.slideIndex },
        });
        logger.info("teacher:next-slide", {
          slideIndex: validated.slideIndex,
        });
      } catch (err) {
        logger.error("Invalid teacher:next-slide payload", {
          errors: err.errors || err.message,
        });
      }
    });

    socket.on("teacher:broadcast", async (payload) => {
      try {
        if (!limiters.broadcast.isAllowed(abuseIdentityKey)) {
          await triggerViolation("teacher:broadcast rate limit exceeded");
          return;
        }
        if (!(await withinSessionInfraCeiling(redisClient, sessionId))) {
          return;
        }

        const validated = teacherBroadcastSchema.parse(payload);
        emitToRoom(room, sessionId, "broadcast", {
          success: true,
          data: validated,
        });
      } catch (err) {
        logger.error("Invalid teacher:broadcast payload, disconnecting...", {
          socketId: socket.id,
          errors: err.errors || err.message,
        });
        socket.disconnect(true);
      }
    });

    socket.on("teacher:update-professor-name", async (payload) => {
      try {
        if (!limiters.professorName.isAllowed(abuseIdentityKey)) {
          await triggerViolation(
            "teacher:update-professor-name rate limit exceeded",
          );
          return;
        }
        if (!(await withinSessionInfraCeiling(redisClient, sessionId))) {
          return;
        }

        const { name } = payload;
        if (
          typeof name !== "string" ||
          !name.trim() ||
          name.length > MAX_PROFESSOR_NAME_LENGTH
        ) {
          return;
        }

        const existingMetaStr = await redisClient.get(`session:${sessionId}`);
        if (existingMetaStr) {
          const meta = JSON.parse(existingMetaStr);
          meta.professorName = name;
          await redisClient.setEx(
            `session:${sessionId}`,
            14400,
            JSON.stringify(meta),
          );
        }

        emitToRoom(room, sessionId, "professor:name-updated", {
          success: true,
          data: { professorName: name },
        });
        logger.info("Professor name updated and broadcasted", {
          sessionId,
        });
      } catch (err) {
        logger.error("Failed to update professor name", {
          error: err.message,
        });
      }
    });
  }

  // Rascunho de código: disponível para aluno e professor, mas o handler
  // revalida token/sessão/papel/atividade a cada subscribe.
  registerCodeDraftEvents({
    socket,
    redisClient,
    tokenService,
    logger,
    io,
  });
}
