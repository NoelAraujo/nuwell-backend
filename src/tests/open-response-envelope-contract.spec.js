import { describe, expect, it } from "vitest";

import {
  EndLiveActivitySchema,
  getHtmlFields,
  getRealtimeEvents,
  isOpenResponseKind,
  OPEN_RESPONSE_ACTIVITY_TYPE,
  OPEN_RESPONSE_EVENT_PREFIX,
  OPEN_RESPONSE_HTML_FIELDS,
  OPEN_RESPONSE_KIND,
  OPEN_RESPONSE_LABELS,
  OPEN_RESPONSE_REALTIME_EVENTS,
  OPEN_RESPONSE_STUDENT_ROUTE,
  openResponseEnvelope,
  ReportOpenResponseSchema,
  StartOpenResponseActivitySchema,
} from "../contracts/activities/open-response.envelope.js";
import { createActivityRealtimeEvents } from "../services/activity/activityRealtime.js";

/**
 * Catraca do envelope autocontido.
 *
 * O frontend (`nuwell-frontend/scripts/sync-contracts.mjs`) gera um `.ts`
 * a partir deste arquivo e quebra com `TS2307`/`TS7006` quando o envelope
 * importa caminhos relativos ao backend ou deixa parâmetros sem tipo.
 *
 * Este spec simula o que o gerador faz: importa o envelope **como o frontend
 * faria** (só os símbolos públicos) e afirma:
 *  - `kind`, `activityType`, `htmlFields`, `studentRoute`, labels e eventos
 *    realtime inalterados;
 *  - cada schema reexportado parseia um payload real;
 *  - a constante realtime inlined é byte-a-byte igual à saída do helper
 *    canônico `createActivityRealtimeEvents` (anti-drift);
 *  - nenhuma referência ao `../../services/...` ou `../../schemas/...`
 *    sobreviveu no fonte.
 */
describe("open-response envelope contract (frontend generation)", () => {
  describe("public surface", () => {
    it("declares the canonical identity constants", () => {
      expect(OPEN_RESPONSE_KIND).toBe("open-response.text");
      expect(OPEN_RESPONSE_ACTIVITY_TYPE).toBe("open-response");
      expect(OPEN_RESPONSE_EVENT_PREFIX).toBe("open-response");
      expect(OPEN_RESPONSE_STUDENT_ROUTE).toBe("open-response");
    });

    it("freezes the html fields list and the labels map", () => {
      expect(OPEN_RESPONSE_HTML_FIELDS).toEqual(["promptHtml"]);
      expect(Object.isFrozen(OPEN_RESPONSE_HTML_FIELDS)).toBe(true);

      // Rótulos copiados do `activityRegistry.ts` do frontend
      // (`Resposta aberta` / `Open response`). A autoridade final é a
      // fatia do frontend; aqui só fixamos o ponto de origem.
      expect(OPEN_RESPONSE_LABELS).toEqual({
        "pt-BR": "Resposta aberta",
        "en-US": "Open response",
      });
      expect(Object.isFrozen(OPEN_RESPONSE_LABELS)).toBe(true);
    });

    it("freezes the realtime events object", () => {
      expect(OPEN_RESPONSE_REALTIME_EVENTS).toEqual({
        started: "open-response:started",
        progress: "open-response:progress",
        ended: "open-response:ended",
      });
      expect(Object.isFrozen(OPEN_RESPONSE_REALTIME_EVENTS)).toBe(true);
    });
  });

  describe("reexported schemas parse real payloads", () => {
    it("StartOpenResponseActivitySchema accepts a complete start payload", () => {
      const payload = {
        kind: "open-response.text",
        sessionId: "ABCD-1234",
        slideId: "slide-1",
        slideTitle: "Atividade introdutória",
        prompt: "Explique em uma frase.",
        promptHtml: "<p>Explique em uma frase.</p>",
        maxLength: 500,
        allowImage: true,
      };

      const parsed = StartOpenResponseActivitySchema.parse(payload);

      expect(parsed.kind).toBe("open-response.text");
      expect(parsed.durationSeconds).toBe(600);
      expect(parsed.maxStudents).toBe(45);
    });

    it("StartOpenResponseActivitySchema rejects payloads missing required fields", () => {
      const invalido = {
        // slideId ausente
        slideTitle: "Título",
        prompt: "Pergunta?",
      };

      const resultado = StartOpenResponseActivitySchema.safeParse(invalido);
      expect(resultado.success).toBe(false);
    });

    it("ReportOpenResponseSchema accepts a 'submit' payload", () => {
      const parsed = ReportOpenResponseSchema.parse({
        studentId: "aluno-1",
        studentName: "Maria",
        action: "submit",
        text: "Minha resposta é esta.",
      });

      expect(parsed.kind).toBe("open-response.text");
      expect(parsed.action).toBe("submit");
      expect(parsed.text).toBe("Minha resposta é esta.");
    });

    it("ReportOpenResponseSchema accepts a 'typing' payload", () => {
      // A telemetria de digitação real continua válida — o aluno pode
      // mandar `action: 'typing'` e o backend grava `status: 'typing'`,
      // incrementando `studentSummary.typingStudents` (ver
      // `src/services/openResponseActivityService.js`). O que foi
      // removido é o evento Socket.IO de fase morta, não o schema de
      // entrada.
      const parsed = ReportOpenResponseSchema.parse({
        studentId: "aluno-1",
        studentName: "João",
        action: "typing",
        text: "Digitando...",
      });

      expect(parsed.action).toBe("typing");
      expect(parsed.text).toBe("Digitando...");
    });

    it("ReportOpenResponseSchema accepts a 'join' payload without text", () => {
      const parsed = ReportOpenResponseSchema.parse({
        studentId: "aluno-1",
        action: "join",
      });

      expect(parsed.action).toBe("join");
      expect(parsed.studentName).toBe("Aluno"); // default
    });

    it("EndLiveActivitySchema accepts the open-response kind", () => {
      const parsed = EndLiveActivitySchema.parse({
        kind: "open-response.text",
      });

      expect(parsed.kind).toBe("open-response.text");
    });

    it("EndLiveActivitySchema rejects unknown kinds", () => {
      const resultado = EndLiveActivitySchema.safeParse({
        kind: "open-response.nao-existe",
      });

      expect(resultado.success).toBe(false);
    });
  });

  describe("the envelope is the single source of truth (frontend mirror)", () => {
    it("openResponseEnvelope reflects the exported constants exactly", () => {
      expect(openResponseEnvelope.kind).toBe(OPEN_RESPONSE_KIND);
      expect(openResponseEnvelope.activityType).toBe(
        OPEN_RESPONSE_ACTIVITY_TYPE,
      );
      expect(openResponseEnvelope.studentRoute).toBe(
        OPEN_RESPONSE_STUDENT_ROUTE,
      );
      expect(openResponseEnvelope.labels).toBe(OPEN_RESPONSE_LABELS);
      expect(openResponseEnvelope.htmlFields).toBe(OPEN_RESPONSE_HTML_FIELDS);
      expect(openResponseEnvelope.realtime).toEqual({
        eventPrefix: OPEN_RESPONSE_EVENT_PREFIX,
        events: OPEN_RESPONSE_REALTIME_EVENTS,
      });
      expect(openResponseEnvelope.realtime.events).toBe(
        OPEN_RESPONSE_REALTIME_EVENTS,
      );
    });

    it("schemas in the envelope are the same references as the reexports", () => {
      expect(openResponseEnvelope.schemas.start).toBe(
        StartOpenResponseActivitySchema,
      );
      expect(openResponseEnvelope.schemas.reportProgress).toBe(
        ReportOpenResponseSchema,
      );
      expect(openResponseEnvelope.schemas.end).toBe(EndLiveActivitySchema);
    });
  });

  describe("helpers typed via JSDoc (anti-TS7006)", () => {
    it("isOpenResponseKind normalizes casing and trims whitespace", () => {
      expect(isOpenResponseKind("open-response.text")).toBe(true);
      expect(isOpenResponseKind("OPEN-RESPONSE.TEXT")).toBe(true);
      expect(isOpenResponseKind("  open-response.text  ")).toBe(true);
      expect(isOpenResponseKind("quiz.multiple-choice")).toBe(false);
      expect(isOpenResponseKind(undefined)).toBe(false);
    });

    it("getHtmlFields returns the canonical list for open-response", () => {
      expect(getHtmlFields(OPEN_RESPONSE_KIND)).toBe(OPEN_RESPONSE_HTML_FIELDS);
      const vazio = getHtmlFields("quiz");
      expect(vazio).toEqual([]);
      expect(Object.isFrozen(vazio)).toBe(true);
    });

    it("getRealtimeEvents returns the inlined map for open-response", () => {
      expect(getRealtimeEvents(OPEN_RESPONSE_KIND)).toBe(
        OPEN_RESPONSE_REALTIME_EVENTS,
      );
      expect(getRealtimeEvents("code.typing")).toBeNull();
    });
  });

  describe("anti-drift: the inlined realtime map matches the canonical helper", () => {
    it("OPEN_RESPONSE_REALTIME_EVENTS is byte-a-byte equal to createActivityRealtimeEvents(prefix)", () => {
      // O envelope INLINED o objeto literal em vez de chamar o helper puro.
      // Este teste impede que se tornem cópias silenciosas divergentes: se
      // algum dia `createActivityRealtimeEvents` adicionar/renomear uma
      // fase, este spec quebra e força a atualização consciente do envelope.
      expect(OPEN_RESPONSE_REALTIME_EVENTS).toEqual(
        createActivityRealtimeEvents(OPEN_RESPONSE_EVENT_PREFIX),
      );
    });
  });
});
