import { codeDraftSubscribeSchema } from "../../schemas/socket.js";
import { CodeDraftBroadcaster } from "../activity/codeDraftBroadcaster.js";
import { CodeDraftService } from "../codeDraftService.js";

/**
 * Uma instância de worker por cliente Redis neste processo. O worker é criado
 * no boot do WebSocket, não por socket/conexão.
 */
const leaseWorkers = new WeakMap();

function redisKey(redisClient) {
  return redisClient && typeof redisClient === "object" ? redisClient : null;
}

export function getCodeDraftLeaseService({ redisClient, logger, io = null }) {
  const chave = redisKey(redisClient);
  if (!chave) return null;

  let service = leaseWorkers.get(chave);
  if (!service) {
    service = new CodeDraftService({
      redis: redisClient,
      logger,
      broadcaster: new CodeDraftBroadcaster({ io }),
    });
    leaseWorkers.set(chave, service);
  } else if (io && service.broadcaster) {
    // Em produção há um único `io`; em testes pode haver mais de um por cliente
    // falso. O worker deve emitir no servidor Socket.IO ativo.
    service.broadcaster.io = io;
  }

  return service;
}

/** Chamado uma vez no boot do WebSocket. */
export function startCodeDraftLeaseWorker({
  redisClient,
  logger,
  io = null,
  ...options
} = {}) {
  const service = getCodeDraftLeaseService({ redisClient, logger, io });
  service?.startLeaseWorker(options);
  return service;
}

/** Para testes/shutdown; remove o worker associado ao cliente Redis. */
export function stopCodeDraftLeaseWorker(redisOrOptions = {}) {
  const chave = redisKey(redisOrOptions?.redisClient ?? redisOrOptions);
  if (!chave) return;
  const service = leaseWorkers.get(chave);
  if (!service) return;
  service.stopLeaseWorker();
  leaseWorkers.delete(chave);
}

/**
 * Registra os eventos de assinatura do rascunho:
 *
 * - `code:draft:subscribe`: revalida token/sessão/papel/atividade a cada
 *   chamada. Ids do payload nunca autorizam nada — só selecionam o documento
 *   depois que a sessão e o papel do token foram validados.
 * - `code:draft:unsubscribe`: encerra a assinatura devolvendo antes o documento
 *   que ainda estiver sob controle deste professor.
 * - `disconnect`: mantém a reserva por uma tolerância curta; se o mesmo `jti`
 *   voltar via subscribe nesse prazo, o controle e a revisão são preservados.
 */
export function registerCodeDraftEvents({
  socket,
  redisClient,
  tokenService,
  logger,
  io = null,
  service = null,
}) {
  const draftService =
    service ||
    new CodeDraftService({
      redis: redisClient,
      logger,
      broadcaster: new CodeDraftBroadcaster({ io }),
    });

  const currentUser = () => socket.data?.user;

  function selectionFromSubscription(subscription) {
    return {
      sessionId: subscription.sessionId,
      activityId: subscription.activityId,
      studentId: subscription.studentId,
      room: subscription.room,
    };
  }

  async function leaveRooms() {
    const rooms = Array.isArray(socket.data?.codeDraftRooms)
      ? socket.data.codeDraftRooms
      : [];
    for (const room of rooms) {
      socket.leave?.(room);
    }
    socket.data.codeDraftRooms = [];
    socket.data.codeDraftSelection = null;
  }

  /**
   * Devolve o documento anterior ANTES de sair da sala. Se outra alteração já
   * tiver acontecido, `releaseSelection` falha condicionalmente e nada é
   * sobrescrito.
   */
  async function releaseCurrentSelection(user = currentUser()) {
    const selection = socket.data?.codeDraftSelection;
    if (selection && user?.role === "teacher") {
      await draftService.releaseSelection({
        sessionId: selection.sessionId,
        activityId: selection.activityId,
        user,
        requestedStudentId: selection.studentId,
      });
    }
    await leaveRooms();
  }

  async function switchTo(subscription) {
    const previous = socket.data?.codeDraftSelection;
    const previousRooms = Array.isArray(socket.data?.codeDraftRooms)
      ? socket.data.codeDraftRooms
      : [];

    if (previous && previous.room !== subscription.room) {
      // Devolve o documento anterior antes de sair da sala.
      if (subscription.user.role === "teacher") {
        await draftService.releaseSelection({
          sessionId: previous.sessionId,
          activityId: previous.activityId,
          user: subscription.user,
          requestedStudentId: previous.studentId,
        });
      }
      if (!previousRooms.includes(previous.room)) {
        socket.leave?.(previous.room);
      }
    }

    // Limpa salas antigas (inclusive o array legado `codeDraftRooms`) sem
    // acumular assinaturas. A sala nova é adicionada logo abaixo.
    for (const room of previousRooms) {
      if (room !== subscription.room) socket.leave?.(room);
    }

    socket.data.codeDraftRooms = [subscription.room];
    socket.data.codeDraftSelection = selectionFromSubscription(subscription);
    socket.join(subscription.room);

    // Reconnect do mesmo professor: cancela a reserva sem tocar na revisão.
    if (subscription.user.role === "teacher") {
      await draftService.resumeControl({
        sessionId: subscription.sessionId,
        activityId: subscription.activityId,
        user: subscription.user,
        requestedStudentId: subscription.studentId,
      });
    }
  }

  socket.on("code:draft:subscribe", async (payload) => {
    try {
      const validated = codeDraftSubscribeSchema.parse(payload);

      // O professor pode encerrar a seleção enviando o subscribe sem
      // `studentId`. Nesse caso devolvemos o documento anterior antes de sair.
      if (
        currentUser()?.role === "teacher" &&
        !validated.studentId &&
        socket.data?.codeDraftSelection
      ) {
        await releaseCurrentSelection();
        return;
      }

      const subscription = await draftService.resolveSubscription({
        socket,
        tokenService,
        payload: validated,
      });

      if (!subscription.ok) return;

      await switchTo(subscription);
    } catch (err) {
      logger?.debug?.("code:draft:subscribe invalido", {
        socketId: socket.id,
        errors: err?.errors || err?.message,
      });
    }
  });

  socket.on("code:draft:unsubscribe", async () => {
    try {
      await releaseCurrentSelection();
    } catch (err) {
      logger?.error?.("Falha ao encerrar assinatura do rascunho", {
        socketId: socket.id,
        error: err?.message,
      });
    }
  });

  socket.on("disconnect", async () => {
    const selection = socket.data?.codeDraftSelection;
    const user = currentUser();
    if (!selection || user?.role !== "teacher") return;

    try {
      await draftService.reserveOnDisconnect({
        sessionId: selection.sessionId,
        activityId: selection.activityId,
        user,
        requestedStudentId: selection.studentId,
      });
    } catch (err) {
      logger?.error?.("Falha ao reservar rascunho após disconnect", {
        socketId: socket.id,
        error: err?.message,
      });
    }
  });
}

export default registerCodeDraftEvents;
