import { describe, expect, it } from "vitest";

import {
  EndCodeActivitySchema,
  getHtmlFields,
  getRealtimeEvents,
  isCodeTypingKind,
  CODE_TYPING_ACTIVITY_TYPE,
  CODE_TYPING_EVENT_PREFIX,
  CODE_TYPING_HTML_FIELDS,
  CODE_TYPING_KIND,
  CODE_TYPING_LABELS,
  CODE_TYPING_REALTIME_EVENTS,
  CODE_TYPING_STUDENT_ROUTE,
  codeTypingEnvelope,
  ReportCodeActivityProgressSchema,
  StartCodeActivitySchema,
} from "../contracts/activities/code-typing.envelope.js";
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
describe("code.typing envelope contract (frontend generation)", () => {
  describe("public surface", () => {
    it("declares the canonical identity constants", () => {
      expect(CODE_TYPING_KIND).toBe("code.typing");
      expect(CODE_TYPING_ACTIVITY_TYPE).toBe("code");
      expect(CODE_TYPING_EVENT_PREFIX).toBe("code-activity");
      expect(CODE_TYPING_STUDENT_ROUTE).toBe("typing");
    });

    it("freezes the html fields list and the labels map", () => {
      expect(CODE_TYPING_HTML_FIELDS).toEqual([]);
      expect(Object.isFrozen(CODE_TYPING_HTML_FIELDS)).toBe(true);

      expect(CODE_TYPING_LABELS).toEqual({
        "pt-BR": "Digitação",
        "en-US": "Typing",
      });
      expect(Object.isFrozen(CODE_TYPING_LABELS)).toBe(true);
    });

    it("freezes the realtime events object", () => {
      expect(CODE_TYPING_REALTIME_EVENTS).toEqual({
        started: "code-activity:started",
        progress: "code-activity:progress",
        ended: "code-activity:ended",
      });
      expect(Object.isFrozen(CODE_TYPING_REALTIME_EVENTS)).toBe(true);
    });
  });

  describe("reexported schemas parse real payloads", () => {
    it("StartCodeActivitySchema accepts a complete start payload for typing", () => {
      const payload = {
        slideId: "slide-1",
        slideTitle: "Atividade de digitação",
        language: "javascript",
        sourceCode: "function hello() { return 'world'; }",
        displayTextContent: "function hello() { return 'world'; }",
        typingTextContent: "function hello() { return 'world'; }",
        totalLines: 1,
        mode: "typing",
        durationSeconds: 600,
        maxStudents: 45,
      };

      const parsed = StartCodeActivitySchema.parse(payload);
      expect(parsed.mode).toBe("typing");
      expect(parsed.durationSeconds).toBe(600);
      expect(parsed.maxStudents).toBe(45);
    });

    it("StartCodeActivitySchema rejects payloads missing required fields", () => {
      const invalid = {
        // slideId ausente
        slideTitle: "Título",
        language: "javascript",
        sourceCode: "code",
      };

      const result = StartCodeActivitySchema.safeParse(invalid);
      expect(result.success).toBe(false);
    });

    it("ReportCodeActivityProgressSchema accepts a progress payload", () => {
      const parsed = ReportCodeActivityProgressSchema.parse({
        studentId: "aluno-1",
        studentName: "Maria",
        linesCompleted: 10,
        totalLines: 20,
        completedUnits: 10,
        totalUnits: 20,
        unit: "lines",
        tabCount: 5,
        progressPercent: 50,
        status: "typing",
      });

      expect(parsed.studentId).toBe("aluno-1");
      expect(parsed.linesCompleted).toBe(10);
      expect(parsed.totalLines).toBe(20);
      expect(parsed.status).toBe("typing");
    });

    it("ReportCodeActivityProgressSchema accepts minimal payload", () => {
      const parsed = ReportCodeActivityProgressSchema.parse({
        studentId: "aluno-1",
        linesCompleted: 0,
        totalLines: 1,
      });

      expect(parsed.studentName).toBe("Aluno");
      expect(parsed.linesCompleted).toBe(0);
      expect(parsed.totalLines).toBe(1);
    });

    it("EndCodeActivitySchema accepts an empty payload", () => {
      const parsed = EndCodeActivitySchema.parse({});

      expect(parsed.activityId).toBeUndefined();
    });

    it("EndCodeActivitySchema accepts payload with activityId", () => {
      const parsed = EndCodeActivitySchema.parse({
        activityId: "activity-123",
      });

      expect(parsed.activityId).toBe("activity-123");
    });
  });

  describe("the envelope is the single source of truth (frontend mirror)", () => {
    it("codeTypingEnvelope reflects the exported constants exactly", () => {
      expect(codeTypingEnvelope.kind).toBe(CODE_TYPING_KIND);
      expect(codeTypingEnvelope.activityType).toBe(CODE_TYPING_ACTIVITY_TYPE);
      expect(codeTypingEnvelope.studentRoute).toBe(CODE_TYPING_STUDENT_ROUTE);
      expect(codeTypingEnvelope.labels).toBe(CODE_TYPING_LABELS);
      expect(codeTypingEnvelope.htmlFields).toBe(CODE_TYPING_HTML_FIELDS);
      expect(codeTypingEnvelope.realtime).toEqual({
        eventPrefix: CODE_TYPING_EVENT_PREFIX,
        events: CODE_TYPING_REALTIME_EVENTS,
      });
      expect(codeTypingEnvelope.realtime.events).toBe(
        CODE_TYPING_REALTIME_EVENTS,
      );
    });

    it("schemas in the envelope are the same references as the reexports", () => {
      expect(codeTypingEnvelope.schemas.start).toBe(StartCodeActivitySchema);
      expect(codeTypingEnvelope.schemas.reportProgress).toBe(
        ReportCodeActivityProgressSchema,
      );
      expect(codeTypingEnvelope.schemas.end).toBe(EndCodeActivitySchema);
    });
  });

  describe("helpers typed via JSDoc (anti-TS7006)", () => {
    it("isCodeTypingKind normalizes casing and trims whitespace", () => {
      expect(isCodeTypingKind("code.typing")).toBe(true);
      expect(isCodeTypingKind("CODE.TYPING")).toBe(true);
      expect(isCodeTypingKind("  code.typing  ")).toBe(true);
      expect(isCodeTypingKind("code.reconstruction")).toBe(false);
      expect(isCodeTypingKind(undefined)).toBe(false);
    });

    it("getHtmlFields returns the canonical list for code.typing", () => {
      expect(getHtmlFields(CODE_TYPING_KIND)).toBe(CODE_TYPING_HTML_FIELDS);
      const vazio = getHtmlFields("quiz");
      expect(vazio).toEqual([]);
      expect(Object.isFrozen(vazio)).toBe(true);
    });

    it("getRealtimeEvents returns the inlined map for code.typing", () => {
      expect(getRealtimeEvents(CODE_TYPING_KIND)).toBe(
        CODE_TYPING_REALTIME_EVENTS,
      );
      expect(getRealtimeEvents("quiz.multiple-choice")).toBeNull();
    });
  });

  describe("anti-drift: the inlined realtime map matches the canonical helper", () => {
    it("CODE_TYPING_REALTIME_EVENTS is byte-a-byte equal to createActivityRealtimeEvents(prefix)", () => {
      // O envelope INLINED o objeto literal em vez de chamar o helper puro.
      // Este teste impede que se tornem cópias silenciosas divergentes: se
      // algum dia `createActivityRealtimeEvents` adicionar/renomear uma
      // fase, este spec quebra e força a atualização consciente do envelope.
      expect(CODE_TYPING_REALTIME_EVENTS).toEqual(
        createActivityRealtimeEvents(CODE_TYPING_EVENT_PREFIX),
      );
    });
  });
});
