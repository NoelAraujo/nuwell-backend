/**
 * Envelope de atividade: `poll.multiple-choice`.
 *
 * Este módulo é a fonte ÚNICA de metadados declarativos do poll/enquete
 * (`kind`, `activityType`, prefixos realtime, schemas Zod, campos HTML
 * sujeitos a reescrita de assets/URLs). `defaultActivityRegistry.js` deve
 * montar o adapter do poll a partir daqui em vez de redeclarar os objetos.
 *
 * Foi extraído na fatia 3 do veredito `ACTIVITY-ENVELOPE-VERDICT.md` (a
 * primeira fatia foi o quiz; a segunda foi o open-response). Os valores
 * são copiados do registry atual — qualquer divergência entre o que o
 * registry declarava e o que o handler usa é registrada como
 * `// DRIFT CONHECIDO:`.
 *
 * ## Autocontenção para o frontend (`nuwell-frontend/scripts/sync-contracts.mjs`)
 *
 * Este envelope é gerado para `.ts` no frontend. Para sobreviver à geração
 * sem quebrar com `TS2307`/`TS7006`, o módulo NÃO importa nada de
 * `../../services/...`:
 *  - Os 3 schemas (`StartPoolActivitySchema`, `ReportPoolAnswerSchema`,
 *    `EndLiveActivitySchema`) são **reexportados** (não redefinidos) para
 *    que o frontend possa consumi-los pelo envelope. O DONO canônico
 *    continua sendo `src/contracts/live-activity.contract.js`, e
 *    `src/schemas/codeActivity.js` apenas reexporta. Como o envelope usa
 *    esses schemas também localmente (no objeto `pollEnvelope`), a forma
 *    usada é `import … from …; export { … };` — o `export { … } from`
 *    puro não traz os nomes para o escopo local.
 *  - `createActivityRealtimeEvents(prefix)` é um helper puro que monta o
 *    objeto `{started,progress,ended}`; como o envelope só usa a
 *    chamada com `POLL_EVENT_PREFIX`, o objeto é **inlined** aqui. O
 *    teste em `src/tests/poll-envelope-contract.spec.js` afirma que os
 *    dois valores seguem idênticos para que isto não vire cópia
 *    silenciosa.
 *  - Helpers de consulta aceitam `kind: string` (anotado em JSDoc) para o
 *    `tsc` não inferir `any` ao traduzir o `.js` para `.ts`.
 */

import {
  EndLiveActivitySchema,
  ReportPoolAnswerSchema,
  StartPoolActivitySchema,
} from "../../schemas/codeActivity.js";

export const POLL_KIND = "poll.multiple-choice";
export const POLL_ACTIVITY_TYPE = "pool";
export const POLL_EVENT_PREFIX = "pool";

// `route` que o frontend usa no `activityRegistry.ts` para despachar a view
// do aluno. No backend ele não é consumido hoje — só o guardamos para que
// o envelope carregue o mesmo identificador usado pelo frontend
// (`StudentActivityRoute` em `nuwell-frontend/src/activities/activityRegistry.ts`).
export const POLL_STUDENT_ROUTE = "pool";

// Campos HTML sujeitos à reescrita de imagens/URLs/dimensões pelo
// renderizador do frontend. Espelha `slide.pool.questionHtml`.
export const POLL_HTML_FIELDS = Object.freeze(["questionHtml"]);

// Rótulos para as futuras views do frontend. Copiados do
// `activityRegistry.ts` do frontend (`Enquete` / `Poll`) — a autoridade
// final é a fatia do frontend (`W4A-env4-fe`); aqui só fixamos o ponto de
// origem para não divergir silenciosamente quando ela montar o descritor.
export const POLL_LABELS = Object.freeze({
  "pt-BR": "Enquete",
  "en-US": "Poll",
});

// O objeto é INLINED (era `createActivityRealtimeEvents(POLL_EVENT_PREFIX)`)
// para que o envelope não importe `../../services/activity/...` e sobreviva
// à geração para o frontend (`sync-contracts.mjs`). O DONO canônico
// continua sendo `createActivityRealtimeEvents` — o spec
// `poll-envelope-contract.spec.js` afirma que esta constante é byte-a-byte
// igual ao resultado do helper, para detectar drift silencioso.
export const POLL_REALTIME_EVENTS = Object.freeze({
  started: `${POLL_EVENT_PREFIX}:started`,
  progress: `${POLL_EVENT_PREFIX}:progress`,
  ended: `${POLL_EVENT_PREFIX}:ended`,
});

function normalizeKind(value) {
  return String(value || "")
    .trim()
    .toLowerCase();
}

/**
 * Verdadeiro quando `kind` (em qualquer capitalização) casa `POLL_KIND`.
 *
 * @param {string} kind
 * @returns {boolean}
 */
export function isPollKind(kind) {
  return normalizeKind(kind) === POLL_KIND;
}

// Helpers de consulta — substituem `if (progress.activity.activityType === "pool")`
// em consumidores.
/**
 * Devolve a lista de campos HTML sujeitos a reescrita de assets/URLs.
 * Retorna `Object.freeze([])` para kinds desconhecidos (nunca `null`).
 *
 * @param {string} kind
 * @returns {readonly string[]}
 */
export function getHtmlFields(kind) {
  if (isPollKind(kind)) {
    return POLL_HTML_FIELDS;
  }
  return Object.freeze([]);
}

/**
 * Devolve o mapa `{started,progress,ended}` do prefixo realtime do
 * kind, ou `null` para kinds desconhecidos.
 *
 * @param {string} kind
 * @returns {Readonly<{started: string, progress: string, ended: string}> | null}
 */
export function getRealtimeEvents(kind) {
  if (isPollKind(kind)) {
    return POLL_REALTIME_EVENTS;
  }
  return null;
}

// Bloco único de declaração. `defaultActivityRegistry.js` consome este
// objeto para montar o adapter — qualquer adição aqui (ex.: `markup`,
// `studentSummary`) é automaticamente visível para o handler, sem
// precisar sincronizar manualmente.
export const pollEnvelope = Object.freeze({
  kind: POLL_KIND,
  activityType: POLL_ACTIVITY_TYPE,
  labels: POLL_LABELS,
  studentRoute: POLL_STUDENT_ROUTE,
  htmlFields: POLL_HTML_FIELDS,
  realtime: Object.freeze({
    eventPrefix: POLL_EVENT_PREFIX,
    events: POLL_REALTIME_EVENTS,
  }),
  schemas: Object.freeze({
    start: StartPoolActivitySchema,
    reportProgress: ReportPoolAnswerSchema,
    end: EndLiveActivitySchema,
  }),
});

// Re-exporta os schemas no nível do módulo para o frontend
// (`sync-contracts.mjs`) — o envelope é gerado para `.ts` e o frontend
// importa diretamente estes nomes. O DONO continua sendo
// `src/contracts/live-activity.contract.js`.
export {
  EndLiveActivitySchema,
  ReportPoolAnswerSchema,
  StartPoolActivitySchema,
};
