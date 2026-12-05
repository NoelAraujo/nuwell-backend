import { CODE_DRAFT_CHANGED_EVENT, codeDraftRoom } from "./codeDraftRoom.js";

/**
 * Emite `code:draft:changed` para a sala privada do documento. A sala contém
 * apenas o aluno dono do rascunho e professores da mesma sessão que tenham
 * feito subscribe no aluno selecionado.
 */
export class CodeDraftBroadcaster {
  constructor({ io = null } = {}) {
    this.io = io;
  }

  emitChanged({ sessionId, activityId, studentId, documento }) {
    if (!this.io) return false;

    this.io
      .to(codeDraftRoom({ sessionId, activityId, studentId }))
      .emit(CODE_DRAFT_CHANGED_EVENT, {
        activityId,
        studentId,
        documento,
      });
    return true;
  }
}

export default CodeDraftBroadcaster;
