import { describe, expect, it, vi, beforeEach } from "vitest";
import { PoolActivityService } from "../services/poolActivityService.js";
import { saveUnlessStatusInMap } from "./fixtures/studentProgressFloor.js";

function createMockRepository() {
  const store = new Map(); // key: "session:activityId:studentId" -> data
  const activeStore = new Map(); // key: sessionId -> activity
  const activityStore = new Map(); // key: activityId -> activity (history)

  return {
    getActiveActivity: vi.fn(async (sessionId) => {
      return activeStore.get(sessionId) || null;
    }),
    saveActiveActivity: vi.fn(async (sessionId, activity) => {
      activeStore.set(sessionId, activity);
      activityStore.set(activity.id, activity);
    }),
    saveActivity: vi.fn(async (_sessionId, activityId, activity) => {
      activityStore.set(activityId, activity);
    }),
    getActivity: vi.fn(async (_sessionId, activityId) => {
      return activityStore.get(activityId) || null;
    }),
    deleteActiveActivity: vi.fn(async (sessionId) => {
      activeStore.delete(sessionId);
    }),
    touchStudentProgress: vi.fn(async () => {}),
    listStudentProgress: vi.fn(async (_sessionId, activityId) => {
      const results = [];
      for (const [key, value] of store) {
        if (key.startsWith(`${_sessionId}:${activityId}:`)) {
          results.push(value);
        }
      }
      return results;
    }),
    saveStudentProgress: vi.fn(
      async (sessionId, activityId, studentId, data) => {
        const key = `${sessionId}:${activityId}:${studentId}`;
        store.set(key, data);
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
  const mockRedis = {
    setEx: vi.fn(async () => {}),
    get: vi.fn(async () => null),
  };

  return new PoolActivityService({
    redis: mockRedis,
    logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
    repository,
  });
}

describe("PoolActivityService", () => {
  let repository;
  let service;

  beforeEach(() => {
    repository = createMockRepository();
    service = createService(repository);
  });

  it("starts a pool activity without requiring correctIndex", async () => {
    const progress = await service.start({
      sessionId: "TEST-1234",
      slideId: "slide-1",
      slideTitle: "Enquete rapida",
      question: "Qual sua linguagem favorita?",
      options: [
        { id: "a", text: "JavaScript" },
        { id: "b", text: "Python" },
      ],
      durationSeconds: 300,
    });

    expect(progress.activity.activityType).toBe("pool");
    expect(progress.activity.kind).toBe("poll.multiple-choice");
    expect(progress.activity.payload.question).toBe(
      "Qual sua linguagem favorita?",
    );

    // Pool NEVER has correctIndex or correctOptionId
    expect(progress.activity.payload).not.toHaveProperty("correctIndex");
    expect(progress.activity.payload).not.toHaveProperty("correctOptionId");

    // Options are returned without correctness metadata
    expect(progress.activity.payload.options).toEqual([
      { id: "a", text: "JavaScript" },
      { id: "b", text: "Python" },
    ]);
  });

  it("rejects pool start when another activity is active", async () => {
    // Pre-seed an active activity
    await service.start({
      sessionId: "CONFLICT-01",
      slideId: "slide-1",
      slideTitle: "Primeira",
      question: "Teste?",
      options: [
        { id: "a", text: "Sim" },
        { id: "b", text: "Nao" },
      ],
      durationSeconds: 300,
    });

    await expect(
      service.start({
        sessionId: "CONFLICT-01",
        slideId: "slide-2",
        slideTitle: "Segunda",
        question: "Outra?",
        options: [
          { id: "a", text: "Opcao A" },
          { id: "b", text: "Opcao B" },
        ],
        durationSeconds: 300,
      }),
    ).rejects.toThrow(/atividade ativa/);
  });

  it("reports student answer for pool", async () => {
    const progress = await service.start({
      sessionId: "ANSWER-01",
      slideId: "slide-1",
      slideTitle: "Votacao",
      question: "Prefere cafe ou cha?",
      options: [
        { id: "a", text: "Cafe" },
        { id: "b", text: "Cha" },
      ],
      durationSeconds: 120,
    });

    const activityId = progress.activity.id;

    // Student joins
    await service.reportProgress("ANSWER-01", {
      activityId,
      studentId: "student-1",
      studentName: "Ana",
      action: "join",
    });

    // Student answers
    const updatedProgress = await service.reportProgress("ANSWER-01", {
      activityId,
      studentId: "student-1",
      studentName: "Ana",
      action: "answer",
      optionId: "a",
    });

    expect(updatedProgress.summary.totalAnswered).toBe(1);
    expect(updatedProgress.summary.optionCounts.a).toBe(1);
    expect(updatedProgress.summary.optionCounts.b).toBe(0);
  });

  it("ends a pool activity", async () => {
    const progress = await service.start({
      sessionId: "END-01",
      slideId: "slide-1",
      slideTitle: "Enquete",
      question: "Teste?",
      options: [
        { id: "a", text: "Sim" },
        { id: "b", text: "Nao" },
      ],
      durationSeconds: 300,
    });

    const endedProgress = await service.end("END-01", progress.activity.id);

    expect(endedProgress.activity.status).toBe("ended");
    expect(endedProgress.activity.endedAt).toBeGreaterThan(0);
  });
});
