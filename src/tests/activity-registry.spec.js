import { describe, expect, it, vi } from "vitest";

import {
  getHtmlFields,
  getRealtimeEvents,
  getStudentSummaryShape,
  isQuizKind,
  quizEnvelope,
} from "../contracts/activities/quiz.envelope.js";
import { defineActivityAdapter } from "../services/activity/activityAdapter.js";
import { ActivityBroadcaster } from "../services/activity/activityBroadcaster.js";
import { ActivityRegistry } from "../services/activity/activityRegistry.js";
import { getActivityRealtimePhase } from "../services/activity/activityRealtime.js";
import { createDefaultActivityRegistry } from "../services/activity/defaultActivityRegistry.js";
import { RedisActivityRepository } from "../services/activity/redisActivityRepository.js";

function createService() {
  return {
    start: vi.fn(),
    getProgress: vi.fn(),
    reportProgress: vi.fn(),
    end: vi.fn(),
  };
}

function createRedisMock() {
  const strings = new Map();
  const hashes = new Map();

  return {
    setEx: vi.fn(async (key, _ttl, value) => {
      strings.set(key, value);
      return "OK";
    }),
    expire: vi.fn(async () => 1),
    get: vi.fn(async (key) => strings.get(key) || null),
    del: vi.fn(async (key) => strings.delete(key)),
    hSet: vi.fn(async (key, field, value) => {
      if (!hashes.has(key)) {
        hashes.set(key, new Map());
      }

      hashes.get(key).set(field, value);
      return 1;
    }),
    hVals: vi.fn(async (key) =>
      Array.from((hashes.get(key) || new Map()).values()),
    ),
  };
}

describe("activity backend contracts", () => {
  it("normalizes activity adapters and creates services by kind", () => {
    const service = createService();
    const adapter = defineActivityAdapter({
      kinds: ["Code.Typing", "code.reconstruction"],
      activityType: "Code",
      createService: () => service,
    });
    const registry = new ActivityRegistry().register(adapter);

    expect(adapter.kind).toBe("code.typing");
    expect(adapter.activityType).toBe("code");
    expect(registry.listKinds()).toEqual([
      "code.typing",
      "code.reconstruction",
    ]);
    expect(registry.createService("code.reconstruction")).toBe(service);
  });

  it("registers code activity kinds with schemas in the default registry", () => {
    const registry = createDefaultActivityRegistry();

    expect(registry.listKinds()).toEqual([
      "code.typing",
      "code.reconstruction",
      "code.free",
      "code.gaps",
      "quiz.multiple-choice",
      "open-response.text",
      "poll.multiple-choice",
    ]);
    expect(registry.get("code.typing")?.schemas.start).toBeDefined();
    expect(
      registry.get("code.reconstruction")?.schemas.reportProgress,
    ).toBeDefined();
    expect(registry.get("code.free")?.schemas.start).toBeDefined();
    expect(registry.get("code.free")?.schemas.reportProgress).toBeDefined();
    expect(registry.get("quiz.multiple-choice")?.schemas.start).toBeDefined();
    expect(
      registry.get("open-response.text")?.schemas.reportProgress,
    ).toBeDefined();
    expect(registry.get("code.typing")?.realtime.events.progress).toBe(
      "code-activity:progress",
    );
    expect(
      getActivityRealtimePhase(
        registry,
        "code.reconstruction",
        "code-activity:ended",
      ),
    ).toBe("ended");
  });

  it("rejects unsupported or incomplete activity service adapters", () => {
    const registry = new ActivityRegistry().register({
      kind: "quiz.multiple-choice",
      createService: () => ({ start: vi.fn() }),
    });

    expect(() => registry.createService("open-response.text")).toThrow(
      "Tipo de atividade não registrado",
    );
    expect(() => registry.createService("quiz.multiple-choice")).toThrow(
      'missing method "getProgress"',
    );
  });

  it("persists activity state and student progress behind generic Redis keys", async () => {
    const redis = createRedisMock();
    const repository = new RedisActivityRepository({
      redis,
      namespace: "activity-test",
      ttlSeconds: 60,
    });
    const activity = {
      id: "activity-1",
      sessionId: "ABCD-1234",
      kind: "code.typing",
    };
    const progress = { studentId: "student-1", progressPercent: 50 };

    await repository.saveActiveActivity(activity.sessionId, activity);
    await repository.saveActivity(activity.sessionId, activity.id, activity);
    await repository.saveStudentProgress(
      activity.sessionId,
      activity.id,
      progress.studentId,
      progress,
    );

    expect(await repository.getActiveActivity(activity.sessionId)).toEqual(
      activity,
    );
    expect(
      await repository.getActivity(activity.sessionId, activity.id),
    ).toEqual(activity);
    expect(
      await repository.listStudentProgress(activity.sessionId, activity.id),
    ).toEqual([progress]);
  });

  it("broadcasts activity updates through the canonical socket envelope", () => {
    const emit = vi.fn();
    const to = vi.fn(() => ({ emit }));
    const broadcaster = new ActivityBroadcaster({ io: { to } });
    const delivered = broadcaster.emit("ABCD-1234", "code-activity:progress", {
      ok: true,
    });

    expect(delivered).toBe(true);
    expect(to).toHaveBeenCalledWith("session:ABCD-1234");
    expect(emit).toHaveBeenCalledWith("update", {
      success: true,
      data: {
        event: "code-activity:progress",
        payload: { ok: true },
      },
    });
  });

  it("broadcasts activity lifecycle phases through adapter realtime metadata", () => {
    const emit = vi.fn();
    const to = vi.fn(() => ({ emit }));
    const activityRegistry = createDefaultActivityRegistry();
    const broadcaster = new ActivityBroadcaster({
      io: { to },
      activityRegistry,
    });
    const progress = {
      activity: { sessionId: "ABCD-1234", kind: "code.reconstruction" },
    };

    const delivered = broadcaster.emitActivity("ABCD-1234", "ended", progress);

    expect(delivered).toBe(true);
    expect(emit).toHaveBeenCalledWith("update", {
      success: true,
      data: {
        event: "code-activity:ended",
        payload: progress,
      },
    });
  });

  // Pina o contrato de eventos realtime para cada kind default. Após a
  // remoção do evento de fase morta (W6.9typingbe), o contrato passa
  // a ter exatamente 3 fases: `started`, `progress`, `ended`.
  it("declares the exact realtime events for every default kind", () => {
    const registry = createDefaultActivityRegistry();
    const expected = {
      "code.typing": {
        eventPrefix: "code-activity",
        events: {
          started: "code-activity:started",
          progress: "code-activity:progress",
          ended: "code-activity:ended",
        },
      },
      "code.reconstruction": {
        eventPrefix: "code-activity",
        events: {
          started: "code-activity:started",
          progress: "code-activity:progress",
          ended: "code-activity:ended",
        },
      },
      "code.free": {
        eventPrefix: "code-activity",
        events: {
          started: "code-activity:started",
          progress: "code-activity:progress",
          ended: "code-activity:ended",
        },
      },
      "code.gaps": {
        eventPrefix: "code-activity",
        events: {
          started: "code-activity:started",
          progress: "code-activity:progress",
          ended: "code-activity:ended",
        },
      },
      "quiz.multiple-choice": {
        eventPrefix: "quiz",
        events: {
          started: "quiz:started",
          progress: "quiz:progress",
          ended: "quiz:ended",
        },
      },
      "poll.multiple-choice": {
        eventPrefix: "pool",
        events: {
          started: "pool:started",
          progress: "pool:progress",
          ended: "pool:ended",
        },
      },
      "open-response.text": {
        eventPrefix: "open-response",
        events: {
          started: "open-response:started",
          progress: "open-response:progress",
          ended: "open-response:ended",
        },
      },
    };

    for (const [kind, info] of Object.entries(expected)) {
      const adapter = registry.get(kind);
      expect(adapter, `adapter for ${kind} should be registered`).toBeDefined();
      expect(adapter.realtime.eventPrefix).toBe(info.eventPrefix);
      expect(adapter.realtime.events).toEqual(info.events);
    }
  });

  it("exposes the quiz envelope as the single source of truth for quiz metadata", () => {
    // 1) Identidade do envelope.
    expect(quizEnvelope.kind).toBe("quiz.multiple-choice");
    expect(quizEnvelope.activityType).toBe("quiz");
    expect(quizEnvelope.studentRoute).toBe("quiz");
    expect(quizEnvelope.htmlFields).toEqual(["questionHtml"]);
    expect(quizEnvelope.labels).toEqual({
      "pt-BR": expect.any(String),
      "en-US": expect.any(String),
    });

    // 2) Schemas são os mesmos exportados pelo contrato canônico.
    const adapter = createDefaultActivityRegistry().get("quiz.multiple-choice");
    expect(adapter.schemas.start).toBe(quizEnvelope.schemas.start);
    expect(adapter.schemas.reportProgress).toBe(
      quizEnvelope.schemas.reportProgress,
    );
    expect(adapter.schemas.end).toBe(quizEnvelope.schemas.end);

    // 3) Realtime: o envelope é o objeto injetado no adapter (mesma referência).
    expect(adapter.realtime).toBe(quizEnvelope.realtime);
    expect(adapter.studentSummary).toEqual({
      optionCounts: {},
      totalAnswered: 0,
      totalStudents: 0,
    });
  });

  it("returns the quiz html fields and realtime events through the envelope helpers", () => {
    expect(isQuizKind("quiz.multiple-choice")).toBe(true);
    expect(isQuizKind("QUIZ.MULTIPLE-CHOICE")).toBe(true);
    expect(isQuizKind("poll.multiple-choice")).toBe(false);

    expect(getHtmlFields("quiz.multiple-choice")).toEqual(["questionHtml"]);
    expect(getHtmlFields("pool")).toEqual([]);

    const events = getRealtimeEvents("quiz.multiple-choice");
    expect(events).toEqual({
      started: "quiz:started",
      progress: "quiz:progress",
      ended: "quiz:ended",
    });
    expect(getRealtimeEvents("code.typing")).toBeNull();

    expect(getStudentSummaryShape("quiz.multiple-choice")).toEqual({
      optionCounts: {},
      totalAnswered: 0,
      totalStudents: 0,
    });
    expect(getStudentSummaryShape("pool")).toBeNull();

    // Cada chamada devolve uma cópia rasa — mutar o resultado não vaza para
    // o próximo consumidor.
    const a = getStudentSummaryShape("quiz.multiple-choice");
    a.optionCounts.x = 1;
    const b = getStudentSummaryShape("quiz.multiple-choice");
    expect(b.optionCounts).toEqual({});
  });
});
