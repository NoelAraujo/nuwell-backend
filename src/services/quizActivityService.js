import { randomBytes } from "crypto";
import {
  BaseInteractiveActivityService,
  buildSessionCode,
  ACTIVITY_TTL_SECONDS,
} from "./activity/BaseInteractiveActivityService.js";
import { AppError } from "../errors/AppError.js";
import { RedisActivityRepository } from "./activity/redisActivityRepository.js";
import {
  buildMultipleChoiceActivity,
  composeMultipleChoiceAnswer,
  listSortedStudents,
  markPresenceUnlessAnswered,
  resolveMultipleChoiceActivity,
  sanitizeMultipleChoiceActivity,
  summarizeMultipleChoiceAnswers,
} from "./activity/multipleChoiceActivity.js";

const NOT_FOUND_MESSAGE = "Quiz ativo nao encontrado";
const KIND = "quiz.multiple-choice";

function resolveCorrectIndex(payload) {
  if (Number.isInteger(payload.correctIndex)) {
    return payload.correctIndex;
  }
  return payload.options.findIndex((option) => option.correct === true);
}

export class QuizActivityService extends BaseInteractiveActivityService {
  constructor({ redis, logger, repository = null, codeRepository = null }) {
    super({ redis, logger, ttlSeconds: ACTIVITY_TTL_SECONDS });
    this.repository =
      repository ||
      new RedisActivityRepository({
        redis,
        namespace: "live-activity",
        ttlSeconds: ACTIVITY_TTL_SECONDS,
      });
    this.codeRepository =
      codeRepository ||
      new RedisActivityRepository({
        redis,
        namespace: "code-activity",
        ttlSeconds: ACTIVITY_TTL_SECONDS,
      });
    // Helpers do `activity/` ligados ao `repository` e ao `kind` desta família
    // — composição, não herança nova. As chamadas abaixo viram uma linha.
    const repo = this.repository;
    this.resolveActivityKind = (sessionId, activityId) =>
      resolveMultipleChoiceActivity(repo, sessionId, activityId, KIND);
    this.listStudentsKind = (sessionId, activityId) =>
      listSortedStudents(repo, sessionId, activityId);
    this.markPresenceKind = (sessionId, activityId, student, now) =>
      markPresenceUnlessAnswered(repo, sessionId, activityId, student, now);
  }

  async start(payload) {
    const now = Date.now();
    const sessionId = payload.sessionId || buildSessionCode();

    await this.assertNoConflictingActivity(
      sessionId,
      this.repository,
      this.codeRepository,
    );

    const correctIndex = resolveCorrectIndex(payload);
    if (correctIndex < 0 || correctIndex >= payload.options.length) {
      throw AppError.badRequest(
        "Quiz precisa de uma alternativa correta",
        "E_VALIDATION",
      );
    }

    const activityId = `quiz-${now.toString(36)}-${randomBytes(2).toString("hex")}`;
    const activityKey = payload.activityKey || payload.slideId;
    const activity = {
      ...buildMultipleChoiceActivity({
        id: activityId,
        sessionId,
        activityType: "quiz",
        kind: KIND,
        payload: { ...payload, activityKey },
        now,
      }),
      correctIndex,
    };

    await this.repository.saveActiveActivity(sessionId, activity);
    await this.repository.saveActivity(sessionId, activityId, activity);
    await this.repository.touchStudentProgress(sessionId, activityId);

    return this.getProgress(sessionId, activityId);
  }

  async getProgress(sessionId, activityId = null) {
    const activity = await this.resolveActivityKind(sessionId, activityId);

    if (!activity) {
      throw AppError.notFound(NOT_FOUND_MESSAGE, "E_NOT_FOUND");
    }

    const students = await this.listStudentsKind(sessionId, activity.id);

    return {
      activity: sanitizeMultipleChoiceActivity(activity, {
        includeCorrectAnswer: activity.status === "ended",
      }),
      students,
      summary: summarizeMultipleChoiceAnswers(activity, students),
    };
  }

  async reportProgress(sessionId, payload) {
    const activity = await this.resolveActivityKind(
      sessionId,
      payload.activityId,
    );

    if (!activity || activity.status !== "active") {
      throw AppError.notFound(NOT_FOUND_MESSAGE, "E_NOT_FOUND");
    }

    const currentAnswers = await this.repository.listStudentProgress(
      sessionId,
      activity.id,
    );
    const existingAnswer = currentAnswers.find(
      (answer) => answer.studentId === payload.studentId,
    );

    const studentName = await this.resolveStudentName({
      sessionId,
      studentId: payload.studentId,
      studentName: payload.studentName,
      currentAnswers,
    });

    const now = Date.now();

    const maxStudents = activity.maxStudents || 45;
    if (!existingAnswer && currentAnswers.length >= maxStudents) {
      // Sala cheia: aceita como espectador silencioso, sem contar na atividade.
      return this.getProgress(sessionId, activity.id);
    }

    if (payload.action === "join") {
      if (existingAnswer?.status === "answered") {
        return this.getProgress(sessionId, activity.id);
      }

      // Presença nunca rebaixa uma resposta, nem a que chegou enquanto este
      // pedido estava em andamento — por isso a checagem é atômica no Redis.
      await this.markPresenceKind(
        sessionId,
        activity.id,
        { studentId: payload.studentId, studentName },
        now,
      );

      return this.getProgress(sessionId, activity.id);
    }

    const optionIndex =
      typeof payload.answerIndex === "number"
        ? payload.answerIndex
        : activity.options.findIndex(
            (option) => option.id === payload.optionId,
          );
    const option = activity.options[optionIndex];

    if (!option) {
      throw AppError.badRequest("Alternativa invalida", "E_VALIDATION");
    }

    const answer = composeMultipleChoiceAnswer({
      studentId: payload.studentId,
      studentName,
      option,
      optionIndex,
      existingAnswer,
      now,
      includeAnswerIndex: true,
    });

    await this.repository.saveStudentProgress(
      sessionId,
      activity.id,
      payload.studentId,
      answer,
    );
    return this.getProgress(sessionId, activity.id);
  }

  async end(sessionId, activityId = null) {
    const activity = await this.resolveActivityKind(sessionId, activityId);

    if (!activity) {
      throw AppError.notFound(NOT_FOUND_MESSAGE, "E_NOT_FOUND");
    }

    const endedActivity = {
      ...activity,
      status: "ended",
      endedAt: Date.now(),
    };

    await this.repository.saveActivity(sessionId, activity.id, endedActivity);
    await this.repository.deleteActiveActivity(sessionId);

    return this.getProgress(sessionId, activity.id);
  }

  resolveActivity(sessionId, activityId = null) {
    return this.resolveActivityKind(sessionId, activityId);
  }
}
