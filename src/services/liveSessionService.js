import { AUTH_TOKEN_TTL_SECONDS } from "../contracts/live-activity.contract.js";

/** Chave do estado "pausada" da sessão (string "1" quando pausada). */
export function pausedKey(sessionId) {
  return `session:${sessionId}:paused`;
}

/** Chave-túmulo de sessão reiniciada: impede reentrada pelo código antigo. */
export function endedKey(sessionId) {
  return `session:${sessionId}:ended`;
}

/** JTIs de tokens de aluno emitidos para a sessão (para revogar só alunos). */
export function studentTokensKey(sessionId) {
  return `session:${sessionId}:student-tokens`;
}

export async function isSessionPaused(redis, sessionId) {
  return Boolean(await redis.get(pausedKey(sessionId)));
}

export async function setSessionPaused(redis, sessionId, paused) {
  if (paused) {
    await redis.setEx(pausedKey(sessionId), AUTH_TOKEN_TTL_SECONDS, "1");
  } else {
    await redis.del(pausedKey(sessionId));
  }
  return { sessionId, paused };
}

/**
 * Revoga os tokens de aluno da sessão e fecha os sockets de aluno da sala,
 * mantendo o professor conectado e o mesmo código.
 */
export async function disconnectStudents({
  redis,
  io,
  tokenService,
  sessionId,
}) {
  const jtis = await redis.sMembers(studentTokensKey(sessionId));
  for (const jti of jtis) {
    await tokenService.revokeToken(
      jti,
      "system",
      "teacher disconnected students",
    );
  }
  if (jtis.length) await redis.del(studentTokensKey(sessionId));

  if (io) {
    const room = `session:${sessionId}`;
    const found = await io.in(room).fetchSockets();
    for (const socket of found) {
      if (socket.data?.user?.role === "student") {
        socket.disconnect(true);
      }
    }
  }
  return { sessionId, paused: false, disconnectedStudents: jtis.length };
}

/**
 * Reinicia a sessão: revoga TODOS os tokens do código antigo, fecha todos os
 * sockets da sala e marca o código antigo como encerrado por 4 h. A nova
 * sessão é criada quando o professor pede um token para o código novo.
 */
export async function restartSession({ redis, io, tokenService, sessionId }) {
  const jtis = await redis.sMembers(`session:${sessionId}:tokens`);
  for (const jti of jtis) {
    await tokenService.revokeToken(jti, "system", "session restarted");
  }

  if (io) {
    const room = `session:${sessionId}`;
    const found = await io.in(room).fetchSockets();
    for (const socket of found) {
      socket.disconnect(true);
    }
  }

  await redis.setEx(endedKey(sessionId), AUTH_TOKEN_TTL_SECONDS, "1");
  await Promise.all([
    redis.del(pausedKey(sessionId)),
    redis.del(`session:${sessionId}:tokens`),
    redis.del(studentTokensKey(sessionId)),
    redis.del(`session:${sessionId}`),
  ]);

  return { sessionId, paused: false };
}
