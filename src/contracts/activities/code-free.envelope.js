/**
 * Envelope de atividade: `code.free`.
 *
 * Este módulo é a fonte ÚNICA de metadados declarativos da atividade de
 * edição livre (`kind`, `activityType`, prefixos realtime, schemas Zod,
 * campos HTML sujeitos a reescrita de assets/URLs).
 * `defaultActivityRegistry.js` deve montar o adapter do `code.free` a partir
 * daqui em vez de redeclarar os objetos.
 *
 * A edição livre compartilha o contrato de código (`StartCodeActivitySchema`,
 * `ReportCodeActivityProgressSchema`, `EndCodeActivitySchema`) com `typing` e
 * `reconstruction`: o que muda é o `mode`/`kind` e o documento de rascunho
 * individual, que usa o `sourceCode` da atividade como texto inicial.
 *
 * ## Autocontenção para o frontend (`nuwell-frontend/scripts/sync-contracts.mjs`)
 *
 * Este envelope é gerado para `.ts` no frontend. Para sobreviver à geração
 * sem quebrar com `TS2307`/`TS7006`, o módulo NÃO importa nada de
 * `../../services/...`:
 *  - Os 3 schemas são **reexportados** (não redefinidos) para que o frontend
 *    possa consumi-los pelo envelope. O DONO canônico continua sendo
 *    `src/contracts/live-activity.contract.js`, e `src/schemas/codeActivity.js`
 *    apenas reexporta. Como o envelope usa esses schemas também localmente no
 *    objeto `codeFreeEnvelope`, a forma usada é `import … from …; export { … };`.
 *  - `createActivityRealtimeEvents(prefix)` é um helper puro que monta o
 *    objeto `{started,progress,ended}`; como o envelope só usa a chamada com
 *    `CODE_FREE_EVENT_PREFIX`, o objeto é **inlined** aqui. O teste em
 *    `src/tests/code-free-envelope-contract.spec.js` afirma que os dois
 *    valores seguem idênticos para que isto não vire cópia silenciosa.
 *  - Helpers de consulta aceitam `kind: string` (anotado em JSDoc) para o
 *    `tsc` não inferir `any` ao traduzir o `.js` para `.ts`.
 *
 * ## Realtime
 *
 * `code.free` usa o mesmo `eventPrefix` (`code-activity`) e as mesmas 3 fases
 * (`started`/`progress`/`ended`) dos outros modos de código. O frontend
 * distingue a variante por `progress.activity.kind`; o rascunho colaborativo
 * tem eventos próprios (`code:draft:*`) e não cria fases extras neste envelope.
 */

import {
  EndCodeActivitySchema,
  ReportCodeActivityProgressSchema,
  StartCodeActivitySchema,
} from "../../schemas/codeActivity.js";

export const CODE_FREE_KIND = "code.free";
export const CODE_FREE_ACTIVITY_TYPE = "code";
export const CODE_FREE_EVENT_PREFIX = "code-activity";

// `route` que o frontend usa no registry de atividades para despachar a view
// do aluno. No backend ele não é consumido hoje — só o guardamos para que o
// envelope carregue o mesmo identificador usado pelo frontend.
export const CODE_FREE_STUDENT_ROUTE = "free";

// A edição livre não tem campos HTML: o aluno edita `sourceCode` cru e o
// rascunho colaborativo é servido por `/draft`, não por markup enriquecido.
export const CODE_FREE_HTML_FIELDS = Object.freeze([]);

// Rótulos alinhados ao texto já usado pelo frontend (`Edição livre`).
export const CODE_FREE_LABELS = Object.freeze({
  "pt-BR": "Edição livre",
  "en-US": "Free editing",
});

// O objeto é INLINED (era `createActivityRealtimeEvents(CODE_FREE_EVENT_PREFIX)`)
// para que o envelope não importe `../../services/activity/...` e sobreviva à
// geração para o frontend. O DONO canônico continua sendo
// `createActivityRealtimeEvents` — o spec do envelope afirma que esta
// constante é byte-a-byte igual ao resultado do helper.
export const CODE_FREE_REALTIME_EVENTS = Object.freeze({
  started: `${CODE_FREE_EVENT_PREFIX}:started`,
  progress: `${CODE_FREE_EVENT_PREFIX}:progress`,
  ended: `${CODE_FREE_EVENT_PREFIX}:ended`,
});

function normalizeKind(value) {
  return String(value || "")
    .trim()
    .toLowerCase();
}

/**
 * Verdadeiro quando `kind` (em qualquer capitalização) casa `CODE_FREE_KIND`.
 *
 * @param {string} kind
 * @returns {boolean}
 */
export function isCodeFreeKind(kind) {
  return normalizeKind(kind) === CODE_FREE_KIND;
}

/**
 * Devolve a lista de campos HTML sujeitos a reescrita de assets/URLs.
 * Retorna `Object.freeze([])` para kinds desconhecidos (nunca `null`).
 *
 * @param {string} kind
 * @returns {readonly string[]}
 */
export function getHtmlFields(kind) {
  if (isCodeFreeKind(kind)) {
    return CODE_FREE_HTML_FIELDS;
  }
  return Object.freeze([]);
}

/**
 * Devolve o mapa `{started,progress,ended}` do prefixo realtime do kind, ou
 * `null` para kinds desconhecidos.
 *
 * @param {string} kind
 * @returns {Readonly<{started: string, progress: string, ended: string}> | null}
 */
export function getRealtimeEvents(kind) {
  if (isCodeFreeKind(kind)) {
    return CODE_FREE_REALTIME_EVENTS;
  }
  return null;
}

// Bloco único de declaração. `defaultActivityRegistry.js` consome este objeto
// para montar o adapter — qualquer adição aqui é automaticamente visível para
// o handler, sem precisar sincronizar manualmente.
export const codeFreeEnvelope = Object.freeze({
  kind: CODE_FREE_KIND,
  activityType: CODE_FREE_ACTIVITY_TYPE,
  labels: CODE_FREE_LABELS,
  studentRoute: CODE_FREE_STUDENT_ROUTE,
  htmlFields: CODE_FREE_HTML_FIELDS,
  realtime: Object.freeze({
    eventPrefix: CODE_FREE_EVENT_PREFIX,
    events: CODE_FREE_REALTIME_EVENTS,
  }),
  schemas: Object.freeze({
    start: StartCodeActivitySchema,
    reportProgress: ReportCodeActivityProgressSchema,
    end: EndCodeActivitySchema,
  }),
});

// Re-exporta os schemas no nível do módulo para o frontend
// (`sync-contracts.mjs`). O DONO continua sendo
// `src/contracts/live-activity.contract.js`.
export {
  EndCodeActivitySchema,
  ReportCodeActivityProgressSchema,
  StartCodeActivitySchema,
};
