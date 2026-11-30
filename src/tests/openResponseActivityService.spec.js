import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { OpenResponseActivityService } from "../services/openResponseActivityService.js";
import { saveUnlessStatusInMap } from "./fixtures/studentProgressFloor.js";

function createMockRepository() {
  const store = new Map();
  const activeStore = new Map();
  const activityStore = new Map();

  return {
    getActiveActivity: vi.fn(
      async (sessionId) => activeStore.get(sessionId) || null,
    ),
    saveActiveActivity: vi.fn(async (sessionId, activity) => {
      activeStore.set(sessionId, activity);
      activityStore.set(activity.id, activity);
    }),
    saveActivity: vi.fn(async (_sessionId, activityId, activity) => {
      activityStore.set(activityId, activity);
    }),
    getActivity: vi.fn(
      async (_sessionId, activityId) => activityStore.get(activityId) || null,
    ),
    deleteActiveActivity: vi.fn(async (sessionId) => {
      activeStore.delete(sessionId);
    }),
    touchStudentProgress: vi.fn(async () => {}),
    listStudentProgress: vi.fn(async (sessionId, activityId) => {
      const results = [];
      for (const [key, value] of store) {
        if (key.startsWith(`${sessionId}:${activityId}:`)) results.push(value);
      }
      return results;
    }),
    saveStudentProgress: vi.fn(
      async (sessionId, activityId, studentId, data) => {
        store.set(`${sessionId}:${activityId}:${studentId}`, data);
        return data;
      },
    ),
    saveStudentProgressUnlessStatus: vi.fn(
      async (sessionId, activityId, studentId, data, protectedStatuses) =>
        saveUnlessStatusInMap(
          store,
          `${sessionId}:${activityId}:${studentId}`,
          data,
          protectedStatuses,
        ),
    ),
  };
}

function createService(repository) {
  return new OpenResponseActivityService({
    redis: { setEx: vi.fn(async () => {}), get: vi.fn(async () => null) },
    logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
    repository,
  });
}

const startPayload = {
  sessionId: "SESS-1",
  slideId: "slide-1",
  slideTitle: "Tracao axial",
  prompt: "Explique o diagrama de corpo livre.",
  maxLength: 500,
  allowImage: true,
  durationSeconds: 600,
  maxStudents: 45,
};

describe("OpenResponseActivityService presence", () => {
  let repository;
  let service;
  let activityId;

  beforeEach(async () => {
    repository = createMockRepository();
    service = createService(repository);
    const progress = await service.start(startPayload);
    activityId = progress.activity.id;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("conta o aluno que so entrou, sem ter digitado nada", async () => {
    const progress = await service.reportProgress("SESS-1", {
      activityId,
      studentId: "a1",
      studentName: "Nautilo",
      action: "join",
    });

    expect(progress.summary).toMatchObject({
      totalResponses: 0,
      typingStudents: 0,
      connectedStudents: 1,
      totalStudents: 1,
    });
    expect(progress.responses).toHaveLength(1);
    expect(progress.responses[0]).toMatchObject({
      studentId: "a1",
      status: "connected",
    });
  });

  it("mantem o aluno conectado depois da janela de digitacao expirar", async () => {
    await service.reportProgress("SESS-1", {
      activityId,
      studentId: "a1",
      studentName: "Nautilo",
      action: "typing",
      text: "come",
    });

    const typing = await service.getProgress("SESS-1", activityId);
    expect(typing.summary.typingStudents).toBe(1);

    // 3.5s é a janela de "digitando"; o aluno não pode sumir do monitor depois dela.
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 10_000);

    const later = await service.getProgress("SESS-1", activityId);
    expect(later.summary).toMatchObject({
      typingStudents: 0,
      connectedStudents: 1,
      totalStudents: 1,
    });
    expect(later.responses[0].status).toBe("connected");
  });

  it("nao rebaixa quem ja respondeu quando um join chega atrasado", async () => {
    await service.reportProgress("SESS-1", {
      activityId,
      studentId: "a1",
      studentName: "Nautilo",
      action: "submit",
      text: "resposta final",
    });

    const progress = await service.reportProgress("SESS-1", {
      activityId,
      studentId: "a1",
      studentName: "Nautilo",
      action: "join",
    });

    expect(progress.responses[0].status).toBe("submitted");
    expect(progress.summary.totalResponses).toBe(1);
  });

  it("soma conectados e respondentes no total exibido ao professor", async () => {
    await service.reportProgress("SESS-1", {
      activityId,
      studentId: "a1",
      studentName: "Nautilo",
      action: "submit",
      text: "resposta",
    });
    const progress = await service.reportProgress("SESS-1", {
      activityId,
      studentId: "a2",
      studentName: "Corvo",
      action: "join",
    });

    expect(progress.summary).toMatchObject({
      totalResponses: 1,
      connectedStudents: 2,
      totalStudents: 2,
    });
  });
});
