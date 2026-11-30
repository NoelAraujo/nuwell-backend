/**
 * Envelope de atividade: `open-response.text`.
 *
 * Este módulo é a fonte ÚNICA de metadados declarativos da resposta
 * aberta (`kind`, `activityType`, prefixos realtime, schemas Zod, campos
 * HTML sujeitos a reescrita de assets/URLs). `defaultActivityRegistry.js`
 * deve montar o adapter do open-response a partir daqui em vez de
 * redeclarar os objetos.
 *
 * Foi extraído na fatia 2 do veredito `ACTIVITY-ENVELOPE-VERDICT.md` (a
 * primeira fatia foi o quiz). Os valores são copiados do registry atual
 * — qualquer divergência entre o que o registry declarava e o que o
 * handler usa é registrada como `// DRIFT CONHECIDO:`.
 *
 * ## Autocontenção para o frontend (`nuwell-frontend/scripts/sync-contracts.mjs`)
 *
 * Este envelope é gerado para `.ts` no frontend. Para sobreviver à
 * geração sem quebrar com `TS2307`/`TS7006`, o módulo NÃO importa nada
 * de `../../services/...`:
 *  - Os 3 schemas (`StartOpenResponseActivitySchema`,
 *    `ReportOpenResponseSchema`, `EndLiveActivitySchema`) são
 *    **reexportados** (não redefinidos) para que o frontend possa
 *    consumi-los pelo envelope. O DONO canônico continua sendo
 *    `src/contracts/live-activity.contract.js`, e
 *    `src/schemas/codeActivity.js` apenas reexporta. Como o envelope usa
 *    esses schemas também localmente (no objeto `openResponseEnvelope`),
 *    a forma usada é `import … from …; export { … };` — o
 *    `export { … } from` puro não traz os nomes para o escopo local.
 *  - `createActivityRealtimeEvents(prefix)` é um helper puro que monta o
 *    objeto `{started,progress,ended}`; como o envelope só usa a
 *    chamada com `OPEN_RESPONSE_EVENT_PREFIX`, o objeto é **inlined**
 *    aqui. O teste em `src/tests/open-response-envelope-contract.spec.js`
 *    afirma que os dois valores seguem idênticos para que isto não vire
 *    cópia silenciosa.
 *  - Helpers de consulta aceitam `kind: string` (anotado em JSDoc) para o
 *    `tsc` não inferir `any` ao traduzir o `.js` para `.ts`.
 */

import {
  EndLiveActivitySchema,
  ReportOpenResponseSchema,
  StartOpenResponseActivitySchema,
} from "../../schemas/codeActivity.js";

export const OPEN_RESPONSE_KIND = "open-response.text";
export const OPEN_RESPONSE_ACTIVITY_TYPE = "open-response";
export const OPEN_RESPONSE_EVENT_PREFIX = "open-response";

// `route` que o frontend usa no `activityRegistry.ts` para despachar a view
// do aluno. No backend ele não é consumido hoje — só o guardamos para que
// o envelope carregue o mesmo identificador usado pelo frontend
// (`StudentActivityRoute` em `nuwell-frontend/src/activities/activityRegistry.ts`).
export const OPEN_RESPONSE_STUDENT_ROUTE = "open-response";

// Campos HTML sujeitos à reescrita de imagens/URLs/dimensões pelo
// renderizador do frontend. Espelha `slide.openResponse.promptHtml`.
export const OPEN_RESPONSE_HTML_FIELDS = Object.freeze(["promptHtml"]);

// Rótulos para as futuras views do frontend. Os do `activityRegistry.ts`
// (pt-BR/en-US) ficam como autoridade na fatia do frontend; aqui só
// fixamos o ponto de origem do envelope (copiados do `frontend` para não
// divergir silenciosamente quando o `W4A-env4-fe` montar o descritor).
export const OPEN_RESPONSE_LABELS = Object.freeze({
  "pt-BR": "Resposta aberta",
  "en-US": "Open response",
});

// O objeto é INLINED (era `createActivityRealtimeEvents(OPEN_RESPONSE_EVENT_PREFIX)`)
// para que o envelope não importe `../../services/activity/...` e sobreviva
// à geração para o frontend (`sync-contracts.mjs`). O DONO canônico
// continua sendo `createActivityRealtimeEvents` — o spec
// `open-response-envelope-contract.spec.js` afirma que esta constante é
// byte-a-byte igual ao resultado do helper, para detectar drift silencioso.
export const OPEN_RESPONSE_REALTIME_EVENTS = Object.freeze({
  started: `${OPEN_RESPONSE_EVENT_PREFIX}:started`,
  progress: `${OPEN_RESPONSE_EVENT_PREFIX}:progress`,
  ended: `${OPEN_RESPONSE_EVENT_PREFIX}:ended`,
});

function normalizeKind(value) {
  return String(value || "")
    .trim()
    .toLowerCase();
}

/**
 * Verdadeiro quando `kind` (em qualquer capitalização) casa `OPEN_RESPONSE_KIND`.
 *
 * @param {string} kind
 * @returns {boolean}
 */
export function isOpenResponseKind(kind) {
  return normalizeKind(kind) === OPEN_RESPONSE_KIND;
}

// Helpers de consulta — substituem `if (progress.activity.activityType === "open-response")`
// em consumidores.
/**
 * Devolve a lista de campos HTML sujeitos a reescrita de assets/URLs.
 * Retorna `Object.freeze([])` para kinds desconhecidos (nunca `null`).
 *
 * @param {string} kind
 * @returns {readonly string[]}
 */
export function getHtmlFields(kind) {
  if (isOpenResponseKind(kind)) {
    return OPEN_RESPONSE_HTML_FIELDS;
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
  if (isOpenResponseKind(kind)) {
    return OPEN_RESPONSE_REALTIME_EVENTS;
  }
  return null;
}

// Bloco único de declaração. `defaultActivityRegistry.js` consome este
// objeto para montar o adapter — qualquer adição aqui (ex.: `markup`,
// `studentSummary`) é automaticamente visível para o handler, sem
// precisar sincronizar manualmente.
export const openResponseEnvelope = Object.freeze({
  kind: OPEN_RESPONSE_KIND,
  activityType: OPEN_RESPONSE_ACTIVITY_TYPE,
  labels: OPEN_RESPONSE_LABELS,
  studentRoute: OPEN_RESPONSE_STUDENT_ROUTE,
  htmlFields: OPEN_RESPONSE_HTML_FIELDS,
  realtime: Object.freeze({
    eventPrefix: OPEN_RESPONSE_EVENT_PREFIX,
    events: OPEN_RESPONSE_REALTIME_EVENTS,
  }),
  schemas: Object.freeze({
    start: StartOpenResponseActivitySchema,
    reportProgress: ReportOpenResponseSchema,
    end: EndLiveActivitySchema,
  }),
});

// Re-exporta os schemas no nível do módulo para o frontend
// (`sync-contracts.mjs`) — o envelope é gerado para `.ts` e o frontend
// importa diretamente estes nomes. O DONO continua sendo
// `src/contracts/live-activity.contract.js`.
export {
  EndLiveActivitySchema,
  ReportOpenResponseSchema,
  StartOpenResponseActivitySchema,
};
