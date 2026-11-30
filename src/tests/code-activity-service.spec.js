import { beforeEach, describe, expect, it, vi } from "vitest";
import { ANIMAL_NAMES } from "../lib/animalNames.js";
import { CodeActivityService } from "../services/codeActivityService.js";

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

describe("CodeActivityService", () => {
  let redis;
  let service;

  beforeEach(() => {
    redis = createRedisMock();
    service = new CodeActivityService({
      redis,
      logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
    });
  });

  it("mantem codigo fonte na atividade ativa para o aluno reconstruir ou digitar", async () => {
    const progress = await service.startActivity({
      sessionId: "7F3A-1C2D",
      slideId: "slide-1",
      slideTitle: "Python",
      language: "python",
      sourceCode: 'print("oi")\nprint("fim")',
      totalLines: 2,
      mode: "typing",
      durationSeconds: 600,
      maxStudents: 30,
    });

    expect(progress.activity.sourceCode).toBe('print("oi")\nprint("fim")');
    expect(progress.activity.maxStudents).toBe(30);

    const storedProgress = await service.getProgress(
      "7F3A-1C2D",
      progress.activity.id,
    );
    expect(storedProgress.activity.sourceCode).toBe(
      'print("oi")\nprint("fim")',
    );
    expect(storedProgress.activity.maxStudents).toBe(30);
  });

  it("agrega progresso real dos alunos reportado pelo frontend", async () => {
    const started = await service.startActivity({
      sessionId: "7F3A-1C2D",
      slideId: "slide-1",
      slideTitle: "Python",
      language: "python",
      sourceCode: "a\nb",
      totalLines: 2,
      mode: "reconstruction",
      durationSeconds: 600,
    });

    const progress = await service.reportProgress("7F3A-1C2D", {
      activityId: started.activity.id,
      studentId: "student-1",
      studentName: "Ana Lima",
      linesCompleted: 2,
      totalLines: 2,
      tabCount: 3,
      status: "typing",
    });

    expect(progress.summary).toMatchObject({
      connected: 1,
      completed: 1,
      total: 1,
      averageProgress: 100,
    });
    expect(progress.students[0]).toMatchObject({
      studentId: "student-1",
      tabCount: 3,
      progressPercent: 100,
      status: "done",
      isOnline: true,
    });
    expect(ANIMAL_NAMES).toContain(progress.students[0].studentName);
    expect(progress.students[0].studentName).not.toBe("Ana Lima");

    const firstAnimalName = progress.students[0].studentName;
    const updated = await service.reportProgress("7F3A-1C2D", {
      activityId: started.activity.id,
      studentId: "student-1",
      studentName: "Bruno Silva",
      linesCompleted: 1,
      totalLines: 2,
      status: "typing",
    });

    expect(updated.students[0].studentName).toBe(firstAnimalName);
  });

  it("aceita apelido animal solicitado quando ainda esta disponivel", async () => {
    const started = await service.startActivity({
      sessionId: "7F3A-1C2D",
      slideId: "slide-1",
      slideTitle: "Python",
      language: "python",
      sourceCode: "a\nb",
      totalLines: 2,
      mode: "typing",
      durationSeconds: 600,
    });

    const progress = await service.reportProgress("7F3A-1C2D", {
      activityId: started.activity.id,
      studentId: "student-1",
      studentName: "Capivara",
      linesCompleted: 1,
      totalLines: 2,
      status: "typing",
    });

    expect(progress.students[0].studentName).toBe("Capivara");
  });

  it("congela progresso depois do tempo expirar", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-04-28T10:00:00.000Z"));

    const started = await service.startActivity({
      sessionId: "7F3A-1C2D",
      slideId: "slide-1",
      slideTitle: "Julia",
      language: "julia",
      sourceCode: "a\nb\nc\nd",
      totalLines: 4,
      mode: "reconstruction",
      durationSeconds: 30,
    });

    vi.setSystemTime(new Date("2026-04-28T10:00:31.000Z"));

    const frozen = await service.reportProgress("7F3A-1C2D", {
      activityId: started.activity.id,
      studentId: "student-1",
      studentName: "Capivara",
      linesCompleted: 1,
      totalLines: 4,
      completedUnits: 1,
      totalUnits: 4,
      unit: "lines",
      status: "offline",
    });

    expect(frozen.students[0]).toMatchObject({
      linesCompleted: 1,
      completedUnits: 1,
      progressPercent: 25,
      status: "offline",
      isOnline: false,
    });

    const ignored = await service.reportProgress("7F3A-1C2D", {
      activityId: started.activity.id,
      studentId: "student-1",
      studentName: "Capivara",
      linesCompleted: 4,
      totalLines: 4,
      completedUnits: 4,
      totalUnits: 4,
      unit: "lines",
      status: "typing",
    });

    expect(ignored.students[0]).toMatchObject({
      linesCompleted: 1,
      completedUnits: 1,
      progressPercent: 25,
      status: "offline",
      isOnline: false,
    });

    vi.useRealTimers();
  });

  it("gera codigo de acesso com 8 caracteres em dois blocos", async () => {
    const progress = await service.startActivity({
      slideId: "slide-1",
      slideTitle: "Python",
      language: "python",
      sourceCode: 'print("oi")',
      totalLines: 1,
      mode: "typing",
      durationSeconds: 600,
    });

    expect(progress.activity.sessionCode).toMatch(/^[A-F0-9]{4}-[A-F0-9]{4}$/);
    expect(progress.activity.activityType).toBe("code");
    expect(progress.activity.kind).toBe("code.typing");
    expect(progress.activity.maxStudents).toBe(45);
    expect(progress.activity.payload).toMatchObject({
      unit: "chars",
      sourceCode: 'print("oi")',
    });
  });

  it("expoe interface generica de ActivityService sem quebrar API antiga", async () => {
    const started = await service.start({
      sessionId: "7F3A-1C2D",
      slideId: "slide-1",
      slideTitle: "Python",
      language: "python",
      sourceCode: 'print("oi")',
      totalLines: 1,
      mode: "typing",
      durationSeconds: 600,
    });

    const ended = await service.end("7F3A-1C2D", started.activity.id);

    expect(started.activity.kind).toBe("code.typing");
    expect(ended.activity.status).toBe("ended");
  });
});
