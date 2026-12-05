/**
 * Nome canônico do evento emitido pelo servidor quando um documento de
 * rascunho muda depois do CAS confirmado no Redis.
 */
export const CODE_DRAFT_CHANGED_EVENT = "code:draft:changed";

/**
 * Sala privada de um documento. Só entra nela quem passou pela revalidação do
 * handler de subscribe (token, papel, sessão e atividade); o prefixo inclui a
 * sessão para que a sala nunca cruze sessões.
 */
export function codeDraftRoom({ sessionId, activityId, studentId } = {}) {
  const parts = [sessionId, activityId, studentId].map((part) =>
    encodeURIComponent(String(part ?? "").trim()),
  );
  return `code-draft:${parts.join(":")}`;
}
