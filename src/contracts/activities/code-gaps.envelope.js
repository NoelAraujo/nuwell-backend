/**
 * Envelope de atividade: `code.gaps` (completar lacunas de código).
 *
 * Compartilha o ciclo de vida e eventos realtime (`code-activity:*`) com os
 * demais modos de código. O backend recebe o código-fonte de referência e os
 * intervalos de lacunas no `start`, mas publica aos alunos apenas o esqueleto
 * (`gapSegments` + `gapMeta`) sem expor as respostas do gabarito.
 */

import {
  EndCodeActivitySchema,
  ReportCodeActivityProgressSchema,
  StartCodeActivitySchema,
} from "../../schemas/codeActivity.js";

export const CODE_GAPS_KIND = "code.gaps";
export const CODE_GAPS_ACTIVITY_TYPE = "code";
export const CODE_GAPS_EVENT_PREFIX = "code-activity";
export const CODE_GAPS_STUDENT_ROUTE = "gaps";
export const CODE_GAPS_HTML_FIELDS = Object.freeze([]);

export const CODE_GAPS_LABELS = Object.freeze({
  "pt-BR": "Completar código",
  "en-US": "Fill in the blanks",
});

export const CODE_GAPS_REALTIME_EVENTS = Object.freeze({
  started: `${CODE_GAPS_EVENT_PREFIX}:started`,
  progress: `${CODE_GAPS_EVENT_PREFIX}:progress`,
  ended: `${CODE_GAPS_EVENT_PREFIX}:ended`,
});

function normalizeKind(value) {
  return String(value || "")
    .trim()
    .toLowerCase();
}

/**
 * @param {string} kind
 * @returns {boolean}
 */
export function isCodeGapsKind(kind) {
  return normalizeKind(kind) === CODE_GAPS_KIND;
}

/**
 * @param {string} kind
 * @returns {readonly string[]}
 */
export function getHtmlFields(kind) {
  if (isCodeGapsKind(kind)) {
    return CODE_GAPS_HTML_FIELDS;
  }
  return Object.freeze([]);
}

/**
 * @param {string} kind
 * @returns {Readonly<{started: string, progress: string, ended: string}> | null}
 */
export function getRealtimeEvents(kind) {
  if (isCodeGapsKind(kind)) {
    return CODE_GAPS_REALTIME_EVENTS;
  }
  return null;
}

export const codeGapsEnvelope = Object.freeze({
  kind: CODE_GAPS_KIND,
  activityType: CODE_GAPS_ACTIVITY_TYPE,
  labels: CODE_GAPS_LABELS,
  studentRoute: CODE_GAPS_STUDENT_ROUTE,
  htmlFields: CODE_GAPS_HTML_FIELDS,
  realtime: Object.freeze({
    eventPrefix: CODE_GAPS_EVENT_PREFIX,
    events: CODE_GAPS_REALTIME_EVENTS,
  }),
  schemas: Object.freeze({
    start: StartCodeActivitySchema,
    reportProgress: ReportCodeActivityProgressSchema,
    end: EndCodeActivitySchema,
  }),
});
