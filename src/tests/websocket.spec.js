import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createServer } from "http";
import { io as Client } from "socket.io-client";
import { setupWebsocket } from "../services/websocket.js";
import { container } from "../config/container.js";
import { vi } from "vitest";

function waitForSocketEvent(socket, eventName, timeoutMs = 1000) {
  return new Promise((resolve, reject) => {
    const onEvent = (...args) => {
      clearTimeout(timeoutId);
      resolve(args);
    };

    const timeoutId = setTimeout(() => {
      socket.off(eventName, onEvent);
      reject(new Error(`Timed out waiting for ${eventName}`));
    }, timeoutMs);

    socket.once(eventName, onEvent);
  });
}

vi.mock("redis", () => {
  const store = new Map();
  const lists = new Map();
  const hashes = new Map();

  const mockClient = {
    isOpen: true,
    connect: vi.fn(),
    on: vi.fn(),
    quit: vi.fn(),
    duplicate: vi.fn(function () {
      return { ...mockClient };
    }),
    ping: vi.fn().mockResolvedValue("PONG"),
    setEx: vi.fn(async (k, ttl, v) => store.set(k, v)),
    get: vi.fn(async (k) => store.get(k) || null),
    del: vi.fn(async (k) => store.delete(k)),
    incr: vi.fn(async (k) => {
      const next = (parseInt(store.get(k) || "0", 10) || 0) + 1;
      store.set(k, String(next));
      return next;
    }),
    hSet: vi.fn(async (k, f, v) => {
      if (!hashes.has(k)) hashes.set(k, new Map());
      hashes.get(k).set(f, v);
    }),
    hDel: vi.fn(async (k, f) => {
      if (hashes.has(k)) hashes.get(k).delete(f);
    }),
    hGetAll: vi.fn(async (k) => {
      const h = hashes.get(k);
      return h ? Object.fromEntries(h) : {};
    }),
    rPush: vi.fn(async (k, v) => {
      if (!lists.has(k)) lists.set(k, []);
      lists.get(k).push(v);
    }),
    lRange: vi.fn(async (k, _s, _e) => {
      return lists.get(k) || [];
    }),
    lTrim: vi.fn(async (_k, _s, _e) => {
      // No-op sufficient for test purposes (list never exceeds the cap here).
    }),
    expire: vi.fn(async (_k, _ttl) => true),
    subscribe: vi.fn(),
    unsubscribe: vi.fn(),
    publish: vi.fn(),
    pSubscribe: vi.fn(),
    pUnsubscribe: vi.fn(),
  };

  return {
    createClient: vi.fn(() => mockClient),
  };
});

describe("Phase 6: Engine Real-time (WebSockets)", () => {
  let io, server, clientSocket1, clientSocket2;
  let redisClient;
  let port;
  let teacherToken, student1Token, student2Token;

  beforeAll(async () => {
    // Setup Mock Redis
    redisClient = container.getRedis();
    if (!redisClient.isOpen) await redisClient.connect();

    // We also need Pub/Sub connection
    const pub = container.getRedisPubClient();
    const sub = container.getRedisSubClient();
    if (!pub.isOpen) await pub.connect();
    if (!sub.isOpen) await sub.connect();

    server = createServer();
    io = setupWebsocket(server, container);

    await new Promise((resolve) => {
      server.listen(0, () => {
        port = server.address().port;
        resolve();
      });
    });

    const tokenService = container.getTokenService();

    teacherToken = tokenService.createCapabilityToken({
      sessionId: "session-123",
      role: "teacher",
    });
    student1Token = tokenService.createCapabilityToken({
      sessionId: "session-123",
      role: "student",
    });
    student2Token = tokenService.createCapabilityToken({
      sessionId: "session-123",
      role: "student",
    });
  });

  afterAll(async () => {
    if (clientSocket1) clientSocket1.disconnect();
    if (clientSocket2) clientSocket2.disconnect();
    io.close();
    server.close();
  });

  it("Middleware rejeita conexão sem token", async () => {
    const client = Client(`http://localhost:${port}`);

    try {
      const [err] = await waitForSocketEvent(client, "connect_error");
      expect(["Authentication error", "xhr poll error"]).toContain(err.message);
    } finally {
      client.disconnect();
    }
  });

  it("Conecta e registra no Redis corretamente", async () => {
    clientSocket1 = Client(`http://localhost:${port}`, {
      auth: { token: student1Token },
    });

    await waitForSocketEvent(clientSocket1, "connect");

    expect(clientSocket1.connected).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 50));

    const presences = await redisClient.hGetAll("presence:session:session-123");
    expect(Object.keys(presences).length).toBe(1);
  });

  it("Conecta segundo cliente com sucesso", async () => {
    clientSocket2 = Client(`http://localhost:${port}`, {
      auth: { token: student2Token },
    });

    await waitForSocketEvent(clientSocket2, "connect");
    expect(clientSocket2.connected).toBe(true);
  });

  it("student:answer é validado, armazenado e emitido (Zod & Redis & Socket)", async () => {
    // Gate: só aceita resposta se houver uma atividade de resposta aberta ativa.
    await redisClient.setEx(
      "live-activity:session:session-123:active",
      14400,
      JSON.stringify({
        id: "open-activity-1",
        sessionId: "session-123",
        status: "active",
        kind: "open-response.text",
      }),
    );

    const teacherClient = Client(`http://localhost:${port}`, {
      auth: { token: teacherToken },
    });
    await waitForSocketEvent(teacherClient, "connect");

    try {
      const updatePromise = waitForSocketEvent(teacherClient, "update");

      clientSocket1.emit("student:answer", {
        questionId: "123e4567-e89b-12d3-a456-426614174000",
        answer: "A",
        timestamp: Date.now(),
      });

      const [res] = await updatePromise;
      expect(res.success).toBe(true);
      expect(res.data.event).toBe("student:answer");
      expect(res.data.payload.questionId).toBe(
        "123e4567-e89b-12d3-a456-426614174000",
      );

      const answers = await redisClient.lRange(
        "session:session-123:answers",
        0,
        -1,
      );
      expect(answers.length).toBeGreaterThan(0);
    } finally {
      teacherClient.disconnect();
    }
  });

  it("Zod rejeita evento com payload inválido e descarta em silêncio (sem desconectar)", async () => {
    // Enviar dados mal formatados: puni-lo com desconexão prejudicaria
    // corridas legítimas (aluno respondendo no instante em que a atividade
    // termina), então o payload deve ser apenas descartado.
    clientSocket1.emit("student:answer", {
      invalid: "data",
    });

    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(clientSocket1.connected).toBe(true);
  });

  it("teacher:broadcast envia para todos na room", async () => {
    const teacherClient = Client(`http://localhost:${port}`, {
      auth: { token: teacherToken },
    });

    try {
      await waitForSocketEvent(teacherClient, "connect");
      const broadcastPromise = waitForSocketEvent(clientSocket2, "broadcast");

      teacherClient.emit("teacher:broadcast", {
        message: "Hello class",
        type: "info",
        timestamp: Date.now(),
      });

      const [res] = await broadcastPromise;
      expect(res.success).toBe(true);
      expect(res.data.type).toBe("info");
    } finally {
      teacherClient.disconnect();
    }
  });

  it("teacher:update-professor-name atualiza Redis e envia para todos na room", async () => {
    const teacherClient = Client(`http://localhost:${port}`, {
      auth: { token: teacherToken },
    });

    try {
      await waitForSocketEvent(teacherClient, "connect");
      const nameUpdatedPromise = waitForSocketEvent(
        clientSocket2,
        "professor:name-updated",
      );

      // Set initial meta in Redis mock store
      await redisClient.setEx(
        "session:session-123",
        14400,
        JSON.stringify({ professorName: "Old Name" }),
      );

      teacherClient.emit("teacher:update-professor-name", {
        name: "New Name",
      });

      const [res] = await nameUpdatedPromise;
      expect(res.success).toBe(true);
      expect(res.data.professorName).toBe("New Name");

      const meta = JSON.parse(await redisClient.get("session:session-123"));
      expect(meta.professorName).toBe("New Name");
    } finally {
      teacherClient.disconnect();
    }
  });

  it("Simula falha/reconnect no Redis e garante que o app não crasha (Adapter Auto-Reconnect)", () => {
    const pub = container.getRedisPubClient();
    // Verifica se os handlers de error/reconnect foram efetivamente atrelados na inicialização do container
    const errorCalls = pub.on.mock.calls.filter((call) => call[0] === "error");
    expect(errorCalls.length).toBeGreaterThan(0);

    // Dispara o erro artificialmente para testar a resiliência (o node-redis fará reconnect sob os panos, e o app não deve falhar)
    const errorHandler = errorCalls[0][1];
    expect(() =>
      errorHandler(new Error("Simulando drop de conexão de rede")),
    ).not.toThrow();
  });

  it("Envia professor:name-updated para estudante ao conectar se nome já estiver no Redis", async () => {
    await redisClient.setEx(
      "session:session-123",
      14400,
      JSON.stringify({ professorName: "Professor X" }),
    );

    const studentSocket = Client(`http://localhost:${port}`, {
      auth: { token: student2Token },
    });

    try {
      const [res] = await waitForSocketEvent(
        studentSocket,
        "professor:name-updated",
      );
      expect(res.success).toBe(true);
      expect(res.data.professorName).toBe("Professor X");
    } finally {
      studentSocket.disconnect();
    }
  });

  it("Teacher transmite professor:name-updated para todos ao conectar se nome já estiver no Redis", async () => {
    await redisClient.setEx(
      "session:session-123",
      14400,
      JSON.stringify({ professorName: "Professor Y" }),
    );

    const studentSocket = Client(`http://localhost:${port}`, {
      auth: { token: student2Token },
    });
    await waitForSocketEvent(studentSocket, "connect");

    const nameUpdatedPromise = waitForSocketEvent(
      studentSocket,
      "professor:name-updated",
    );

    const teacherSocket = Client(`http://localhost:${port}`, {
      auth: { token: teacherToken },
    });

    try {
      await waitForSocketEvent(teacherSocket, "connect");
      const [res] = await nameUpdatedPromise;
      expect(res.success).toBe(true);
      expect(res.data.professorName).toBe("Professor Y");
    } finally {
      studentSocket.disconnect();
      teacherSocket.disconnect();
    }
  });
});
