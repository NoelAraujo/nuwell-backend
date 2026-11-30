/**
 * Envelope de atividade: `quiz.multiple-choice`.
 *
 * Este módulo é a fonte ÚNICA de metadados declarativos do quiz
 * (`kind`, `activityType`, prefixos realtime, schemas Zod, campos HTML
 * sujeitos a reescrita de assets/URLs). `defaultActivityRegistry.js` deve
 * montar o adapter do quiz a partir daqui em vez de redeclarar os objetos.
 *
 * Foi extraído na fatia 1 do veredito `ACTIVITY-ENVELOPE-VERDICT.md`. Os
 * valores são copiados do registry atual — qualquer divergência entre o
 * que o registry declarava e o que o handler usa é registrada como
 * `// DRIFT CONHECIDO:`.
 *
 * ## Autocontenção para o frontend (`nuwell-frontend/scripts/sync-contracts.mjs`)
 *
 * Este envelope é gerado para `.ts` no frontend. Para sobreviver à geração
 * sem quebrar com `TS2307`/`TS7006`, o módulo NÃO importa nada de
 * `../../services/...`:
 * - Os 3 schemas (`StartQuizActivitySchema`, `ReportQuizAnswerSchema`,
 *   `EndLiveActivitySchema`) são **reexportados** (não redefinidos) para que
 *   o frontend possa consumi-los pelo envelope. O DONO canônico continua
 *   sendo `src/contracts/live-activity.contract.js`, e
 *   `src/schemas/codeActivity.js` apenas reexporta. Como o envelope usa
 *   esses schemas também localmente (no objeto `quizEnvelope`), a forma
 *   usada é `import … from …; export { … };` — o `export { … } from`
 *   puro não traz os nomes para o escopo local.
 * - `createActivityRealtimeEvents(prefix)` é um helper puro que monta o
 *   objeto `{started,progress,ended}`; como o envelope só usa a
 *   chamada com `QUIZ_EVENT_PREFIX`, o objeto é **inlined** aqui. O
 *   teste em `src/tests/quiz-envelope-contract.spec.js` afirma que os
 *   dois valores seguem idênticos para que isto não vire cópia silenciosa.
 * - Helpers de consulta aceitam `kind: string` (anotado em JSDoc) para o
 *   `tsc` não inferir `any` ao traduzir o `.js` para `.ts`.
 */

import {
  EndLiveActivitySchema,
  ReportQuizAnswerSchema,
  StartQuizActivitySchema,
} from "../../schemas/codeActivity.js";

export const QUIZ_KIND = "quiz.multiple-choice";
export const QUIZ_ACTIVITY_TYPE = "quiz";
export const QUIZ_EVENT_PREFIX = "quiz";

// `route` que o frontend usa no `activityRegistry.ts` para despachar a view do
// aluno. No backend ele não é consumido hoje — só o guardamos para que o
// envelope carregue o mesmo identificador usado pelo frontend.
export const QUIZ_STUDENT_ROUTE = "quiz";

// Campos HTML sujeitos à reescrita de imagens/URLs/dimensões no pipeline de
// build (`slide-asset-extractor`, `slide-image-dimensions`,
// `slide-url-rewriter`). Copiado da veredito §1: `slide.quiz.questionHtml`.
export const QUIZ_HTML_FIELDS = Object.freeze(["questionHtml"]);

// Rótulos para as futuras views do frontend. Os do `activityRegistry.ts`
// (pt-BR/en-US) ficam como autoridade na fatia do frontend; aqui só fixamos
// o ponto de origem do envelope.
export const QUIZ_LABELS = Object.freeze({
  "pt-BR": "Quiz de múltipla escolha",
  "en-US": "Multiple-choice quiz",
});

// O objeto é INLINED (era `createActivityRealtimeEvents(QUIZ_EVENT_PREFIX)`)
// para que o envelope não importe `../../services/activity/...` e sobreviva à
// geração para o frontend (`sync-contracts.mjs`). O DONO canônico continua
// sendo `createActivityRealtimeEvents` — o spec
// `quiz-envelope-contract.spec.js` afirma que esta constante é byte-a-byte
// igual ao resultado do helper, para detectar drift silencioso.
export const QUIZ_REALTIME_EVENTS = Object.freeze({
  started: `${QUIZ_EVENT_PREFIX}:started`,
  progress: `${QUIZ_EVENT_PREFIX}:progress`,
  ended: `${QUIZ_EVENT_PREFIX}:ended`,
});

// Forma do `summary` retornado por `cleanLiveProgressForStudent` para o quiz.
// Igual ao que o controller produz hoje (compartilhado com `pool`).
// `Object.freeze` impede mutação acidental; cada chamada abaixo devolve uma
// cópia rasa incluindo um `optionCounts` novo, para que dois consumidores não
// compartilhem o mesmo dicionário.
export const QUIZ_STUDENT_SUMMARY = Object.freeze({
  optionCounts: Object.freeze({}),
  totalAnswered: 0,
  totalStudents: 0,
});

function normalizeKind(value) {
  return String(value || "")
    .trim()
    .toLowerCase();
}

/**
 * Verdadeiro quando `kind` (em qualquer capitalização) casa `QUIZ_KIND`.
 *
 * @param {string} kind
 * @returns {boolean}
 */
export function isQuizKind(kind) {
  return normalizeKind(kind) === QUIZ_KIND;
}

// Helpers de consulta — substituem `if (slide.quiz)` /
// `if (progress.activity.activityType === "quiz")` em consumidores.
/**
 * Devolve a lista de campos HTML sujeitos a reescrita de assets/URLs.
 * Retorna `Object.freeze([])` para kinds desconhecidos (nunca `null`).
 *
 * @param {string} kind
 * @returns {readonly string[]}
 */
export function getHtmlFields(kind) {
  if (isQuizKind(kind)) {
    return QUIZ_HTML_FIELDS;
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
  if (isQuizKind(kind)) {
    return QUIZ_REALTIME_EVENTS;
  }
  return null;
}

/**
 * Devolve uma CÓPIA rasa da forma do `summary` por aluno para `kind`. Cada
 * chamada devolve um objeto novo (`optionCounts: {}` em particular) para
 * que dois consumidores não compartilhem o mesmo dicionário.
 *
 * @param {string} kind
 * @returns {{ optionCounts: Record<string, number>, totalAnswered: number, totalStudents: number } | null}
 */
export function getStudentSummaryShape(kind) {
  if (isQuizKind(kind)) {
    return {
      ...QUIZ_STUDENT_SUMMARY,
      optionCounts: {},
    };
  }
  return null;
}

// Bloco único de declaração. `defaultActivityRegistry.js` consome este
// objeto para montar o adapter — qualquer adição aqui (ex.: `markup`,
// `student.progressUnit`) é automaticamente visível para o handler, sem
// precisar sincronizar manualmente.
export const quizEnvelope = Object.freeze({
  kind: QUIZ_KIND,
  activityType: QUIZ_ACTIVITY_TYPE,
  labels: QUIZ_LABELS,
  studentRoute: QUIZ_STUDENT_ROUTE,
  htmlFields: QUIZ_HTML_FIELDS,
  realtime: Object.freeze({
    eventPrefix: QUIZ_EVENT_PREFIX,
    events: QUIZ_REALTIME_EVENTS,
  }),
  studentSummary: QUIZ_STUDENT_SUMMARY,
  schemas: Object.freeze({
    start: StartQuizActivitySchema,
    reportProgress: ReportQuizAnswerSchema,
    end: EndLiveActivitySchema,
  }),
});

// Re-exporta os schemas no nível do módulo para o frontend
// (`sync-contracts.mjs`) — o envelope é gerado para `.ts` e o frontend
// importa diretamente estes nomes. O DONO continua sendo
// `src/contracts/live-activity.contract.js`.
export {
  EndLiveActivitySchema,
  ReportQuizAnswerSchema,
  StartQuizActivitySchema,
};
