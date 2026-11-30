import { CodeActivityService } from "../codeActivityService.js";
import { OpenResponseActivityService } from "../openResponseActivityService.js";
import { PoolActivityService } from "../poolActivityService.js";
import { QuizActivityService } from "../quizActivityService.js";
import { codeReconstructionEnvelope } from "../../contracts/activities/code-reconstruction.envelope.js";
import { codeTypingEnvelope } from "../../contracts/activities/code-typing.envelope.js";
import { openResponseEnvelope } from "../../contracts/activities/open-response.envelope.js";
import { pollEnvelope } from "../../contracts/activities/poll.envelope.js";
import { quizEnvelope } from "../../contracts/activities/quiz.envelope.js";
import { ActivityRegistry } from "./activityRegistry.js";
// Code.reconstruction: descritor montado a partir do envelope único. Mantemos
// a mesma forma do objeto que `createCodeActivityAdapter("code.reconstruction")`
// produzia antes para que o adapter registrado no `ActivityRegistry` seja
// byte-a-byte equivalente (provado por `activity-registry.spec.js`).
//
// `schemas` e `realtime` vêm do envelope, que é a única fonte da verdade;
// `live-activity.contract.js` continua sendo o DONO dos schemas. Este arquivo
// guarda apenas `kind`, `activityType` e o `createService`.
function createCodeReconstructionActivityAdapter() {
  const { kind, activityType, realtime, schemas } = codeReconstructionEnvelope;
  return {
    kind,
    activityType,
    schemas,
    realtime,
    createService: (dependencies) => new CodeActivityService(dependencies),
  };
}

// Code.typing: descritor montado a partir do envelope único. Mantemos a
// mesma forma do objeto que `createCodeActivityAdapter` produzia antes para
// que o adapter registrado no `ActivityRegistry` seja byte-a-byte equivalente
// (provado por `activity-registry.spec.js`).
//
// `schemas` e `realtime` vêm do envelope, que é a única fonte da verdade;
// `live-activity.contract.js` continua sendo o DONO dos schemas. Este arquivo
// guarda apenas `kind`, `activityType` e o `createService`.
function createCodeTypingActivityAdapter() {
  const { kind, activityType, realtime, schemas } = codeTypingEnvelope;
  return {
    kind,
    activityType,
    schemas,
    realtime,
    createService: (dependencies) => new CodeActivityService(dependencies),
  };
}

// Quiz: descritor montado a partir do envelope único. Mantemos a mesma
// forma do objeto que `createQuizActivityAdapter` produzia antes para que o
// adapter registrado no `ActivityRegistry` seja byte-a-byte equivalente
// (provado por `activity-registry.spec.js`).
function createQuizActivityAdapter() {
  const { kind, activityType, realtime, schemas, studentSummary } =
    quizEnvelope;
  return {
    kind,
    activityType,
    schemas,
    realtime,
    studentSummary,
    createService: (dependencies) => new QuizActivityService(dependencies),
  };
}

// Open-response: descritor montado a partir do envelope único. Mantemos a
// mesma forma do objeto que `createOpenResponseActivityAdapter` produzia
// antes para que o adapter registrado no `ActivityRegistry` seja
// byte-a-byte equivalente (provado por `activity-registry.spec.js`).
//
// Os 3 schemas (`StartOpenResponseActivitySchema`, `ReportOpenResponseSchema`,
// `EndLiveActivitySchema`) eram importados direto de `codeActivity.js` —
// agora vêm pelo envelope, junto com o `realtime.eventPrefix` e os
// `realtime.events` (esta é a única fonte da verdade; `live-activity.contract.js`
// continua sendo o DONO dos schemas).
function createOpenResponseActivityAdapter() {
  const { kind, activityType, realtime, schemas } = openResponseEnvelope;
  return {
    kind,
    activityType,
    schemas,
    realtime,
    createService: (dependencies) =>
      new OpenResponseActivityService(dependencies),
  };
}

// Poll/enquete: descritor montado a partir do envelope único. Mantemos a
// mesma forma do objeto que `createPoolActivityAdapter` produzia antes para
// que o adapter registrado no `ActivityRegistry` seja byte-a-byte
// equivalente (provado por `activity-registry.spec.js`).
//
// Os 3 schemas (`StartPoolActivitySchema`, `ReportPoolAnswerSchema`,
// `EndLiveActivitySchema`) eram importados direto de `codeActivity.js` —
// agora vêm pelo envelope, junto com o `realtime.eventPrefix` e os
// `realtime.events` (esta é a única fonte da verdade; `live-activity.contract.js`
// continua sendo o DONO dos schemas).
function createPoolActivityAdapter() {
  const { kind, activityType, realtime, schemas } = pollEnvelope;
  return {
    kind,
    activityType,
    schemas,
    realtime,
    createService: (dependencies) => new PoolActivityService(dependencies),
  };
}

export function createDefaultActivityRegistry() {
  return new ActivityRegistry()
    .register(createCodeTypingActivityAdapter())
    .register(createCodeReconstructionActivityAdapter())
    .register(createQuizActivityAdapter())
    .register(createOpenResponseActivityAdapter())
    .register(createPoolActivityAdapter());
}
