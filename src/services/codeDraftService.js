import { AppError } from "../errors/AppError.js";
import { studentIdentityOf } from "../middleware/activityAuth.js";
import { RedisActivityRepository } from "./activity/redisActivityRepository.js";
import { RedisCodeDraftRepository } from "./activity/redisCodeDraftRepository.js";
import { codeDraftRoom } from "./activity/codeDraftRoom.js";
import { isSessionPaused } from "./liveSessionService.js";

const ROLES = new Set(["student", "teacher"]);

/**
 * Tolerância de reconexão do professor. Durante esse intervalo o documento
 * continua reservado ao mesmo `jti`; depois dele volta automaticamente ao aluno.
 */
export const CODE_DRAFT_LEASE_MS = 15_000;

/**
 * Varredura leve do índice Redis. Cada instância tem seu próprio worker; a
 * reivindicação por CAS no sorted set garante que só uma processe cada lease.
 */
export const CODE_DRAFT_LEASE_SWEEP_MS = 1_000;
export const CODE_DRAFT_LEASE_CLAIM_MS = 5_000;
export const CODE_DRAFT_LEASE_SWEEP_LIMIT = 100;

const DRAFT_ERRORS = Object.freeze({
  revision: Object.freeze({
    status: 409,
    code: "E_DRAFT_REVISION",
    message:
      "O rascunho foi alterado por outra pessoa. Recarregue e tente novamente.",
  }),
  locked: Object.freeze({
    status: 409,
    code: "E_DRAFT_LOCKED",
    message: "O rascunho está sendo editado por outra pessoa.",
  }),
  submitted: Object.freeze({
    status: 409,
    code: "E_DRAFT_SUBMITTED",
    message: "O rascunho já foi entregue e não pode mais ser alterado.",
  }),
  role: Object.freeze({
    status: 403,
    code: "E_AUTH",
    message: "Token sem permissao para esta acao",
  }),
  invalid: Object.freeze({
    status: 400,
    code: "E_VALIDATION",
    message: "Comando de rascunho invalido.",
  }),
  missing: Object.freeze({
    status: 404,
    code: "E_NOT_FOUND",
    message: "Rascunho nao encontrado.",
  }),
});

function normalizeId(value) {
  return typeof value === "string" ? value.trim() : "";
}

function teacherIdentityOf(user) {
  return normalizeId(user?.jti);
}

function draftError(reason) {
  const definition = DRAFT_ERRORS[reason] || DRAFT_ERRORS.invalid;
  return new AppError(definition.message, definition.status, definition.code, {
    reason,
  });
}

function isActor(user) {
  return Boolean(
    user &&
    typeof user === "object" &&
    ROLES.has(user.role) &&
    normalizeId(user.sessionId),
  );
}

export class CodeDraftService {
  constructor({
    redis,
    logger = null,
    draftRepository = null,
    activityRepository = null,
    paused = isSessionPaused,
    initialCode = (activity) =>
      activity.mode === "free" ||
      activity.kind === "code.free" ||
      activity.mode === "gaps" ||
      activity.kind === "code.gaps"
        ? activity.payload?.sourceCode || activity.sourceCode || ""
        : "",
    now,
    leaseMs = CODE_DRAFT_LEASE_MS,
    agendar = setTimeout,
    broadcaster = null,
    leaseSweepMs = CODE_DRAFT_LEASE_SWEEP_MS,
    leaseClaimMs = CODE_DRAFT_LEASE_CLAIM_MS,
    leaseSweepLimit = CODE_DRAFT_LEASE_SWEEP_LIMIT,
    intervalar = setInterval,
    cancelarIntervalo = clearInterval,
  } = {}) {
    this.redis = redis;
    this.logger = logger;
    this.now = typeof now === "function" ? now : Date.now;
    this.leaseMs = leaseMs;
    this.agendar = agendar;
    this.broadcaster = broadcaster;
    this.leaseSweepMs = leaseSweepMs;
    this.leaseClaimMs = leaseClaimMs;
    this.leaseSweepLimit = leaseSweepLimit;
    this.intervalar = intervalar;
    this.cancelarIntervalo = cancelarIntervalo;
    this._leaseWorkerAtivo = false;
    this._leaseWorkerTimer = null;
    this._leaseSweepEmAndamento = null;
    this.drafts =
      draftRepository ||
      new RedisCodeDraftRepository({
        redis,
        relogio: this.now,
      });
    this.activities =
      activityRepository ||
      new RedisActivityRepository({
        redis,
        namespace: "code-activity",
      });
    this.isSessionPaused = paused;
    this.initialCode = initialCode;
  }

  assertSession(user, sessionId) {
    if (!isActor(user)) {
      throw AppError.forbidden("Token sem permissao para esta acao", "E_AUTH");
    }

    if (normalizeId(user.sessionId) !== normalizeId(sessionId)) {
      throw AppError.forbidden("Token nao pertence a esta sessao", "E_AUTH");
    }
  }

  /**
   * Identidade do professor validada no token. Sem `jti` não há como saber
   * quem assumiu, então a operação é recusada em vez de aceitar um id do corpo.
   */
  teacherIdentity(user) {
    const identity = teacherIdentityOf(user);
    if (!identity) {
      throw AppError.forbidden("Token sem identidade de professor", "E_AUTH");
    }
    return identity;
  }

  _isTeacherOwner(documento, identity) {
    return (
      documento?.editor === "teacher" &&
      Boolean(identity) &&
      normalizeId(documento.assumidoPor) === normalizeId(identity)
    );
  }

  _emitChanged(identity, documento) {
    try {
      this.broadcaster?.emitChanged?.({
        sessionId: identity.sessionId,
        activityId: identity.activityId,
        studentId: identity.studentId,
        documento,
      });
    } catch (err) {
      this.logger?.warn?.("Falha ao emitir code:draft:changed", {
        error: err?.message,
      });
    }
  }

  /**
   * Devolve ao aluno somente se o documento ainda for do professor esperado e
   * a tolerância realmente tiver expirado. A revisão do comando + CAS impedem
   * que um timer atrasado desfaça uma edição/retomada mais nova.
   */
  async releaseExpiredLease(
    identity,
    { ownerId = null, leaseExpiraEm = null } = {},
  ) {
    const documento = await this.drafts.ler(identity);
    if (!documento || documento.editor !== "teacher") return null;

    const currentOwner = normalizeId(documento.assumidoPor);
    if (!currentOwner) return null;
    if (ownerId && currentOwner !== normalizeId(ownerId)) return null;

    const currentLease = Number.isSafeInteger(documento.leaseExpiraEm)
      ? documento.leaseExpiraEm
      : null;
    if (currentLease === null || currentLease > this.now()) return null;
    if (leaseExpiraEm !== null && currentLease !== leaseExpiraEm) return null;

    const result = await this.drafts.alterar(identity, {
      tipo: "liberar",
      papel: "teacher",
      revisao: documento.revisao,
      atorId: currentOwner,
      somenteSeExpirado: true,
    });
    if (!result.ok) return null;

    this._emitChanged(identity, result.documento);
    return result.documento;
  }

  _scheduleLeaseRelease(identity, ownerId, leaseExpiraEm) {
    const atraso = Math.max(0, leaseExpiraEm - this.now());
    const timer = this.agendar(async () => {
      try {
        await this.releaseExpiredLease(identity, {
          ownerId,
          leaseExpiraEm,
        });
      } catch (err) {
        this.logger?.error?.("Falha ao liberar rascunho após tolerância", {
          error: err?.message,
          ...identity,
        });
      }
    }, atraso);

    // Em produção este timer não deve manter o processo vivo sozinho.
    timer?.unref?.();
    return timer;
  }

  /**
   * Inicia o worker de leases desta instância. A primeira varredura roda logo
   * no boot: se o processo anterior morreu antes do `setTimeout` local, a
   * entrada persistida no Redis é recuperada imediatamente. O intervalo é
   * `unref` para não segurar o processo em testes/shutdown.
   */
  startLeaseWorker({ intervalMs = this.leaseSweepMs } = {}) {
    if (this._leaseWorkerAtivo) return this._leaseWorkerTimer;

    this._leaseWorkerAtivo = true;
    const timer = this.intervalar(() => {
      void this._executarVarreduraSegura();
    }, intervalMs);
    timer?.unref?.();
    this._leaseWorkerTimer = timer ?? null;

    void this._executarVarreduraSegura();
    return this._leaseWorkerTimer;
  }

  stopLeaseWorker() {
    if (!this._leaseWorkerAtivo) return;
    if (this._leaseWorkerTimer) {
      this.cancelarIntervalo?.(this._leaseWorkerTimer);
    }
    this._leaseWorkerTimer = null;
    this._leaseWorkerAtivo = false;
  }

  _executarVarreduraSegura() {
    return this.sweepExpiredLeases().catch((err) => {
      this.logger?.error?.("Falha na varredura de reservas de rascunho", {
        error: err?.message,
      });
      return 0;
    });
  }

  /**
   * Processa uma leva de leases vencidos. O índice garante que só rascunhos
   * com reserva pendente são lidos; a reivindicação evita que duas instâncias
   * liberem/emitam o mesmo lease. Se uma instância cair depois de reivindicar
   * e antes de liberar, o score fica em `agora + claimMs` e a entrada volta a
   * vencer sozinha para a próxima varredura de qualquer instância.
   */
  async sweepExpiredLeases({ limit = this.leaseSweepLimit } = {}) {
    if (this._leaseSweepEmAndamento) return this._leaseSweepEmAndamento;

    const execucao = this._sweepExpiredLeases({ limit });
    this._leaseSweepEmAndamento = execucao;
    try {
      return await execucao;
    } finally {
      if (this._leaseSweepEmAndamento === execucao) {
        this._leaseSweepEmAndamento = null;
      }
    }
  }

  async _sweepExpiredLeases({ limit }) {
    if (typeof this.drafts.listarLeasesVencidos !== "function") return 0;

    const agora = this.now();
    let pendentes;
    try {
      pendentes = await this.drafts.listarLeasesVencidos(agora, {
        limite: limit,
      });
    } catch (err) {
      this.logger?.error?.("Falha ao listar reservas de rascunho vencidas", {
        error: err?.message,
      });
      return 0;
    }

    let liberados = 0;

    for (const pendente of Array.isArray(pendentes) ? pendentes : []) {
      const membro = pendente?.member;
      const identidade = pendente?.identity;
      const leaseExpiraEm = pendente?.leaseExpiraEm;

      if (!membro || !identidade || !Number.isSafeInteger(leaseExpiraEm)) {
        // Entrada velha/corrompida não pode travar o índice para sempre.
        try {
          await this.drafts.removerLease?.(membro);
        } catch (err) {
          this.logger?.warn?.("Falha ao remover lease inválido do índice", {
            error: err?.message,
          });
        }
        continue;
      }

      const agoraDoItem = this.now();
      const claimScore = agoraDoItem + this.leaseClaimMs;
      let reivindicado;

      try {
        // Repositórios de teste/legado podem não implementar o claim; nesse
        // caso o CAS do documento ainda impede liberação/evento duplicado.
        reivindicado =
          typeof this.drafts.reivindicarLease === "function"
            ? await this.drafts.reivindicarLease(
                membro,
                agoraDoItem,
                this.leaseClaimMs,
              )
            : true;
      } catch (err) {
        this.logger?.warn?.("Falha ao reivindicar lease de rascunho", {
          error: err?.message,
          ...identidade,
        });
        continue;
      }

      if (!reivindicado) continue;

      let removerDoIndice = true;
      try {
        const documento = await this.releaseExpiredLease(identidade, {
          leaseExpiraEm,
        });
        if (documento) liberados += 1;
      } catch (err) {
        // Deixa a entrada reivindicada para a próxima varredura; o claim vence
        // sozinho, então uma falha transitória de Redis não perde o lease.
        removerDoIndice = false;
        this.logger?.error?.("Falha ao liberar reserva de rascunho vencida", {
          error: err?.message,
          ...identidade,
        });
      }

      if (!removerDoIndice) continue;

      try {
        await this.drafts.removerLease?.(membro, { score: claimScore });
      } catch (err) {
        this.logger?.warn?.("Falha ao limpar lease processado do índice", {
          error: err?.message,
          ...identidade,
        });
      }
    }

    return liberados;
  }

  /**
   * Chamado no disconnect do socket do professor: mantém editor/revisão e
   * grava a reserva. Só age se o documento ainda estiver sob controle do
   * mesmo `jti` do token.
   */
  async reserveOnDisconnect({
    sessionId,
    activityId,
    user,
    requestedStudentId,
  }) {
    this.assertSession(user, sessionId);
    if (user?.role !== "teacher") return null;

    const ownerId = this.teacherIdentity(user);
    const activity = await this.resolveActivity(sessionId, activityId);
    const studentId = this.resolveStudentId(user, requestedStudentId);
    const identity = this.documentIdentity({
      sessionId: activity.sessionId,
      activityId: activity.id,
      studentId,
    });

    const documento = await this.drafts.ler(identity);
    if (!documento || documento.entregue) return null;
    if (!this._isTeacherOwner(documento, ownerId)) return null;

    const leaseExpiraEm = this.now() + this.leaseMs;
    const command = (revisao) => ({
      tipo: "reservar",
      papel: "teacher",
      revisao,
      atorId: ownerId,
      leaseExpiraEm,
    });

    let result = await this.drafts.alterar(
      identity,
      command(documento.revisao),
    );
    if (!result.ok) {
      const atual = await this.drafts.ler(identity);
      if (!atual || atual.entregue) return null;
      if (!this._isTeacherOwner(atual, ownerId)) return null;
      result = await this.drafts.alterar(identity, command(atual.revisao));
    }
    if (!result.ok) return null;

    this._scheduleLeaseRelease(identity, ownerId, leaseExpiraEm);
    return result.documento;
  }

  /**
   * Chamado no subscribe: se o mesmo professor voltou dentro da tolerância,
   * remove a reserva preservando editor e revisão. Se a tolerância já venceu,
   * libera condicionalmente e emite `code:draft:changed`.
   */
  async resumeControl({ sessionId, activityId, user, requestedStudentId }) {
    this.assertSession(user, sessionId);
    if (user?.role !== "teacher") return null;

    const ownerId = this.teacherIdentity(user);
    const activity = await this.resolveActivity(sessionId, activityId);
    const studentId = this.resolveStudentId(user, requestedStudentId);
    const identity = this.documentIdentity({
      sessionId: activity.sessionId,
      activityId: activity.id,
      studentId,
    });

    const documento = await this.drafts.ler(identity);
    if (!documento || !this._isTeacherOwner(documento, ownerId)) return null;
    if (!Number.isSafeInteger(documento.leaseExpiraEm)) return documento;

    if (documento.leaseExpiraEm <= this.now()) {
      return this.releaseExpiredLease(identity, {
        ownerId,
        leaseExpiraEm: documento.leaseExpiraEm,
      });
    }

    const result = await this.drafts.alterar(identity, {
      tipo: "retomar",
      papel: "teacher",
      revisao: documento.revisao,
      atorId: ownerId,
    });
    return result.ok ? result.documento : null;
  }

  /**
   * Devolve explicitamente o documento antes do professor sair da sala
   * (troca de aluno ou unsubscribe). A condição de editor/revisão + CAS evita
   * sobrescrever uma alteração concorrente.
   */
  async releaseSelection({ sessionId, activityId, user, requestedStudentId }) {
    this.assertSession(user, sessionId);
    if (user?.role !== "teacher") return null;

    const ownerId = this.teacherIdentity(user);
    const activity = await this.resolveActivity(sessionId, activityId);
    const studentId = this.resolveStudentId(user, requestedStudentId);
    const identity = this.documentIdentity({
      sessionId: activity.sessionId,
      activityId: activity.id,
      studentId,
    });

    const documento = await this.drafts.ler(identity);
    if (!documento || !this._isTeacherOwner(documento, ownerId)) return null;

    const result = await this.drafts.alterar(identity, {
      tipo: "liberar",
      papel: "teacher",
      revisao: documento.revisao,
      atorId: ownerId,
    });
    if (!result.ok) return null;

    this._emitChanged(identity, result.documento);
    return result.documento;
  }

  /**
   * A identidade do aluno nunca vem do corpo/query. Para professor, o
   * `studentId` apenas seleciona um documento dentro da sessão do token.
   */
  resolveStudentId(user, requestedStudentId) {
    if (!isActor(user)) {
      throw AppError.forbidden("Token sem permissao para esta acao", "E_AUTH");
    }

    if (user.role === "student") {
      const ownId = normalizeId(studentIdentityOf(user));
      if (!ownId) {
        throw AppError.forbidden("Token sem identidade de aluno", "E_AUTH");
      }

      const requested = normalizeId(requestedStudentId);
      if (requested && requested !== ownId) {
        throw AppError.forbidden(
          "Aluno so pode acessar o proprio rascunho",
          "E_AUTH",
        );
      }
      return ownId;
    }

    const studentId = normalizeId(requestedStudentId);
    if (!studentId) {
      throw AppError.badRequest(
        "studentId e obrigatorio para o professor",
        "E_VALIDATION",
      );
    }
    return studentId;
  }

  async resolveActivity(sessionId, activityId) {
    const normalizedSessionId = normalizeId(sessionId);
    const normalizedActivityId = normalizeId(activityId);

    if (!normalizedSessionId) {
      throw AppError.badRequest("Sessao invalida", "E_VALIDATION");
    }
    if (!normalizedActivityId) {
      throw AppError.badRequest("activityId e obrigatorio", "E_VALIDATION");
    }

    const activity = await this.activities.getActivity(
      normalizedSessionId,
      normalizedActivityId,
    );

    if (!activity || normalizeId(activity.sessionId) !== normalizedSessionId) {
      throw AppError.notFound(
        "Atividade de codigo nao encontrada",
        "E_NOT_FOUND",
      );
    }

    return {
      ...activity,
      id: normalizeId(activity.id) || normalizedActivityId,
      sessionId: normalizedSessionId,
    };
  }

  assertActivityActive(activity) {
    if (activity.status !== "active") {
      throw AppError.conflict(
        "Atividade de codigo nao esta ativa",
        "E_ACTIVITY_ENDED",
      );
    }
  }

  documentIdentity({ sessionId, activityId, studentId }) {
    return { sessionId, activityId, studentId };
  }

  async loadDocument({ sessionId, activityId, user, requestedStudentId }) {
    this.assertSession(user, sessionId);
    const activity = await this.resolveActivity(sessionId, activityId);
    const studentId = this.resolveStudentId(user, requestedStudentId);
    const identity = this.documentIdentity({
      sessionId: activity.sessionId,
      activityId: activity.id,
      studentId,
    });

    let documento = await this.drafts.ler(identity);
    if (!documento) {
      documento = await this.drafts.abrir(identity, this.initialCode(activity));
    }

    return { activity, studentId, documento };
  }

  async applyCommand({
    sessionId,
    activityId,
    user,
    requestedStudentId,
    comando,
  }) {
    this.assertSession(user, sessionId);
    const activity = await this.resolveActivity(sessionId, activityId);
    this.assertActivityActive(activity);
    const studentId = this.resolveStudentId(user, requestedStudentId);

    if (
      user.role === "student" &&
      (await this.isSessionPaused(this.redis, activity.sessionId))
    ) {
      throw AppError.conflict(
        "Sessão pausada pelo professor. Aguarde a retomada para enviar.",
        "E_SESSION_PAUSED",
      );
    }

    const identity = this.documentIdentity({
      sessionId: activity.sessionId,
      activityId: activity.id,
      studentId,
    });

    // O papel é sempre o do token. `papel`, `atorId`, `studentId` e qualquer
    // outro campo enviado no comando são ignorados/sobrescritos aqui.
    const serverCommand = {
      tipo: comando?.tipo,
      revisao: comando?.revisao,
      papel: user.role,
    };
    if (user.role === "teacher") {
      serverCommand.atorId = this.teacherIdentity(user);
    }
    if (comando?.codigo !== undefined) {
      serverCommand.codigo = comando.codigo;
    }

    // Uma reserva vencida não pode continuar bloqueando ninguém só porque o
    // timer ainda não rodou (ex.: evento atrasado do event loop ou processo
    // morto). O worker distribuído também cobre esse caso.
    const liberadoAntes = await this.releaseExpiredLease(identity);
    if (liberadoAntes) {
      if (user.role === "teacher") {
        throw draftError("locked");
      }

      // A liberação só mudou editor/lease; o código continua igual. Se o aluno
      // enviou a revisão que era corrente antes da liberação, aceita a edição
      // sobre a revisão nova sem afrouxar o CAS para revisões realmente velhas.
      if (
        Number.isSafeInteger(liberadoAntes.revisao) &&
        serverCommand.revisao === liberadoAntes.revisao - 1
      ) {
        serverCommand.revisao = liberadoAntes.revisao;
      }
    }

    let result = await this.drafts.alterar(identity, serverCommand);
    if (result.erro === "missing") {
      await this.drafts.abrir(identity, this.initialCode(activity));
      result = await this.drafts.alterar(identity, serverCommand);
    }

    if (!result.ok) {
      throw draftError(result.erro);
    }

    return {
      activity,
      studentId,
      documento: result.documento,
    };
  }

  /**
   * Revalida o token no subscribe, não apenas o `socket.data.user` guardado na
   * conexão. Assim um token revogado/expirado deixa de assinar documentos e a
   * sessão/papel não podem ser trocados por ids do payload.
   */
  async resolveSocketUser({ socket, tokenService }) {
    const connected = socket?.data?.user;
    if (!isActor(connected)) return null;

    const token = socket?.handshake?.auth?.token;
    if (
      typeof token !== "string" ||
      !token ||
      typeof tokenService?.verifyTokenSignature !== "function"
    ) {
      return null;
    }

    try {
      const fresh = tokenService.verifyTokenSignature(token);
      if (!isActor(fresh)) return null;

      if (
        fresh.jti &&
        typeof tokenService.isTokenRevoked === "function" &&
        (await tokenService.isTokenRevoked(fresh.jti))
      ) {
        return null;
      }

      if (
        fresh.role !== connected.role ||
        normalizeId(fresh.sessionId) !== normalizeId(connected.sessionId)
      ) {
        return null;
      }

      return fresh;
    } catch {
      return null;
    }
  }

  async resolveSubscription({ socket, tokenService, payload }) {
    try {
      const user = await this.resolveSocketUser({ socket, tokenService });
      if (!user) {
        return { ok: false, reason: "E_AUTH" };
      }

      const sessionId = normalizeId(user.sessionId);
      const activity = await this.resolveActivity(
        sessionId,
        payload?.activityId,
      );
      this.assertActivityActive(activity);
      const studentId = this.resolveStudentId(user, payload?.studentId);
      // Professor só entra na sala de um documento com identidade de token.
      if (user.role === "teacher") this.teacherIdentity(user);

      return {
        ok: true,
        user,
        sessionId,
        activityId: activity.id,
        studentId,
        room: codeDraftRoom({
          sessionId,
          activityId: activity.id,
          studentId,
        }),
      };
    } catch (err) {
      this.logger?.debug?.("code:draft:subscribe recusado", {
        reason: err?.code || err?.message || "denied",
      });
      return { ok: false, reason: err?.code || "denied" };
    }
  }
}

export { DRAFT_ERRORS };
