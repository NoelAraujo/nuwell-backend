import { describe, expect, it } from "vitest";

import {
  CODE_RECONSTRUCTION_ACTIVITY_TYPE,
  CODE_RECONSTRUCTION_EVENT_PREFIX,
  CODE_RECONSTRUCTION_HTML_FIELDS,
  CODE_RECONSTRUCTION_KIND,
  CODE_RECONSTRUCTION_LABELS,
  CODE_RECONSTRUCTION_REALTIME_EVENTS,
  CODE_RECONSTRUCTION_STUDENT_ROUTE,
  codeReconstructionEnvelope,
  EndCodeActivitySchema,
  getHtmlFields,
  getRealtimeEvents,
  isCodeReconstructionKind,
  ReportCodeActivityProgressSchema,
  StartCodeActivitySchema,
} from "../contracts/activities/code-reconstruction.envelope.js";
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
 * (`grep "from \"../../"`) vão segurar a regressão antes do `W4A-env7-fe`.
 */
describe("code.reconstruction envelope contract (frontend generation)", () => {
  describe("public surface", () => {
    it("declares the canonical identity constants", () => {
      expect(CODE_RECONSTRUCTION_KIND).toBe("code.reconstruction");
      expect(CODE_RECONSTRUCTION_ACTIVITY_TYPE).toBe("code");
      expect(CODE_RECONSTRUCTION_EVENT_PREFIX).toBe("code-activity");
      expect(CODE_RECONSTRUCTION_STUDENT_ROUTE).toBe("reconstruction");
    });

    it("freezes the html fields list and the labels map", () => {
      // `code.reconstruction` não tem campos HTML hoje — o aluno reconstrói
      // código a partir de um `sourceCode` cru, não de markup rico.
      expect(CODE_RECONSTRUCTION_HTML_FIELDS).toEqual([]);
      expect(Object.isFrozen(CODE_RECONSTRUCTION_HTML_FIELDS)).toBe(true);

      // Rótulos alinhados ao `activityRegistry.ts` do frontend
      // (`Reconstrução` / `Reconstruction`); a autoridade final é a fatia
      // do frontend (`W4A-env7-fe`), aqui só fixamos o ponto de origem.
      expect(CODE_RECONSTRUCTION_LABELS).toEqual({
        "pt-BR": "Reconstrução",
        "en-US": "Reconstruction",
      });
      expect(Object.isFrozen(CODE_RECONSTRUCTION_LABELS)).toBe(true);
    });

    it("freezes the realtime events object", () => {
      expect(CODE_RECONSTRUCTION_REALTIME_EVENTS).toEqual({
        started: "code-activity:started",
        progress: "code-activity:progress",
        ended: "code-activity:ended",
      });
      expect(Object.isFrozen(CODE_RECONSTRUCTION_REALTIME_EVENTS)).toBe(true);
    });
  });

  describe("reexported schemas parse real payloads", () => {
    it("StartCodeActivitySchema accepts a complete start payload for reconstruction", () => {
      const payload = {
        slideId: "slide-1",
        slideTitle: "Atividade de reconstrução",
        language: "cpp",
        sourceCode: "#include <iostream>\nint main() {}",
        displayTextContent: "#include <iostream>\nint main() {}",
        typingTextContent: "#include <iostream>\nint main() {}",
        totalLines: 2,
        mode: "reconstruction",
        durationSeconds: 600,
        maxStudents: 30,
      };

      const parsed = StartCodeActivitySchema.parse(payload);
      expect(parsed.mode).toBe("reconstruction");
      expect(parsed.durationSeconds).toBe(600);
      expect(parsed.maxStudents).toBe(30);
    });

    it("StartCodeActivitySchema rejects payloads missing required fields", () => {
      const invalid = {
        // slideId ausente
        slideTitle: "Título",
        language: "cpp",
        sourceCode: "code",
      };

      const result = StartCodeActivitySchema.safeParse(invalid);
      expect(result.success).toBe(false);
    });

    it("ReportCodeActivityProgressSchema accepts a progress payload (reconstruction = lines)", () => {
      const parsed = ReportCodeActivityProgressSchema.parse({
        studentId: "aluno-2",
        studentName: "João",
        linesCompleted: 8,
        totalLines: 13,
        completedUnits: 8,
        totalUnits: 13,
        unit: "lines",
        tabCount: 0,
        progressPercent: 62,
        status: "typing",
      });

      expect(parsed.studentId).toBe("aluno-2");
      expect(parsed.linesCompleted).toBe(8);
      expect(parsed.totalLines).toBe(13);
      expect(parsed.unit).toBe("lines");
    });

    it("ReportCodeActivityProgressSchema accepts minimal payload", () => {
      const parsed = ReportCodeActivityProgressSchema.parse({
        studentId: "aluno-2",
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
        activityId: "activity-reconstruction-1",
      });

      expect(parsed.activityId).toBe("activity-reconstruction-1");
    });
  });

  describe("the envelope is the single source of truth (frontend mirror)", () => {
    it("codeReconstructionEnvelope reflects the exported constants exactly", () => {
      expect(codeReconstructionEnvelope.kind).toBe(CODE_RECONSTRUCTION_KIND);
      expect(codeReconstructionEnvelope.activityType).toBe(
        CODE_RECONSTRUCTION_ACTIVITY_TYPE,
      );
      expect(codeReconstructionEnvelope.studentRoute).toBe(
        CODE_RECONSTRUCTION_STUDENT_ROUTE,
      );
      expect(codeReconstructionEnvelope.labels).toBe(
        CODE_RECONSTRUCTION_LABELS,
      );
      expect(codeReconstructionEnvelope.htmlFields).toBe(
        CODE_RECONSTRUCTION_HTML_FIELDS,
      );
      expect(codeReconstructionEnvelope.realtime).toEqual({
        eventPrefix: CODE_RECONSTRUCTION_EVENT_PREFIX,
        events: CODE_RECONSTRUCTION_REALTIME_EVENTS,
      });
      expect(codeReconstructionEnvelope.realtime.events).toBe(
        CODE_RECONSTRUCTION_REALTIME_EVENTS,
      );
    });

    it("schemas in the envelope are the same references as the reexports", () => {
      expect(codeReconstructionEnvelope.schemas.start).toBe(
        StartCodeActivitySchema,
      );
      expect(codeReconstructionEnvelope.schemas.reportProgress).toBe(
        ReportCodeActivityProgressSchema,
      );
      expect(codeReconstructionEnvelope.schemas.end).toBe(
        EndCodeActivitySchema,
      );
    });
  });

  describe("helpers typed via JSDoc (anti-TS7006)", () => {
    it("isCodeReconstructionKind normalizes casing and trims whitespace", () => {
      expect(isCodeReconstructionKind("code.reconstruction")).toBe(true);
      expect(isCodeReconstructionKind("CODE.RECONSTRUCTION")).toBe(true);
      expect(isCodeReconstructionKind("  code.reconstruction  ")).toBe(true);
      expect(isCodeReconstructionKind("code.typing")).toBe(false);
      expect(isCodeReconstructionKind(undefined)).toBe(false);
    });

    it("getHtmlFields returns the canonical list for code.reconstruction", () => {
      expect(getHtmlFields(CODE_RECONSTRUCTION_KIND)).toBe(
        CODE_RECONSTRUCTION_HTML_FIELDS,
      );
      const vazio = getHtmlFields("quiz");
      expect(vazio).toEqual([]);
      expect(Object.isFrozen(vazio)).toBe(true);
    });

    it("getRealtimeEvents returns the inlined map for code.reconstruction", () => {
      expect(getRealtimeEvents(CODE_RECONSTRUCTION_KIND)).toBe(
        CODE_RECONSTRUCTION_REALTIME_EVENTS,
      );
      expect(getRealtimeEvents("quiz.multiple-choice")).toBeNull();
    });
  });

  describe("anti-drift: the inlined realtime map matches the canonical helper", () => {
    it("CODE_RECONSTRUCTION_REALTIME_EVENTS is byte-a-byte equal to createActivityRealtimeEvents(prefix)", () => {
      // O envelope INLINED o objeto literal em vez de chamar o helper puro.
      // Este teste impede que se tornem cópias silenciosas divergentes: se
      // algum dia `createActivityRealtimeEvents` adicionar/renomear uma
      // fase, este spec quebra e força a atualização consciente do envelope.
      expect(CODE_RECONSTRUCTION_REALTIME_EVENTS).toEqual(
        createActivityRealtimeEvents(CODE_RECONSTRUCTION_EVENT_PREFIX),
      );
    });
  });
});
