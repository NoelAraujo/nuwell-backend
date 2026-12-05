import { Server } from "socket.io";
import { createAdapter } from "@socket.io/redis-adapter";
import { config } from "../config/env.js";
import { createRateLimiter } from "../utils/socketRateLimiter.js";
import { createSocketAuthMiddleware } from "./websocket/socketAuthMiddleware.js";
import { SocketPresenceManager } from "./websocket/presenceManager.js";
import { ActivityLifecycleHandler } from "./websocket/activityLifecycleHandler.js";
import { registerSocketEvents } from "./websocket/socketEventRouter.js";
import {
  startCodeDraftLeaseWorker,
  stopCodeDraftLeaseWorker,
} from "./websocket/codeDraftEvents.js";

const ROOM_EMIT_WINDOW_MS = 1000;
const ROOM_EMIT_MAX = 200;

/**
 * Initializes and configures the WebSocket server for real-time engagement.
 * Adheres strictly to the 12-factor cloud-agnostic architecture:
 * - Uses Redis as a Pub/Sub adapter to sync across multiple horizontal replicas.
 * - Forces Ping/Pong timeouts to identify ghost connections.
 * - Injects Capability Tokens explicitly.
 * - Ensures all payloads follow the Zod contract or disconnects immediately.
 *
 * @param {import('http').Server} server - The HTTP raw server instance.
 * @param {Object} container - Di container instance delivering external Redis/Logger/Token bindings.
 * @returns {Server} Instance of Socket.IO `io` server fully configured.
 */
export function setupWebsocket(server, container) {
  const logger = container.getLogger();
  const redisClient = container.getRedis();
  const pubClient = container.getRedisPubClient();
  const subClient = container.getRedisSubClient();
  const tokenService = container.getTokenService();
  const abuseListService = container.getAbuseListService();

  const allowedOrigins = config.CORS_ORIGIN.split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  const io = new Server(server, {
    adapter: createAdapter(pubClient, subClient),
    cors: {
      origin:
        allowedOrigins.length && !allowedOrigins.includes("*")
          ? allowedOrigins
          : "*",
      credentials: true,
    },
    pingInterval: 30000,
    pingTimeout: 5000,
  });

  // O worker de leases é único por processo (não por conexão). Ele varre o
  // índice Redis de reservas pendentes e, no boot, recupera vencimentos que o
  // timer local do processo anterior perdeu.
  startCodeDraftLeaseWorker({ redisClient, logger, io });
  server.once("close", () => {
    stopCodeDraftLeaseWorker({ redisClient });
  });

  // Rate limiters em memória por identidade
  const limiters = {
    studentAnswer: createRateLimiter({ windowMs: 10000, max: 20 }),
    nextSlide: createRateLimiter({ windowMs: 1000, max: 5 }),
    broadcast: createRateLimiter({ windowMs: 60000, max: 10 }),
    professorName: createRateLimiter({ windowMs: 60000, max: 5 }),
    roomEmit: createRateLimiter({
      windowMs: ROOM_EMIT_WINDOW_MS,
      max: ROOM_EMIT_MAX,
    }),
  };

  function emitToRoom(targetRoom, sessionId, event, payload) {
    if (!limiters.roomEmit.isAllowed(sessionId)) {
      return false;
    }
    io.to(targetRoom).emit(event, payload);
    return true;
  }

  // Middleware de Autenticação (Capability Tokens & TRL & Lista de Abuso)
  io.use(
    createSocketAuthMiddleware({
      tokenService,
      abuseListService,
      logger,
    }),
  );

  const presenceManager = new SocketPresenceManager({ redisClient, logger });
  const lifecycleHandler = new ActivityLifecycleHandler({
    redisClient,
    presenceManager,
    logger,
  });

  io.on("connection", async (socket) => {
    const { user } = socket.data;
    const { sessionId, role } = user;
    const room = `session:${sessionId}`;

    logger.info("Socket connected", {
      socketId: socket.id,
      roomId: room,
      role,
    });

    await presenceManager.registerPresence({ socket, sessionId, role });
    await presenceManager.broadcastProfessorNameOnConnect({
      socket,
      sessionId,
      role,
      io,
    });

    socket.on("disconnect", async (reason) => {
      logger.info("Socket disconnected", {
        timestamp: Date.now(),
        socketId: socket.id,
        reason,
      });

      await presenceManager.removePresence({
        socketId: socket.id,
        sessionId,
      });

      if (role === "teacher") {
        lifecycleHandler.scheduleTeacherDisconnectCleanup({
          sessionId,
          io,
          room,
        });
      }
    });

    registerSocketEvents({
      socket,
      io,
      redisClient,
      logger,
      tokenService,
      abuseListService,
      presenceManager,
      emitToRoom,
      limiters,
    });
  });

  return io;
}

export default setupWebsocket;
