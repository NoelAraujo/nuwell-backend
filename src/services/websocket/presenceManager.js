const PRESENCE_TTL_SECONDS = 14400;

/**
 * Manages socket room presence, heartbeat records, and connection metadata in Redis.
 */
export class SocketPresenceManager {
  constructor({ redisClient, logger }) {
    this.redisClient = redisClient;
    this.logger = logger;
  }

  getPresenceKey(sessionId) {
    return `presence:session:${sessionId}`;
  }

  /**
   * Joins socket to canonical session rooms and records connection in Redis hash.
   */
  async registerPresence({ socket, sessionId, role }) {
    const room = `session:${sessionId}`;
    socket.join(room);
    if (role === "teacher") {
      socket.join(`${room}:teacher`);
    }

    const presenceKey = this.getPresenceKey(sessionId);
    await this.redisClient.hSet(
      presenceKey,
      socket.id,
      JSON.stringify({ role, connectedAt: Date.now() }),
    );
    await this.redisClient.expire(presenceKey, PRESENCE_TTL_SECONDS);
  }

  /**
   * Removes socket from Redis presence hash.
   */
  async removePresence({ socketId, sessionId }) {
    const presenceKey = this.getPresenceKey(sessionId);
    await this.redisClient.hDel(presenceKey, socketId);
  }

  /**
   * Broadcasts stored professor name to the room or to the connecting student socket.
   */
  async broadcastProfessorNameOnConnect({ socket, sessionId, role, io }) {
    try {
      const room = `session:${sessionId}`;
      const existingMetaStr = await this.redisClient.get(
        `session:${sessionId}`,
      );
      if (!existingMetaStr) return;

      const meta = JSON.parse(existingMetaStr);
      if (!meta.professorName) return;

      const payload = {
        success: true,
        data: { professorName: meta.professorName },
      };

      if (role === "teacher") {
        io.to(room).emit("professor:name-updated", payload);
      } else {
        socket.emit("professor:name-updated", payload);
      }
    } catch (err) {
      this.logger.error(
        "Failed to fetch/broadcast professor name on connection",
        {
          error: err.message,
        },
      );
    }
  }

  /**
   * Checks if at least one teacher socket is still present in the session.
   */
  async hasActiveTeacher(sessionId) {
    const presenceKey = this.getPresenceKey(sessionId);
    const presence = await this.redisClient.hGetAll(presenceKey);
    if (!presence) return false;

    for (const value of Object.values(presence)) {
      try {
        const parsed = JSON.parse(value);
        if (parsed && parsed.role === "teacher") {
          return true;
        }
      } catch {
        // ignore unparseable values
      }
    }
    return false;
  }
}

export default SocketPresenceManager;
