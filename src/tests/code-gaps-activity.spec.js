import { describe, expect, it } from "vitest";
import { StartCodeActivitySchema } from "../contracts/live-activity.contract.js";
import { CodeActivityService } from "../services/codeActivityService.js";
import {
  CODE_GAPS_KIND,
  codeGapsEnvelope,
  getHtmlFields,
  getRealtimeEvents,
  isCodeGapsKind,
} from "../contracts/activities/code-gaps.envelope.js";
import { createActivityRealtimeEvents } from "../services/activity/activityRealtime.js";

function createInMemoryRedis() {
  const store = new Map();
  const hashes = new Map();
  return {
    async get(key) {
      return store.get(key) ?? null;
    },
    async set(key, value) {
      store.set(key, String(value));
      return "OK";
    },
    async setEx(key, _ttl, value) {
      store.set(key, String(value));
      return "OK";
    },
    async del(key) {
      store.delete(key);
      hashes.delete(key);
      return 1;
    },
    async expire() {
      return 1;
    },
    async hset(key, field, value) {
      if (!hashes.has(key)) hashes.set(key, new Map());
      hashes.get(key).set(field, String(value));
      return 1;
    },
    async hgetall(key) {
      const map = hashes.get(key);
      if (!map) return {};
      return Object.fromEntries(map.entries());
    },
  };
}

describe("code.gaps activity", () => {
  it("keeps envelope realtime events aligned with canonical helper", () => {
    expect(isCodeGapsKind(CODE_GAPS_KIND)).toBe(true);
    expect(getHtmlFields(CODE_GAPS_KIND)).toEqual([]);
    expect(getRealtimeEvents(CODE_GAPS_KIND)).toEqual(
      createActivityRealtimeEvents("code-activity"),
    );
    expect(codeGapsEnvelope.kind).toBe("code.gaps");
  });

  it("rejects mode=gaps without gaps or with overlapping/out-of-bounds ranges", () => {
    const base = {
      slideId: "slide-1",
      slideTitle: "Calculando a média",
      language: "python",
      sourceCode: "total = sum(notas)\nprint(total)",
      mode: "gaps",
      totalLines: 2,
    };

    expect(StartCodeActivitySchema.safeParse(base).success).toBe(false);
    expect(
      StartCodeActivitySchema.safeParse({ ...base, gaps: [] }).success,
    ).toBe(false);
    expect(
      StartCodeActivitySchema.safeParse({
        ...base,
        gaps: [
          { start: 8, end: 18 },
          { start: 12, end: 20 },
        ],
      }).success,
    ).toBe(false);
    expect(
      StartCodeActivitySchema.safeParse({
        ...base,
        gaps: [{ start: 8, end: 999 }],
      }).success,
    ).toBe(false);
  });

  it("strips hidden answers from public activity payload and exposes skeleton segments", async () => {
    const sourceCode = "def media(notas):\n    return sum(notas) / len(notas)";
    const gap1Start = sourceCode.indexOf("sum(notas)");
    const gap2Start = sourceCode.indexOf("len(notas)");

    const parsed = StartCodeActivitySchema.parse({
      sessionId: "GAPSTEST",
      slideId: "slide-4",
      slideTitle: "Calculando a média",
      language: "python",
      sourceCode,
      mode: "gaps",
      totalLines: 2,
      gaps: [
        { start: gap1Start, end: gap1Start + "sum(notas)".length },
        { start: gap2Start, end: gap2Start + "len(notas)".length },
      ],
      instructions: "Complete a função para calcular a média.",
      allowRun: true,
      allowRetry: false,
      durationSeconds: 300,
      maxStudents: 30,
    });

    const service = new CodeActivityService({
      redis: createInMemoryRedis(),
      logger: { info() {}, warn() {}, error() {}, debug() {} },
    });

    const result = await service.start(parsed);
    const { activity } = result;

    expect(activity.kind).toBe("code.gaps");
    expect(activity.mode).toBe("gaps");
    expect(activity.payload.unit).toBe("items");
    expect(activity.allowRun).toBe(true);
    expect(activity.allowRetry).toBe(false);
    expect(activity.instructions).toBe(
      "Complete a função para calcular a média.",
    );
    expect(activity.gapSegments).toEqual([
      "def media(notas):\n    return ",
      " / ",
      "",
    ]);
    expect(activity.gapMeta).toHaveLength(2);
    expect(activity.gapMeta[0].multiline).toBe(false);

    // Crucial: hidden reference answers must NEVER leak to student-facing fields
    expect(activity.sourceCode).not.toContain("sum(notas)");
    expect(activity.sourceCode).not.toContain("len(notas)");
    expect(activity.displayTextContent).not.toContain("sum(notas)");
    expect(activity.typingTextContent).not.toContain("len(notas)");
    expect(activity.payload.sourceCode).not.toContain("sum(notas)");
  });
});
