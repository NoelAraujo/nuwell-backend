import { describe, expect, it, vi, beforeEach } from "vitest";
import { QuizActivityService } from "../quizActivityService.js";
import { PoolActivityService } from "../poolActivityService.js";
import { saveUnlessStatusInMap } from "../../tests/fixtures/studentProgressFloor.js";
import {
  composeMultipleChoiceAnswer,
  listSortedStudents,
  markPresenceUnlessAnswered,
  resolveMultipleChoiceActivity,
} from "./multipleChoiceActivity.js";

/**
 * Spec de concorrência do cartão BE-02 — quiz e enquete.
 *
 * Cobre o piso atômico de presença compartilhado por quiz e enquete através do
 * helper `markPresenceUnlessAnswered` (que delega ao script Lua
 * `SAVE_UNLESS_STATUS_SCRIPT` em `redisActivityRepository.js`). Sem esta
 * guarda, um `join` que viaja junto com o `answer` sobrescreve a resposta
 * já registrada (1 de 6 respostas perdida na medição original).
 *
 * O mesmo cenário para open-response já vive em
 * `openResponseActivityService.spec.js:134` ("nao rebaixa quem ja respondeu
 * quando um join chega atrasado") — citamos aqui para evitar duplicação.
 */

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

function makeRedis() {
  return { setEx: vi.fn(async () => {}), get: vi.fn(async () => null) };
}

function makeLogger() {
  return { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() };
}

describe("multipleChoiceActivity helpers", () => {
  describe("resolveMultipleChoiceActivity", () => {
    let repository;
    beforeEach(() => {
      repository = createMockRepository();
    });

    it("retorna o registro pelo id quando passado", async () => {
      const activity = { id: "x", kind: "quiz.multiple-choice" };
      repository.saveActivity("S1", "x", activity);
      const found = await resolveMultipleChoiceActivity(
        repository,
        "S1",
        "x",
        "quiz.multiple-choice",
      );
      expect(found).toBe(activity);
    });

    it("filtra a atividade ativa pelo kind quando nao ha id", async () => {
      const activity = { id: "x", kind: "quiz.multiple-choice" };
      repository.saveActiveActivity("S1", activity);
      const quiz = await resolveMultipleChoiceActivity(
        repository,
        "S1",
        null,
        "quiz.multiple-choice",
      );
      const poll = await resolveMultipleChoiceActivity(
        repository,
        "S1",
        null,
        "poll.multiple-choice",
      );
      expect(quiz).toBe(activity);
      expect(poll).toBeNull();
    });
  });

  describe("listSortedStudents", () => {
    it("ordena por studentName usando locale-aware compare", async () => {
      const repository = {
        listStudentProgress: vi.fn(async () => [
          { studentName: "Zelia" },
          { studentName: "ana" },
          { studentName: "Bruno" },
        ]),
      };
      const sorted = await listSortedStudents(repository, "S1", "A1");
      // localeCompare trata "ana" antes de "Bruno" (a < B na ordem padrão)
      // mas depois de "Zelia"; usamos apenas que está ordenado, não o exato.
      const names = sorted.map((s) => s.studentName);
      expect(names[0]).not.toBe("Zelia"); // Zelia começa com Z > minúsculo
      // O contrato é ordenação consistente — verificar monotonicidade.
      for (let i = 1; i < names.length; i++) {
        expect(names[i - 1].localeCompare(names[i])).toBeLessThanOrEqual(0);
      }
    });
  });

  describe("composeMultipleChoiceAnswer", () => {
    const option = { id: "opt-a" };
    const now = 1000;

    it("inclui answerIndex quando includeAnswerIndex=true", () => {
      const answer = composeMultipleChoiceAnswer({
        studentId: "s1",
        studentName: "Ana",
        option,
        optionIndex: 0,
        existingAnswer: null,
        now,
        includeAnswerIndex: true,
      });
      expect(answer).toMatchObject({
        studentId: "s1",
        studentName: "Ana",
        optionId: "opt-a",
        answerIndex: 0,
        status: "answered",
        updatedAt: now,
      });
      expect(answer.answeredAt).toBe(now);
    });

    it("omite answerIndex quando includeAnswerIndex=false (enquete)", () => {
      const answer = composeMultipleChoiceAnswer({
        studentId: "s1",
        studentName: "Ana",
        option,
        optionIndex: 0,
        existingAnswer: null,
        now,
      });
      expect(answer).not.toHaveProperty("answerIndex");
      expect(answer.optionId).toBe("opt-a");
      expect(answer.status).toBe("answered");
    });

    it("preserva answeredAt original em uma regravacao idempotente", () => {
      const existing = { answeredAt: 500, status: "answered" };
      const answer = composeMultipleChoiceAnswer({
        studentId: "s1",
        studentName: "Ana",
        option,
        optionIndex: 0,
        existingAnswer: existing,
        now,
      });
      expect(answer.answeredAt).toBe(500);
      expect(answer.updatedAt).toBe(now);
    });
  });
});

describe("markPresenceUnlessAnswered (piso atômico de presença)", () => {
  function createMockWithBoth() {
    const store = new Map();
    return {
      store,
      repository: {
        saveStudentProgressUnlessStatus: vi.fn(
          async (sessionId, activityId, studentId, data, protectedStatuses) =>
            saveUnlessStatusInMap(
              store,
              `${sessionId}:${activityId}:${studentId}`,
              data,
              protectedStatuses,
            ),
        ),
        // versão "sem guarda": grava direto, sobrescrevendo.
        saveStudentProgress: vi.fn(
          async (sessionId, activityId, studentId, data) => {
            const key = `${sessionId}:${activityId}:${studentId}`;
            store.set(key, data);
            return data;
          },
        ),
      },
    };
  }

  it("grava connected quando o aluno nao tem registro", async () => {
    const { store, repository } = createMockWithBoth();
    const wrote = await markPresenceUnlessAnswered(
      repository,
      "S1",
      "A1",
      { studentId: "s1", studentName: "Ana" },
      1000,
    );
    expect(wrote).toBe(true);
    expect(store.get("S1:A1:s1")).toMatchObject({
      status: "connected",
      studentName: "Ana",
    });
  });

  it("NAO rebaixa quando o aluno ja esta como answered", async () => {
    const { store, repository } = createMockWithBoth();
    store.set("S1:A1:s1", {
      status: "answered",
      optionId: "a",
      answeredAt: 500,
    });
    const wrote = await markPresenceUnlessAnswered(
      repository,
      "S1",
      "A1",
      { studentId: "s1", studentName: "Ana" },
      1000,
    );
    expect(wrote).toBe(false);
    // o registro original nao foi tocado
    expect(store.get("S1:A1:s1")).toMatchObject({
      status: "answered",
      optionId: "a",
    });
  });
});

describe("quiz x poll: piso de concorrência (join atrasado não rebaixa answer)", () => {
  async function startActivity(service, sessionId) {
    return service.start({
      sessionId,
      slideId: "slide-1",
      slideTitle: "Concorrência",
      question: "Piso atômico?",
      options: [
        { id: "a", text: "Sim" },
        { id: "b", text: "Nao" },
      ],
      durationSeconds: 300,
      ...(service instanceof QuizActivityService ? { correctIndex: 0 } : {}),
    });
  }

  function makeService(ServiceClass) {
    const repository = createMockRepository();
    const service = new ServiceClass({
      redis: makeRedis(),
      logger: makeLogger(),
      repository,
    });
    return { service, repository };
  }

  it("quiz: join atrasado nao rebaixa answer (citado de openResponseActivityService.spec.js:134)", async () => {
    const { service } = makeService(QuizActivityService);
    const { activity } = await startActivity(service, "QUIZ-RACE");
    await service.reportProgress("QUIZ-RACE", {
      activityId: activity.id,
      studentId: "stu-1",
      studentName: "Ana",
      action: "answer",
      optionId: "a",
    });
    const after = await service.reportProgress("QUIZ-RACE", {
      activityId: activity.id,
      studentId: "stu-1",
      studentName: "Ana",
      action: "join",
    });
    expect(after.students).toHaveLength(1);
    expect(after.students[0].status).toBe("answered");
    expect(after.students[0].optionId).toBe("a");
    expect(after.summary.totalAnswered).toBe(1);
  });

  it("enquete: join atrasado nao rebaixa answer (citado de openResponseActivityService.spec.js:134)", async () => {
    const { service } = makeService(PoolActivityService);
    const { activity } = await startActivity(service, "POOL-RACE");
    await service.reportProgress("POOL-RACE", {
      activityId: activity.id,
      studentId: "stu-1",
      studentName: "Ana",
      action: "answer",
      optionId: "a",
    });
    const after = await service.reportProgress("POOL-RACE", {
      activityId: activity.id,
      studentId: "stu-1",
      studentName: "Ana",
      action: "join",
    });
    expect(after.students).toHaveLength(1);
    expect(after.students[0].status).toBe("answered");
    expect(after.students[0].optionId).toBe("a");
    expect(after.summary.totalAnswered).toBe(1);
  });

  // Prova adicional de concorrência: simula a corrida em que o `join` leu a
  // lista de respostas VAZIA no começo do pedido (antes da resposta chegar
  // ao Redis) — o piso atômico em `markPresenceUnlessAnswered` é a única
  // defesa que ainda segura o rebaixamento. Sem a guarda, este teste falha.
  it("quiz: piso atômico segura rebaixamento quando o join corre em uma lista vazia", async () => {
    const store = new Map();
    const activeStore = new Map();
    const activityStore = new Map();

    // Controle de visibilidade da "resposta já gravada": a resposta entra
    // no store SÓ DEPOIS do `listStudentProgress` do join. Simula a corrida
    // em que o join chegou ao Redis antes da resposta.
    let answerIsVisible = false;
    const repository = {
      listStudentProgress: vi.fn(async (_sessionId, _activityId) => {
        return answerIsVisible ? Array.from(store.values()) : [];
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
      getActiveActivity: vi.fn(
        async (sessionId) => activeStore.get(sessionId) || null,
      ),
      saveActiveActivity: vi.fn(async (sessionId, activity) => {
        activeStore.set(sessionId, activity);
        activityStore.set(activity.id, activity);
      }),
      saveActivity: vi.fn(async (_sessionId, activityId, activity) =>
        activityStore.set(activityId, activity),
      ),
      getActivity: vi.fn(
        async (_sessionId, activityId) => activityStore.get(activityId) || null,
      ),
      deleteActiveActivity: vi.fn(async () => {}),
      touchStudentProgress: vi.fn(async () => {}),
    };

    const service = new QuizActivityService({
      redis: makeRedis(),
      logger: makeLogger(),
      repository,
    });
    const { activity } = await startActivity(service, "RACE-EMPTY");

    // Resposta gravada "fora do join" — só visível para listagens futuras.
    store.set(`RACE-EMPTY:${activity.id}:stu-1`, {
      studentId: "stu-1",
      studentName: "Ana",
      optionId: "a",
      status: "answered",
      answeredAt: 500,
    });

    // O join correu com a lista VAZIA — sem o piso atômico, ele passaria por
    // cima do registro "answered".
    await service.reportProgress("RACE-EMPTY", {
      activityId: activity.id,
      studentId: "stu-1",
      studentName: "Ana",
      action: "join",
    });

    // Agora a resposta fica visível para a verificação.
    answerIsVisible = true;
    const after = await service.reportProgress("RACE-EMPTY", {
      activityId: activity.id,
      studentId: "stu-1",
      studentName: "Ana",
      action: "join", // join sem ação destrutiva, só lê
    });

    expect(after.students[0].status).toBe("answered");
    expect(after.students[0].optionId).toBe("a");
    expect(after.summary.totalAnswered).toBe(1);
  });
});
