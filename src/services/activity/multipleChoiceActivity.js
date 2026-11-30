export function sanitizeOptions(options = []) {
  return options.map((option) => ({ id: option.id, text: option.text }));
}

export function summarizeMultipleChoiceAnswers(activity, students) {
  const optionCounts = Object.fromEntries(
    activity.options.map((option) => [option.id, 0]),
  );
  const answers = students.filter(
    (student) => student.status === "answered" && student.optionId,
  );
  for (const answer of answers) {
    optionCounts[answer.optionId] = (optionCounts[answer.optionId] || 0) + 1;
  }
  return {
    optionCounts,
    totalAnswered: answers.length,
    totalStudents: students.length,
  };
}

export function buildMultipleChoiceActivity({
  id,
  sessionId,
  activityType,
  kind,
  payload,
  now,
}) {
  return {
    id,
    sessionId,
    sessionCode: sessionId,
    activityType,
    kind,
    title: payload.slideTitle,
    lessonId: payload.lessonId || null,
    slideId: payload.slideId,
    slideTitle: payload.slideTitle,
    activityKey: payload.activityKey || payload.slideId,
    question: payload.question,
    questionHtml: payload.questionHtml || "",
    options: sanitizeOptions(payload.options),
    durationSeconds: payload.durationSeconds,
    maxStudents: payload.maxStudents || 45,
    startedAt: now,
    endsAt: now + payload.durationSeconds * 1000,
    status: "active",
  };
}

export function sanitizeMultipleChoiceActivity(
  activity,
  { includeCorrectAnswer = false } = {},
) {
  const correctIndex = includeCorrectAnswer ? activity.correctIndex : undefined;
  const correctOptionId =
    typeof correctIndex === "number"
      ? activity.options[correctIndex]?.id
      : undefined;
  return {
    id: activity.id,
    sessionId: activity.sessionId,
    sessionCode: activity.sessionCode,
    activityType: activity.activityType,
    kind: activity.kind,
    title: activity.title,
    payload: {
      activityKey: activity.activityKey,
      question: activity.question,
      questionHtml: activity.questionHtml || undefined,
      options: sanitizeOptions(activity.options),
      ...(typeof correctIndex === "number" ? { correctIndex } : {}),
      ...(correctOptionId ? { correctOptionId } : {}),
    },
    lessonId: activity.lessonId || null,
    slideId: activity.slideId,
    slideTitle: activity.slideTitle,
    activityKey: activity.activityKey,
    durationSeconds: activity.durationSeconds,
    maxStudents: activity.maxStudents,
    startedAt: activity.startedAt,
    endsAt: activity.endsAt,
    status: activity.status,
    ...(activity.endedAt ? { endedAt: activity.endedAt } : {}),
  };
}

/**
 * Resolve a multiple-choice activity: se `activityId` foi passado, busca pelo
 * id; senão pega a atividade ativa da sessão e filtra pelo `kind`. Idêntico
 * entre quiz e enquete, exceto pela string de `kind`.
 *
 * @returns {Promise<object|null>}
 */
export async function resolveMultipleChoiceActivity(
  repository,
  sessionId,
  activityId,
  kind,
) {
  if (activityId) {
    return repository.getActivity(sessionId, activityId);
  }
  const activeActivity = await repository.getActiveActivity(sessionId);
  return activeActivity?.kind === kind ? activeActivity : null;
}

/**
 * Lista os progressos de alunos já ordenados por nome (locale-aware). Mesmo
 * critério usado por quiz, enquete e qualquer outra família que adote o
 * helper de múltipla escolha.
 */
export async function listSortedStudents(repository, sessionId, activityId) {
  const students = await repository.listStudentProgress(sessionId, activityId);
  return students.sort((first, second) =>
    first.studentName.localeCompare(second.studentName),
  );
}

/**
 * Marca presença (`status: "connected"`) sem rebaixar um registro que já esteja
 * em um dos `protectedStatuses` — delega ao script Lua atômico de
 * `saveStudentProgressUnlessStatus` no repositório. Usado por quiz e enquete
 * no caminho `join`; a guarda atômica é o piso que impede o overwrite de uma
 * resposta que chegou concorrente (ver `multipleChoiceActivity.spec.js`
 * e o teste análogo em `openResponseActivityService.spec.js:134`).
 */
export async function markPresenceUnlessAnswered(
  repository,
  sessionId,
  activityId,
  { studentId, studentName },
  now,
) {
  return repository.saveStudentProgressUnlessStatus(
    sessionId,
    activityId,
    studentId,
    {
      studentId,
      studentName,
      status: "connected",
      updatedAt: now,
    },
    ["answered"],
  );
}

/**
 * Monta o registro de resposta do aluno. Inclui `answerIndex` apenas quando
 * `includeAnswerIndex === true` — o quiz precisa (regravação idempotente via
 * índice), a enquete não (o `optionId` basta, e o índice é só ruído no
 * payload). O envelope público da resposta (`optionId`, `status`, `answeredAt`,
 * `updatedAt`) é preservado nos dois casos.
 */
export function composeMultipleChoiceAnswer({
  studentId,
  studentName,
  option,
  optionIndex,
  existingAnswer,
  now,
  includeAnswerIndex = false,
}) {
  return {
    studentId,
    studentName,
    optionId: option.id,
    ...(includeAnswerIndex ? { answerIndex: optionIndex } : {}),
    status: "answered",
    answeredAt: existingAnswer?.answeredAt || now,
    updatedAt: now,
  };
}
