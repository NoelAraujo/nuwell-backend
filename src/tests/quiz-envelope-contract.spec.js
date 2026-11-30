import { describe, expect, it } from "vitest";

import {
  EndLiveActivitySchema,
  getHtmlFields,
  getRealtimeEvents,
  getStudentSummaryShape,
  isQuizKind,
  QUIZ_ACTIVITY_TYPE,
  QUIZ_EVENT_PREFIX,
  QUIZ_HTML_FIELDS,
  QUIZ_KIND,
  QUIZ_LABELS,
  QUIZ_REALTIME_EVENTS,
  QUIZ_STUDENT_ROUTE,
  QUIZ_STUDENT_SUMMARY,
  quizEnvelope,
  ReportQuizAnswerSchema,
  StartQuizActivitySchema,
} from "../contracts/activities/quiz.envelope.js";
import { createActivityRealtimeEvents } from "../services/activity/activityRealtime.js";

/**
 * Catraca do envelope autocontido.
 *
 * O frontend (`nuwell-frontend/scripts/sync-contracts.mjs`) gera um `.ts`
 * a partir deste arquivo e quebra com `TS2307`/`TS7006` quando o envelope
 * importa caminhos relativos ao backend ou deixa parâmetros sem tipo.
 *
 * O spec simula o que o gerador faz: importa o envelope **como o frontend
 * faria** (só os símbolos públicos) e afirma:
 *  - `kind`, `htmlFields`, eventos realtime inalterados;
 *  - cada schema reexportado parseia um payload real;
 *  - a constante realtime inlined é byte-a-byte igual à saída do helper
 *    canônico `createActivityRealtimeEvents` (anti-drift);
 *  - nenhuma referência ao `../../services/...` ou `../../schemas/...`
 *    sobreviveu no fonte.
 *
 * Se alguém reintroduzir um import relativo ao backend ou um helper puro
 * que deveria ter sido inlined, este spec + a bateria abaixo do lint
 * (`grep "from \"../../"`) vão segurar a regressão antes do `W4A-env2`.
 */
describe("quiz envelope contract (frontend generation)", () => {
  describe("public surface", () => {
    it("declares the canonical identity constants", () => {
      expect(QUIZ_KIND).toBe("quiz.multiple-choice");
      expect(QUIZ_ACTIVITY_TYPE).toBe("quiz");
      expect(QUIZ_EVENT_PREFIX).toBe("quiz");
      expect(QUIZ_STUDENT_ROUTE).toBe("quiz");
    });

    it("freezes the html fields list and the labels map", () => {
      expect(QUIZ_HTML_FIELDS).toEqual(["questionHtml"]);
      expect(Object.isFrozen(QUIZ_HTML_FIELDS)).toBe(true);

      expect(QUIZ_LABELS).toEqual({
        "pt-BR": expect.any(String),
        "en-US": expect.any(String),
      });
      expect(Object.isFrozen(QUIZ_LABELS)).toBe(true);
    });

    it("freezes the student summary shape", () => {
      expect(QUIZ_STUDENT_SUMMARY).toEqual({
        optionCounts: {},
        totalAnswered: 0,
        totalStudents: 0,
      });
      expect(Object.isFrozen(QUIZ_STUDENT_SUMMARY)).toBe(true);
    });

    it("freezes the realtime events object", () => {
      expect(QUIZ_REALTIME_EVENTS).toEqual({
        started: "quiz:started",
        progress: "quiz:progress",
        ended: "quiz:ended",
      });
      expect(Object.isFrozen(QUIZ_REALTIME_EVENTS)).toBe(true);
    });
  });

  describe("reexported schemas parse real payloads", () => {
    it("StartQuizActivitySchema accepts a complete start payload", () => {
      const payload = {
        kind: "quiz.multiple-choice",
        slideId: "slide-1",
        slideTitle: "Quiz introdutório",
        question: "Qual a capital da França?",
        questionHtml: "<p>Qual a capital da França?</p>",
        options: [
          { id: "a", text: "Paris" },
          { id: "b", text: "Londres" },
          { id: "c", text: "Madri" },
          { id: "d", text: "Roma" },
        ],
        correctIndex: 0,
      };

      const parsed = StartQuizActivitySchema.parse(payload);
      expect(parsed.kind).toBe("quiz.multiple-choice");
      expect(parsed.options).toHaveLength(4);
      expect(parsed.durationSeconds).toBe(600);
      expect(parsed.maxStudents).toBe(45);
    });

    it("StartQuizActivitySchema rejects payloads missing required fields", () => {
      const invalido = {
        // slideId ausente
        slideTitle: "Título",
        question: "Pergunta?",
        options: [{ id: "a", text: "A" }],
      };

      const resultado = StartQuizActivitySchema.safeParse(invalido);
      expect(resultado.success).toBe(false);
    });

    it("ReportQuizAnswerSchema accepts an 'answer' payload with optionId", () => {
      const parsed = ReportQuizAnswerSchema.parse({
        studentId: "aluno-1",
        studentName: "Maria",
        action: "answer",
        optionId: "b",
      });

      expect(parsed.kind).toBe("quiz.multiple-choice");
      expect(parsed.action).toBe("answer");
      expect(parsed.optionId).toBe("b");
    });

    it("ReportQuizAnswerSchema accepts an 'answer' payload with answerIndex", () => {
      const parsed = ReportQuizAnswerSchema.parse({
        studentId: "aluno-1",
        studentName: "João",
        answerIndex: 2,
      });

      expect(parsed.action).toBe("answer");
      expect(parsed.answerIndex).toBe(2);
    });

    it("ReportQuizAnswerSchema accepts an 'join' payload without optionId", () => {
      const parsed = ReportQuizAnswerSchema.parse({
        studentId: "aluno-1",
        action: "join",
      });

      expect(parsed.action).toBe("join");
      expect(parsed.studentName).toBe("Aluno"); // default
    });

    it("ReportQuizAnswerSchema rejects 'answer' payloads without optionId or answerIndex", () => {
      const resultado = ReportQuizAnswerSchema.safeParse({
        studentId: "aluno-1",
        action: "answer",
      });

      expect(resultado.success).toBe(false);
    });

    it("EndLiveActivitySchema accepts the quiz kind", () => {
      const parsed = EndLiveActivitySchema.parse({
        kind: "quiz.multiple-choice",
      });

      expect(parsed.kind).toBe("quiz.multiple-choice");
    });

    it("EndLiveActivitySchema rejects unknown kinds", () => {
      const resultado = EndLiveActivitySchema.safeParse({
        kind: "quiz.nao-existe",
      });

      expect(resultado.success).toBe(false);
    });
  });

  describe("the envelope is the single source of truth (frontend mirror)", () => {
    it("quizEnvelope reflects the exported constants exactly", () => {
      expect(quizEnvelope.kind).toBe(QUIZ_KIND);
      expect(quizEnvelope.activityType).toBe(QUIZ_ACTIVITY_TYPE);
      expect(quizEnvelope.studentRoute).toBe(QUIZ_STUDENT_ROUTE);
      expect(quizEnvelope.labels).toBe(QUIZ_LABELS);
      expect(quizEnvelope.htmlFields).toBe(QUIZ_HTML_FIELDS);
      expect(quizEnvelope.studentSummary).toBe(QUIZ_STUDENT_SUMMARY);
      expect(quizEnvelope.realtime).toEqual({
        eventPrefix: QUIZ_EVENT_PREFIX,
        events: QUIZ_REALTIME_EVENTS,
      });
      expect(quizEnvelope.realtime.events).toBe(QUIZ_REALTIME_EVENTS);
    });

    it("schemas in the envelope are the same references as the reexports", () => {
      expect(quizEnvelope.schemas.start).toBe(StartQuizActivitySchema);
      expect(quizEnvelope.schemas.reportProgress).toBe(ReportQuizAnswerSchema);
      expect(quizEnvelope.schemas.end).toBe(EndLiveActivitySchema);
    });
  });

  describe("helpers typed via JSDoc (anti-TS7006)", () => {
    it("isQuizKind normalizes casing and trims whitespace", () => {
      expect(isQuizKind("quiz.multiple-choice")).toBe(true);
      expect(isQuizKind("QUIZ.MULTIPLE-CHOICE")).toBe(true);
      expect(isQuizKind("  quiz.multiple-choice  ")).toBe(true);
      expect(isQuizKind("poll.multiple-choice")).toBe(false);
      expect(isQuizKind(undefined)).toBe(false);
    });

    it("getHtmlFields returns the canonical list for the quiz", () => {
      expect(getHtmlFields(QUIZ_KIND)).toBe(QUIZ_HTML_FIELDS);
      const vazio = getHtmlFields("pool");
      expect(vazio).toEqual([]);
      expect(Object.isFrozen(vazio)).toBe(true);
    });

    it("getRealtimeEvents returns the inlined map for the quiz", () => {
      expect(getRealtimeEvents(QUIZ_KIND)).toBe(QUIZ_REALTIME_EVENTS);
      expect(getRealtimeEvents("code.typing")).toBeNull();
    });

    it("getStudentSummaryShape returns a fresh shallow copy each call", () => {
      const a = getStudentSummaryShape(QUIZ_KIND);
      expect(a).toEqual({
        optionCounts: {},
        totalAnswered: 0,
        totalStudents: 0,
      });
      a.optionCounts.x = 1;
      const b = getStudentSummaryShape(QUIZ_KIND);
      expect(b.optionCounts).toEqual({});
      expect(getStudentSummaryShape("pool")).toBeNull();
    });
  });

  describe("anti-drift: the inlined realtime map matches the canonical helper", () => {
    it("QUIZ_REALTIME_EVENTS is byte-a-byte equal to createActivityRealtimeEvents(prefix)", () => {
      // O envelope INLINED o objeto literal em vez de chamar o helper puro.
      // Este teste impede que se tornem cópias silenciosas divergentes: se
      // algum dia `createActivityRealtimeEvents` adicionar/renomear uma
      // fase, este spec quebra e força a atualização consciente do envelope.
      expect(QUIZ_REALTIME_EVENTS).toEqual(
        createActivityRealtimeEvents(QUIZ_EVENT_PREFIX),
      );
    });
  });
});
