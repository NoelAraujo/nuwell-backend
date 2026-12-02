import { randomBytes, randomUUID } from "crypto";
import {
  BaseInteractiveActivityService,
  buildSessionCode,
  ACTIVITY_TTL_SECONDS,
} from "./activity/BaseInteractiveActivityService.js";
import { AppError } from "../errors/AppError.js";
import { RedisActivityRepository } from "./activity/redisActivityRepository.js";

const INLINE_PROMPT_HTML_LIMIT = 8192;
const TYPING_WINDOW_MS = 3500;

function imageKey(namespace, sessionId, activityId, contentKey) {
  return `${namespace}:session:${sessionId}:activity:${activityId}:image:${contentKey}`;
}

function promptHtmlKey(namespace, sessionId, activityId) {
  return `${namespace}:session:${sessionId}:activity:${activityId}:prompt-html`;
}

function parseJson(value, fallback = null) {
  if (!value) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function sanitizeActivity(activity) {
  return {
    id: activity.id,
    sessionId: activity.sessionId,
    sessionCode: activity.sessionCode,
    activityType: "open-response",
    kind: "open-response.text",
    title: activity.title,
    payload: {
      activityKey: activity.activityKey,
      prompt: activity.prompt,
      ...(activity.promptHtml ? { promptHtml: activity.promptHtml } : {}),
      ...(activity.promptHtmlUrl
        ? { promptHtmlUrl: activity.promptHtmlUrl }
        : {}),
      maxLength: activity.maxLength,
      allowImage: activity.allowImage,
      allowText: activity.allowText !== false,
    },
    lessonId: activity.lessonId || null,
    slideId: activity.slideId,
    slideTitle: activity.slideTitle,
    activityKey: activity.activityKey,
    durationSeconds: activity.durationSeconds,
    maxStudents: activity.maxStudents,
    startedAt: activity.startedAt,
    endsAt: activity.endsAt,
    status: activity.status,
    ...(activity.endedAt ? { endedAt: activity.endedAt } : {}),
  };
}

function summarizeResponses(entries) {
  const submitted = entries.filter((entry) => entry.status === "submitted");
  const typing = entries.filter((entry) => entry.isTyping);

  return {
    totalResponses: submitted.length,
    typingStudents: typing.length,
    // Todo aluno que entrou na atividade conta como conectado, mesmo parado:
    // é esse denominador que o monitor do professor mostra.
    connectedStudents: entries.length,
    totalStudents: entries.length,
  };
}

export class OpenResponseActivityService extends BaseInteractiveActivityService {
  constructor({
    redis,
    logger,
    repository = null,
    codeRepository = null,
    namespace = "live-activity",
  }) {
    super({ redis, logger, ttlSeconds: ACTIVITY_TTL_SECONDS });
    this.namespace = namespace;
    this.repository =
      repository ||
      new RedisActivityRepository({
        redis,
        namespace,
        ttlSeconds: ACTIVITY_TTL_SECONDS,
      });
    this.codeRepository =
      codeRepository ||
      new RedisActivityRepository({
        redis,
        namespace: "code-activity",
        ttlSeconds: ACTIVITY_TTL_SECONDS,
      });
  }

  async start(payload) {
    const now = Date.now();
    const sessionId = payload.sessionId || buildSessionCode();

    await this.assertNoConflictingActivity(
      sessionId,
      this.repository,
      this.codeRepository,
    );

    const activityId = `open-${now.toString(36)}-${randomBytes(2).toString("hex")}`;
    const activityKey = payload.activityKey || payload.slideId;
    const promptHtml = String(payload.promptHtml || "").trim();
    const shouldInlinePromptHtml =
      promptHtml && promptHtml.length <= INLINE_PROMPT_HTML_LIMIT;
    const promptHtmlUrl =
      promptHtml && !shouldInlinePromptHtml
        ? `/api/live-activity/${encodeURIComponent(sessionId)}/open-response/${encodeURIComponent(activityId)}/prompt-html`
        : undefined;
    const activity = {
      id: activityId,
      sessionId,
      sessionCode: sessionId,
      activityType: "open-response",
      kind: "open-response.text",
      title: payload.slideTitle,
      lessonId: payload.lessonId || null,
      slideId: payload.slideId,
      slideTitle: payload.slideTitle,
      activityKey,
      prompt: payload.prompt,
      promptHtml: shouldInlinePromptHtml ? promptHtml : "",
      promptHtmlUrl,
      maxLength: payload.maxLength,
      allowImage: payload.allowImage,
      allowText: payload.allowText !== false,
      durationSeconds: payload.durationSeconds,
      maxStudents: payload.maxStudents || 45,
      startedAt: now,
      endsAt: now + payload.durationSeconds * 1000,
      status: "active",
    };

    await this.repository.saveActiveActivity(sessionId, activity);
    await this.repository.saveActivity(sessionId, activityId, activity);
    await this.repository.touchStudentProgress(sessionId, activityId);

    if (promptHtml && !shouldInlinePromptHtml) {
      await this.redis.setEx(
        promptHtmlKey(this.namespace, sessionId, activityId),
        ACTIVITY_TTL_SECONDS,
        promptHtml,
      );
    }

    return this.getProgress(sessionId, activityId);
  }

  async getProgress(sessionId, activityId = null) {
    const activity = await this.resolveActivity(sessionId, activityId);

    if (!activity) {
      throw AppError.notFound(
        "Resposta aberta ativa nao encontrada",
        "E_NOT_FOUND",
      );
    }

    const now = Date.now();
    // O aluno permanece na lista enquanto a atividade viver. Só o rótulo
    // "digitando" é efêmero: passada a janela, ele volta a ser "connected"
    // em vez de sumir do monitor.
    const entries = (
      await this.repository.listStudentProgress(sessionId, activity.id)
    )
      .map((entry) => {
        const isTyping =
          entry.status === "typing" &&
          now - entry.updatedAt <= TYPING_WINDOW_MS;

        if (entry.status === "typing" && !isTyping) {
          return { ...entry, status: "connected", isTyping: false };
        }

        return { ...entry, isTyping };
      })
      .sort((first, second) => second.updatedAt - first.updatedAt);

    return {
      activity: sanitizeActivity(activity),
      responses: entries,
      summary: summarizeResponses(entries),
    };
  }

  async reportProgress(sessionId, payload) {
    const activity = await this.resolveActivity(sessionId, payload.activityId);

    if (!activity || activity.status !== "active") {
      throw AppError.notFound(
        "Resposta aberta ativa nao encontrada",
        "E_NOT_FOUND",
      );
    }

    const currentEntries = await this.repository.listStudentProgress(
      sessionId,
      activity.id,
    );

    const studentName = await this.resolveStudentName({
      sessionId,
      studentId: payload.studentId,
      studentName: payload.studentName,
      currentAnswers: currentEntries,
    });

    const existingEntry = currentEntries.find(
      (entry) => entry.studentId === payload.studentId,
    );
    const now = Date.now();

    const maxStudents = activity.maxStudents || 45;
    if (!existingEntry && currentEntries.length >= maxStudents) {
      // Sala cheia: aceita como espectador silencioso, sem contar na atividade.
      return this.getProgress(sessionId, activity.id);
    }

    if (payload.action === "join") {
      // Presença é só um piso: nunca rebaixa quem já digitava ou respondeu.
      if (existingEntry) {
        return this.getProgress(sessionId, activity.id);
      }

      await this.repository.saveStudentProgressUnlessStatus(
        sessionId,
        activity.id,
        payload.studentId,
        {
          studentId: payload.studentId,
          studentName,
          text: "",
          status: "connected",
          updatedAt: now,
          isTyping: false,
        },
        ["connected", "typing", "submitted"],
      );
      return this.getProgress(sessionId, activity.id);
    }

    if (payload.action === "typing") {
      if (existingEntry?.status === "submitted") {
        return this.getProgress(sessionId, activity.id);
      }

      // Um aviso de digitação atrasado não pode desfazer o envio.
      await this.repository.saveStudentProgressUnlessStatus(
        sessionId,
        activity.id,
        payload.studentId,
        {
          studentId: payload.studentId,
          studentName,
          text: "",
          status: "typing",
          updatedAt: now,
          isTyping: true,
        },
        ["submitted"],
      );
      return this.getProgress(sessionId, activity.id);
    }

    const text =
      activity.allowText === false
        ? ""
        : String(payload.text || "")
            .trim()
            .slice(0, activity.maxLength);
    const image = payload.imageContentKey
      ? await this.resolveImageMetadata(
          sessionId,
          activity.id,
          payload.studentId,
          payload.imageContentKey,
        )
      : undefined;

    if (!text && !image) {
      throw AppError.badRequest("Resposta vazia", "E_VALIDATION");
    }

    const entry = {
      studentId: payload.studentId,
      studentName,
      text,
      ...(image ? { image } : {}),
      status: "submitted",
      submittedAt: now,
      updatedAt: now,
      isTyping: false,
    };

    await this.repository.saveStudentProgress(
      sessionId,
      activity.id,
      payload.studentId,
      entry,
    );
    return this.getProgress(sessionId, activity.id);
  }

  async end(sessionId, activityId = null) {
    const activity = await this.resolveActivity(sessionId, activityId);

    if (!activity) {
      throw AppError.notFound(
        "Resposta aberta ativa nao encontrada",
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

    return this.getProgress(sessionId, activity.id);
  }

  async saveImage({
    sessionId,
    activityId,
    studentId,
    fileName,
    mimeType,
    sizeBytes,
    buffer,
  }) {
    const activity = await this.resolveActivity(sessionId, activityId);

    if (!activity || activity.status !== "active") {
      throw AppError.notFound(
        "Resposta aberta ativa nao encontrada",
        "E_NOT_FOUND",
      );
    }

    if (!activity.allowImage) {
      throw AppError.badRequest(
        "Esta atividade nao aceita imagem",
        "E_VALIDATION",
      );
    }

    const contentKey = randomUUID();
    const metadata = {
      contentKey,
      sessionId,
      activityId: activity.id,
      studentId,
      fileName,
      mimeType,
      sizeBytes,
      url: `/api/live-activity/${encodeURIComponent(sessionId)}/open-response/${encodeURIComponent(activity.id)}/image/${encodeURIComponent(contentKey)}`,
      data: Buffer.from(buffer).toString("base64"),
    };

    await this.redis.setEx(
      imageKey(this.namespace, sessionId, activity.id, contentKey),
      ACTIVITY_TTL_SECONDS,
      JSON.stringify(metadata),
    );
    const publicMetadata = { ...metadata };
    delete publicMetadata.data;
    return publicMetadata;
  }

  async getImage(sessionId, activityId, contentKey) {
    return parseJson(
      await this.redis.get(
        imageKey(this.namespace, sessionId, activityId, contentKey),
      ),
    );
  }

  async getPromptHtml(sessionId, activityId) {
    return this.redis.get(promptHtmlKey(this.namespace, sessionId, activityId));
  }

  async resolveImageMetadata(sessionId, activityId, studentId, contentKey) {
    const image = parseJson(
      await this.redis.get(
        imageKey(this.namespace, sessionId, activityId, contentKey),
      ),
    );

    if (!image || image.studentId !== studentId) {
      throw AppError.badRequest("Imagem invalida ou expirada", "E_VALIDATION");
    }

    const publicMetadata = { ...image };
    delete publicMetadata.data;
    return publicMetadata;
  }

  async resolveActivity(sessionId, activityId = null) {
    if (activityId) {
      const activity = await this.repository.getActivity(sessionId, activityId);
      return activity?.kind === "open-response.text" ? activity : null;
    }

    const activeActivity = await this.repository.getActiveActivity(sessionId);
    return activeActivity?.kind === "open-response.text"
      ? activeActivity
      : null;
  }
}
