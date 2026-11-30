import { randomBytes } from "crypto";
import {
  BaseInteractiveActivityService,
  buildSessionCode,
  ACTIVITY_TTL_SECONDS,
} from "./activity/BaseInteractiveActivityService.js";
import { AppError } from "../errors/AppError.js";
import { RedisActivityRepository } from "./activity/redisActivityRepository.js";

function normalizeProgressPercent(linesCompleted, totalLines, explicitPercent) {
  if (typeof explicitPercent === "number" && Number.isFinite(explicitPercent)) {
    return Math.max(0, Math.min(100, Math.round(explicitPercent)));
  }

  return Math.max(
    0,
    Math.min(100, Math.round((linesCompleted / Math.max(1, totalLines)) * 100)),
  );
}

function buildCodeActivityPayload(payload) {
  const displayTextContent = payload.displayTextContent || payload.sourceCode;
  const typingTextContent = payload.typingTextContent || payload.sourceCode;

  return {
    language: payload.language,
    sourceCode: payload.sourceCode,
    displayTextContent,
    typingTextContent,
    totalLines: payload.totalLines,
    unit: payload.mode === "typing" ? "chars" : "lines",
  };
}

function summarizeStudents(students) {
  const connected = students.filter(
    (student) => student.status !== "offline",
  ).length;
  const completed = students.filter(
    (student) => student.status === "done" || student.progressPercent >= 100,
  ).length;
  const averageProgress = students.length
    ? Math.round(
        students.reduce((sum, student) => sum + student.progressPercent, 0) /
          students.length,
      )
    : 0;

  return {
    connected,
    completed,
    total: students.length,
    averageProgress,
  };
}

export class CodeActivityService extends BaseInteractiveActivityService {
  constructor({ redis, logger, repository = null }) {
    super({ redis, logger, ttlSeconds: ACTIVITY_TTL_SECONDS });
    this.repository =
      repository ||
      new RedisActivityRepository({
        redis,
        namespace: "code-activity",
        ttlSeconds: ACTIVITY_TTL_SECONDS,
      });
    this.liveRepository = new RedisActivityRepository({
      redis,
      namespace: "live-activity",
      ttlSeconds: ACTIVITY_TTL_SECONDS,
    });
  }

  async start(payload) {
    return this.startActivity(payload);
  }

  async end(sessionId, activityId = null) {
    return this.endActivity(sessionId, activityId);
  }

  async startActivity(payload) {
    const now = Date.now();
    const sessionId = payload.sessionId || buildSessionCode();

    await this.assertNoConflictingActivity(sessionId, this.liveRepository);

    const activityId = `code-${now.toString(36)}-${randomBytes(2).toString("hex")}`;
    const activity = {
      id: activityId,
      sessionId,
      sessionCode: sessionId,
      activityType: "code",
      kind: `code.${payload.mode}`,
      title: payload.slideTitle,
      lessonId: payload.lessonId || null,
      slideId: payload.slideId,
      slideTitle: payload.slideTitle,
      language: payload.language,
      sourceCode: payload.sourceCode,
      displayTextContent: payload.displayTextContent || payload.sourceCode,
      typingTextContent: payload.typingTextContent || payload.sourceCode,
      mode: payload.mode,
      totalLines: payload.totalLines,
      payload: buildCodeActivityPayload(payload),
      durationSeconds: payload.durationSeconds,
      maxStudents: payload.maxStudents || 45,
      startedAt: now,
      endsAt: now + payload.durationSeconds * 1000,
      status: "active",
    };

    await this.repository.saveActiveActivity(sessionId, activity);
    await this.repository.saveActivity(sessionId, activityId, activity);
    await this.repository.touchStudentProgress(sessionId, activityId);

    return {
      activity,
      students: [],
      summary: summarizeStudents([]),
    };
  }

  async getProgress(sessionId, activityId = null) {
    const activity = await this.resolveActivity(sessionId, activityId);

    if (!activity) {
      throw AppError.notFound(
        "Atividade de código não encontrada",
        "E_NOT_FOUND",
      );
    }

    const students = (
      await this.repository.listStudentProgress(sessionId, activity.id)
    ).sort((first, second) =>
      first.studentName.localeCompare(second.studentName),
    );

    return {
      activity,
      students,
      summary: summarizeStudents(students),
    };
  }

  async reportProgress(sessionId, payload) {
    const activity = await this.resolveActivity(sessionId, payload.activityId);

    if (!activity || activity.status !== "active") {
      throw AppError.notFound(
        "Atividade de código ativa não encontrada",
        "E_NOT_FOUND",
      );
    }

    const currentStudents = await this.repository.listStudentProgress(
      sessionId,
      activity.id,
    );

    const studentName = await this.resolveStudentName({
      sessionId,
      studentId: payload.studentId,
      studentName: payload.studentName,
      currentAnswers: currentStudents,
    });

    const existingStudent = currentStudents.find(
      (student) => student.studentId === payload.studentId,
    );
    const isExpired =
      Number.isFinite(activity.endsAt) && Date.now() > activity.endsAt;
    const acceptsTimeoutFreeze =
      isExpired &&
      payload.status === "offline" &&
      existingStudent?.status !== "offline" &&
      existingStudent?.status !== "done";
    const shouldIgnoreIncomingProgress = isExpired && !acceptsTimeoutFreeze;
    const totalUnits = Math.max(1, payload.totalUnits || payload.totalLines);
    const requestedCompletedUnits = Math.max(
      0,
      Math.min(payload.completedUnits ?? payload.linesCompleted, totalUnits),
    );
    const requestedLinesCompleted = Math.max(
      0,
      Math.min(payload.linesCompleted, payload.totalLines),
    );
    const completedUnits = shouldIgnoreIncomingProgress
      ? Math.max(
          0,
          Math.min(
            existingStudent?.completedUnits ??
              existingStudent?.linesCompleted ??
              0,
            totalUnits,
          ),
        )
      : requestedCompletedUnits;
    const linesCompleted = shouldIgnoreIncomingProgress
      ? Math.max(
          0,
          Math.min(existingStudent?.linesCompleted ?? 0, payload.totalLines),
        )
      : requestedLinesCompleted;
    const explicitProgressPercent = shouldIgnoreIncomingProgress
      ? existingStudent?.progressPercent
      : payload.progressPercent;
    const progressPercent = normalizeProgressPercent(
      completedUnits,
      totalUnits,
      explicitProgressPercent,
    );
    const tabCount = Math.max(
      0,
      payload.tabCount ?? existingStudent?.tabCount ?? 0,
    );
    const status =
      progressPercent >= 100 ? "done" : isExpired ? "offline" : payload.status;
    const progress = {
      studentId: payload.studentId,
      studentName,
      linesCompleted,
      totalLines: payload.totalLines,
      completedUnits,
      totalUnits,
      unit:
        payload.unit ||
        activity.payload?.unit ||
        (activity.mode === "typing" ? "chars" : "lines"),
      tabCount,
      progressPercent,
      status,
      updatedAt: Date.now(),
      isOnline: status !== "offline",
    };

    const maxStudents = activity.maxStudents || 45;
    if (!existingStudent && currentStudents.length >= maxStudents) {
      // Sala cheia: aceita como espectador silencioso, sem contar na atividade.
      return this.getProgress(sessionId, activity.id);
    }

    await this.repository.saveStudentProgress(
      sessionId,
      activity.id,
      payload.studentId,
      progress,
    );

    return this.getProgress(sessionId, activity.id);
  }

  async endActivity(sessionId, activityId = null) {
    const activity = await this.resolveActivity(sessionId, activityId);

    if (!activity) {
      throw AppError.notFound(
        "Atividade de código não encontrada",
        "E_NOT_FOUND",
      );
    }

    const endedActivity = {
      ...activity,
      status: "ended",
      endedAt: Date.now(),
    };

    await this.repository.saveActivity(sessionId, activity.id, endedActivity);
    await this.repository.deleteActiveActivity(sessionId);

    const progress = await this.getProgress(sessionId, activity.id);
    return {
      ...progress,
      activity: endedActivity,
    };
  }

  async resolveActivity(sessionId, activityId = null) {
    if (activityId) {
      return this.repository.getActivity(sessionId, activityId);
    }

    return this.repository.getActiveActivity(sessionId);
  }
}
