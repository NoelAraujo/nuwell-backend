import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ActivityBroadcaster } from "../services/activity/activityBroadcaster.js";
import { getActivityRealtimeEvent } from "../services/activity/activityRealtime.js";
import { createDefaultActivityRegistry } from "../services/activity/defaultActivityRegistry.js";
import { CodeActivityService } from "../services/codeActivityService.js";
import { listCodeActivityFixtures } from "./fixtures/codeActivityFixtures.js";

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

describe("Gate 6 code activity harness", () => {
  let service;
  let activityRegistry;

  beforeEach(() => {
    service = new CodeActivityService({
      redis: createRedisMock(),
      logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
    });
    activityRegistry = createDefaultActivityRegistry();
  });

  function readAulaExemploSource(sourceFile) {
    return readFileSync(resolve(process.cwd(), sourceFile), "utf8").trimEnd();
  }

  it("mantem fixture versionada para cada adapter default", () => {
    const fixtureKinds = listCodeActivityFixtures()
      .map((fixture) => fixture.expectedKind)
      .sort();
    const codeRegistryKinds = activityRegistry
      .listKinds()
      .filter((kind) => kind.startsWith("code."))
      .sort();

    expect(fixtureKinds).toEqual(codeRegistryKinds);
    expect(
      listCodeActivityFixtures().every(
        (fixture) => fixture.fixtureVersion === 1,
      ),
    ).toBe(true);
  });

  it.each(listCodeActivityFixtures())(
    "executa ciclo start/report/end para $id",
    async (fixture) => {
      expect(fixture.startRequest.sourceCode.trimEnd()).toBe(
        readAulaExemploSource(fixture.sourceFile),
      );

      const started = await service.start(fixture.startRequest);

      expect(started.activity.kind).toBe(fixture.expectedKind);
      expect(started.activity.payload.unit).toBe(fixture.expectedUnit);
      if (fixture.mode === "gaps") {
        expect(started.activity.gapSegments).toHaveLength(
          fixture.startRequest.gaps.length + 1,
        );
        expect(started.activity.sourceCode).toContain("___");
        expect(started.activity.payload.sourceCode).toBe(
          started.activity.sourceCode,
        );
      } else {
        expect(started.activity.sourceCode.trimEnd()).toBe(
          readAulaExemploSource(fixture.sourceFile),
        );
        expect(started.activity.payload.sourceCode.trimEnd()).toBe(
          readAulaExemploSource(fixture.sourceFile),
        );
      }
      expect(started.activity.maxStudents).toBe(
        fixture.startRequest.maxStudents,
      );

      const progress = await service.reportProgress(
        started.activity.sessionId,
        {
          ...fixture.reportRequest,
          activityId: started.activity.id,
        },
      );

      expect(progress.summary).toMatchObject({
        connected: 1,
        completed: fixture.expectedProgress.completed,
        total: 1,
        averageProgress: fixture.expectedProgress.averageProgress,
      });
      expect(progress.students[0]).toMatchObject({
        status: fixture.expectedProgress.status,
        tabCount: fixture.expectedProgress.tabCount,
        unit: fixture.expectedUnit,
      });

      const ended = await service.end(
        started.activity.sessionId,
        started.activity.id,
      );
      expect(ended.activity.status).toBe("ended");
    },
  );

  it.each(listCodeActivityFixtures())(
    "emite realtime canonico para $id",
    async (fixture) => {
      const emit = vi.fn();
      const to = vi.fn(() => ({ emit }));
      const broadcaster = new ActivityBroadcaster({
        io: { to },
        activityRegistry,
      });
      const started = await service.start(fixture.startRequest);

      const delivered = broadcaster.emitActivity(
        started.activity.sessionId,
        "progress",
        started,
      );

      expect(delivered).toBe(true);
      expect(to).toHaveBeenCalledWith(
        `session:${started.activity.sessionId}:teacher`,
      );
      expect(emit).toHaveBeenCalledWith("update", {
        success: true,
        data: {
          event: getActivityRealtimeEvent(
            activityRegistry,
            fixture.expectedKind,
            "progress",
          ),
          payload: started,
        },
      });
    },
  );
});
