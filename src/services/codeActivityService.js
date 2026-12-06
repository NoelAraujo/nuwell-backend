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

function buildGapSkeleton(sourceCode, gaps = []) {
  const gapSegments = [];
  const gapMeta = [];
  let cursor = 0;

  for (const gap of gaps) {
    gapSegments.push(sourceCode.slice(cursor, gap.start));
    const answer = sourceCode.slice(gap.start, gap.end);
    const lines = answer.split("\n");
    const longestLine = Math.max(...lines.map((line) => line.length));
    gapMeta.push({
      width: Math.max(8, Math.min(48, longestLine + 2)),
      multiline: lines.length > 1,
      lines: Math.min(40, lines.length),
    });
    cursor = gap.end;
  }
  gapSegments.push(sourceCode.slice(cursor));

  return {
    gapSegments,
    gapMeta,
    skeletonCode: gapSegments.join("___"),
  };
}

function buildCodeActivityPayload(payload, gapData = null) {
  const publicSource = gapData ? gapData.skeletonCode : payload.sourceCode;
  const displayTextContent = gapData
    ? gapData.skeletonCode
    : payload.displayTextContent || payload.sourceCode;
  const typingTextContent = gapData
    ? gapData.skeletonCode
    : payload.typingTextContent || payload.sourceCode;

  return {
    language: payload.language,
    sourceCode: publicSource,
    displayTextContent,
    typingTextContent,
    totalLines: payload.totalLines,
    unit:
      payload.mode === "typing"
        ? "chars"
        : payload.mode === "gaps"
          ? "items"
          : "lines",
    ...(gapData
      ? {
          gapSegments: gapData.gapSegments,
          gapMeta: gapData.gapMeta,
          instructions: payload.instructions || undefined,
          allowRun: payload.allowRun !== false,
          allowRetry: payload.allowRetry !== false,
        }
      : {}),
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
    const gapData =
      payload.mode === "gaps"
        ? buildGapSkeleton(payload.sourceCode, payload.gaps || [])
        : null;
    const publicSource = gapData ? gapData.skeletonCode : payload.sourceCode;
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
      sourceCode: publicSource,
      displayTextContent: gapData
        ? gapData.skeletonCode
        : payload.displayTextContent || payload.sourceCode,
      typingTextContent: gapData
        ? gapData.skeletonCode
        : payload.typingTextContent || payload.sourceCode,
      ...(gapData
        ? {
            gapSegments: gapData.gapSegments,
            gapMeta: gapData.gapMeta,
            instructions: payload.instructions || undefined,
            allowRun: payload.allowRun !== false,
            allowRetry: payload.allowRetry !== false,
          }
        : {}),
      mode: payload.mode,
      totalLines: payload.totalLines,
      payload: buildCodeActivityPayload(payload, gapData),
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
