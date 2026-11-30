import { describe, expect, it } from "vitest";

import {
  EndLiveActivitySchema,
  getHtmlFields,
  getRealtimeEvents,
  isPollKind,
  POLL_ACTIVITY_TYPE,
  POLL_EVENT_PREFIX,
  POLL_HTML_FIELDS,
  POLL_KIND,
  POLL_LABELS,
  POLL_REALTIME_EVENTS,
  POLL_STUDENT_ROUTE,
  pollEnvelope,
  ReportPoolAnswerSchema,
  StartPoolActivitySchema,
} from "../contracts/activities/poll.envelope.js";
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
 *  - `kind`, `activityType`, `htmlFields`, `studentRoute`, labels e eventos
 *    realtime inalterados;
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
describe("poll envelope contract (frontend generation)", () => {
  describe("public surface", () => {
    it("declares the canonical identity constants", () => {
      expect(POLL_KIND).toBe("poll.multiple-choice");
      expect(POLL_ACTIVITY_TYPE).toBe("pool");
      expect(POLL_EVENT_PREFIX).toBe("pool");
      expect(POLL_STUDENT_ROUTE).toBe("pool");
    });

    it("freezes the html fields list and the labels map", () => {
      expect(POLL_HTML_FIELDS).toEqual(["questionHtml"]);
      expect(Object.isFrozen(POLL_HTML_FIELDS)).toBe(true);

      // Rótulos copiados do `activityRegistry.ts` do frontend (`Enquete`
      // / `Poll`). A autoridade final é a fatia do frontend; aqui só
      // fixamos o ponto de origem.
      expect(POLL_LABELS).toEqual({
        "pt-BR": "Enquete",
        "en-US": "Poll",
      });
      expect(Object.isFrozen(POLL_LABELS)).toBe(true);
    });

    it("freezes the realtime events object", () => {
      expect(POLL_REALTIME_EVENTS).toEqual({
        started: "pool:started",
        progress: "pool:progress",
        ended: "pool:ended",
      });
      expect(Object.isFrozen(POLL_REALTIME_EVENTS)).toBe(true);
    });
  });

  describe("reexported schemas parse real payloads", () => {
    it("StartPoolActivitySchema accepts a complete start payload", () => {
      const payload = {
        kind: "poll.multiple-choice",
        slideId: "slide-1",
        slideTitle: "Enquete introdutória",
        question: "Qual o sabor favorito?",
        questionHtml: "<p>Qual o sabor favorito?</p>",
        options: [
          { id: "a", text: "Chocolate" },
          { id: "b", text: "Morango" },
          { id: "c", text: "Baunilha" },
        ],
      };

      const parsed = StartPoolActivitySchema.parse(payload);
      expect(parsed.kind).toBe("poll.multiple-choice");
      expect(parsed.options).toHaveLength(3);
      expect(parsed.durationSeconds).toBe(600);
      expect(parsed.maxStudents).toBe(45);
    });

    it("StartPoolActivitySchema rejects payloads missing required fields", () => {
      const invalido = {
        // slideId ausente
        slideTitle: "Título",
        question: "Pergunta?",
        options: [{ id: "a", text: "A" }],
      };

      const resultado = StartPoolActivitySchema.safeParse(invalido);
      expect(resultado.success).toBe(false);
    });

    it("StartPoolActivitySchema rejects payloads with fewer than two options", () => {
      const invalido = {
        kind: "poll.multiple-choice",
        slideId: "slide-1",
        slideTitle: "Título",
        question: "Pergunta?",
        options: [{ id: "a", text: "A" }],
      };

      const resultado = StartPoolActivitySchema.safeParse(invalido);
      expect(resultado.success).toBe(false);
    });

    it("ReportPoolAnswerSchema accepts an 'answer' payload with optionId", () => {
      const parsed = ReportPoolAnswerSchema.parse({
        studentId: "aluno-1",
        studentName: "Maria",
        action: "answer",
        optionId: "b",
      });

      expect(parsed.kind).toBe("poll.multiple-choice");
      expect(parsed.action).toBe("answer");
      expect(parsed.optionId).toBe("b");
    });

    it("ReportPoolAnswerSchema accepts a 'join' payload without optionId", () => {
      const parsed = ReportPoolAnswerSchema.parse({
        studentId: "aluno-1",
        action: "join",
      });

      expect(parsed.action).toBe("join");
      expect(parsed.studentName).toBe("Aluno"); // default
    });

    it("ReportPoolAnswerSchema rejects 'answer' payloads without optionId", () => {
      const resultado = ReportPoolAnswerSchema.safeParse({
        studentId: "aluno-1",
        action: "answer",
      });

      expect(resultado.success).toBe(false);
    });

    it("EndLiveActivitySchema accepts the poll kind", () => {
      const parsed = EndLiveActivitySchema.parse({
        kind: "poll.multiple-choice",
      });

      expect(parsed.kind).toBe("poll.multiple-choice");
    });

    it("EndLiveActivitySchema rejects unknown kinds", () => {
      const resultado = EndLiveActivitySchema.safeParse({
        kind: "poll.nao-existe",
      });

      expect(resultado.success).toBe(false);
    });
  });

  describe("the envelope is the single source of truth (frontend mirror)", () => {
    it("pollEnvelope reflects the exported constants exactly", () => {
      expect(pollEnvelope.kind).toBe(POLL_KIND);
      expect(pollEnvelope.activityType).toBe(POLL_ACTIVITY_TYPE);
      expect(pollEnvelope.studentRoute).toBe(POLL_STUDENT_ROUTE);
      expect(pollEnvelope.labels).toBe(POLL_LABELS);
      expect(pollEnvelope.htmlFields).toBe(POLL_HTML_FIELDS);
      expect(pollEnvelope.realtime).toEqual({
        eventPrefix: POLL_EVENT_PREFIX,
        events: POLL_REALTIME_EVENTS,
      });
      expect(pollEnvelope.realtime.events).toBe(POLL_REALTIME_EVENTS);
    });

    it("schemas in the envelope are the same references as the reexports", () => {
      expect(pollEnvelope.schemas.start).toBe(StartPoolActivitySchema);
      expect(pollEnvelope.schemas.reportProgress).toBe(ReportPoolAnswerSchema);
      expect(pollEnvelope.schemas.end).toBe(EndLiveActivitySchema);
    });

    it("pollEnvelope does not expose a studentSummary key", () => {
      // O envelope do quiz expõe `studentSummary` porque o adapter montado
      // pelo registry o consome; o do poll mantém a forma original do
      // `createPoolActivityAdapter` (sem `studentSummary`). Pinar para
      // evitar que uma adição silenciosa vaze para o contrato Socket.IO.
      expect("studentSummary" in pollEnvelope).toBe(false);
    });
  });

  describe("helpers typed via JSDoc (anti-TS7006)", () => {
    it("isPollKind normalizes casing and trims whitespace", () => {
      expect(isPollKind("poll.multiple-choice")).toBe(true);
      expect(isPollKind("POLL.MULTIPLE-CHOICE")).toBe(true);
      expect(isPollKind("  poll.multiple-choice  ")).toBe(true);
      expect(isPollKind("quiz.multiple-choice")).toBe(false);
      expect(isPollKind(undefined)).toBe(false);
    });

    it("getHtmlFields returns the canonical list for the poll", () => {
      expect(getHtmlFields(POLL_KIND)).toBe(POLL_HTML_FIELDS);
      const vazio = getHtmlFields("quiz");
      expect(vazio).toEqual([]);
      expect(Object.isFrozen(vazio)).toBe(true);
    });

    it("getRealtimeEvents returns the inlined map for the poll", () => {
      expect(getRealtimeEvents(POLL_KIND)).toBe(POLL_REALTIME_EVENTS);
      expect(getRealtimeEvents("code.typing")).toBeNull();
    });
  });

  describe("anti-drift: the inlined realtime map matches the canonical helper", () => {
    it("POLL_REALTIME_EVENTS is byte-a-byte equal to createActivityRealtimeEvents(prefix)", () => {
      // O envelope INLINED o objeto literal em vez de chamar o helper puro.
      // Este teste impede que se tornem cópias silenciosas divergentes: se
      // algum dia `createActivityRealtimeEvents` adicionar/renomear uma
      // fase, este spec quebra e força a atualização consciente do envelope.
      expect(POLL_REALTIME_EVENTS).toEqual(
        createActivityRealtimeEvents(POLL_EVENT_PREFIX),
      );
    });
  });
});
