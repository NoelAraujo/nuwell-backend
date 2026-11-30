/**
 * Envelope de atividade: `code.reconstruction`.
 *
 * Este módulo é a fonte ÚNICA de metadados declarativos da atividade
 * de reconstrução de código (`kind`, `activityType`, prefixos realtime,
 * schemas Zod, campos HTML sujeitos a reescrita de assets/URLs).
 * `defaultActivityRegistry.js` deve montar o adapter do
 * `code.reconstruction` a partir daqui em vez de redeclarar os objetos
 * via a fábrica genérica `createCodeActivityAdapter`.
 *
 * Os valores são copiados do registry atual — qualquer divergência entre
 * o que o registry declarava e o que o handler usa é registrada como
 * `// DRIFT CONHECIDO:`.
 *
 * ## Autocontenção para o frontend (`nuwell-frontend/scripts/sync-contracts.mjs`)
 *
 * Este envelope é gerado para `.ts` no frontend. Para sobreviver à geração
 * sem quebrar com `TS2307`/`TS7006`, o módulo NÃO importa nada de
 * `../../services/...`:
 *  - Os 3 schemas (`StartCodeActivitySchema`, `ReportCodeActivityProgressSchema`,
 *    `EndCodeActivitySchema`) são **reexportados** (não redefinidos) para
 *    que o frontend possa consumi-los pelo envelope. O DONO canônico
 *    continua sendo `src/contracts/live-activity.contract.js`, e
 *    `src/schemas/codeActivity.js` apenas reexporta. Como o envelope usa
 *    esses schemas também localmente (no objeto `codeReconstructionEnvelope`),
 *    a forma usada é `import … from …; export { … };` — o `export { … } from`
 *    puro não traz os nomes para o escopo local.
 *  - `createActivityRealtimeEvents(prefix)` é um helper puro que monta o
 *    objeto `{started,progress,ended}`; como o envelope só usa a
 *    chamada com `CODE_RECONSTRUCTION_EVENT_PREFIX`, o objeto é **inlined**
 *    aqui. O teste em `src/tests/code-reconstruction-envelope-contract.spec.js`
 *    afirma que os dois valores seguem idênticos para que isto não vire
 *    cópia silenciosa.
 *  - Helpers de consulta aceitam `kind: string` (anotado em JSDoc) para o
 *    `tsc` não inferir `any` ao traduzir o `.js` para `.ts`.
 *
 * ## Cuidado: tipo do `event` no payload
 *
 * O envelope do `code.typing` (`W4A-env6-be`) e este do
 * `code.reconstruction` (`W4A-env7-be`) compartilham o mesmo
 * `eventPrefix` (`code-activity`) e as mesmas 3 fases realtime
 * (`started`/`progress`/`ended`). Isso é intencional — o frontend
 * distingue as duas variantes via `progress.activity.kind` (o
 * `activityType` é `"code"` para as duas). A remoção da fase morta
 * `typing` (W6.9-typing-be) não criou um evento `typing` neste
 * envelope, como também não criou no do `code.typing` — `ACTIVITY_REALTIME_PHASES`
 * continua sendo `["started", "progress", "ended"]`.
 */

import {
  EndCodeActivitySchema,
  ReportCodeActivityProgressSchema,
  StartCodeActivitySchema,
} from "../../schemas/codeActivity.js";

export const CODE_RECONSTRUCTION_KIND = "code.reconstruction";
export const CODE_RECONSTRUCTION_ACTIVITY_TYPE = "code";
export const CODE_RECONSTRUCTION_EVENT_PREFIX = "code-activity";

// `route` que o frontend usa no `activityRegistry.ts` para despachar a view
// do aluno. No backend ele não é consumido hoje — só o guardamos para que
// o envelope carregue o mesmo identificador usado pelo frontend
// (`StudentActivityRoute` em `nuwell-frontend/src/activities/activityRegistry.ts`).
export const CODE_RECONSTRUCTION_STUDENT_ROUTE = "reconstruction";

// Campos HTML sujeitos à reescrita de imagens/URLs/dimensões no pipeline
// de build (`slide-asset-extractor`, `slide-image-dimensions`,
// `slide-url-rewriter`). O `code.reconstruction` não tem campos HTML hoje
// — o aluno reconstrói código a partir de `sourceCode` cru, sem markup rico.
export const CODE_RECONSTRUCTION_HTML_FIELDS = Object.freeze([]);

// Rótulos para as futuras views do frontend. Alinhados ao
// `activityRegistry.ts` do frontend (`Reconstrução` / `Reconstruction`);
// a autoridade final é a fatia do frontend (`W4A-env7-fe`), aqui só
// fixamos o ponto de origem para não divergir silenciosamente quando ela
// montar o descritor.
export const CODE_RECONSTRUCTION_LABELS = Object.freeze({
  "pt-BR": "Reconstrução",
  "en-US": "Reconstruction",
});

// O objeto é INLINED (era `createActivityRealtimeEvents(CODE_RECONSTRUCTION_EVENT_PREFIX)`)
// para que o envelope não importe `../../services/activity/...` e sobreviva
// à geração para o frontend (`sync-contracts.mjs`). O DONO canônico
// continua sendo `createActivityRealtimeEvents` — o spec
// `code-reconstruction-envelope-contract.spec.js` afirma que esta constante
// é byte-a-byte igual ao resultado do helper, para detectar drift silencioso.
export const CODE_RECONSTRUCTION_REALTIME_EVENTS = Object.freeze({
  started: `${CODE_RECONSTRUCTION_EVENT_PREFIX}:started`,
  progress: `${CODE_RECONSTRUCTION_EVENT_PREFIX}:progress`,
  ended: `${CODE_RECONSTRUCTION_EVENT_PREFIX}:ended`,
});

function normalizeKind(value) {
  return String(value || "")
    .trim()
    .toLowerCase();
}

/**
 * Verdadeiro quando `kind` (em qualquer capitalização) casa `CODE_RECONSTRUCTION_KIND`.
 *
 * @param {string} kind
 * @returns {boolean}
 */
export function isCodeReconstructionKind(kind) {
  return normalizeKind(kind) === CODE_RECONSTRUCTION_KIND;
}

// Helpers de consulta — substituem `if (progress.activity.kind === "code.reconstruction")`
// em consumidores.
/**
 * Devolve a lista de campos HTML sujeitos a reescrita de assets/URLs.
 * Retorna `Object.freeze([])` para kinds desconhecidos (nunca `null`).
 *
 * @param {string} kind
 * @returns {readonly string[]}
 */
export function getHtmlFields(kind) {
  if (isCodeReconstructionKind(kind)) {
    return CODE_RECONSTRUCTION_HTML_FIELDS;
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
  if (isCodeReconstructionKind(kind)) {
    return CODE_RECONSTRUCTION_REALTIME_EVENTS;
  }
  return null;
}

// Bloco único de declaração. `defaultActivityRegistry.js` consome este
// objeto para montar o adapter — qualquer adição aqui (ex.: `markup`,
// `studentSummary`) é automaticamente visível para o handler, sem
// precisar sincronizar manualmente.
export const codeReconstructionEnvelope = Object.freeze({
  kind: CODE_RECONSTRUCTION_KIND,
  activityType: CODE_RECONSTRUCTION_ACTIVITY_TYPE,
  labels: CODE_RECONSTRUCTION_LABELS,
  studentRoute: CODE_RECONSTRUCTION_STUDENT_ROUTE,
  htmlFields: CODE_RECONSTRUCTION_HTML_FIELDS,
  realtime: Object.freeze({
    eventPrefix: CODE_RECONSTRUCTION_EVENT_PREFIX,
    events: CODE_RECONSTRUCTION_REALTIME_EVENTS,
  }),
  schemas: Object.freeze({
    start: StartCodeActivitySchema,
    reportProgress: ReportCodeActivityProgressSchema,
    end: EndCodeActivitySchema,
  }),
});

// Re-exporta os schemas no nível do módulo para o frontend
// (`sync-contracts.mjs`) — o envelope é gerado para `.ts` e o frontend
// importa diretamente estes nomes. O DONO continua sendo
// `src/contracts/live-activity.contract.js`.
export {
  EndCodeActivitySchema,
  ReportCodeActivityProgressSchema,
  StartCodeActivitySchema,
};
