import { describe, it, expect } from "vitest";
import { AuthController } from "../controllers/AuthController.js";
import { FakeRedis } from "./fixtures/fakeRedis.js";

/**
 * Posse da sessão (TOFU) sob pedidos simultâneos.
 *
 * O professor que clica em "Iniciar quiz" sem sessão aberta dispara dois
 * pedidos de token juntos. Com ler-e-depois-gravar os dois viravam dono, cada
 * um com um segredo diferente, e só o último hash valia — o segredo guardado
 * no navegador podia ser o outro, e o professor era rebaixado a aluno depois.
 */

const tokenServiceFalso = {
  createCapabilityToken: ({ role }) => `token.${role}`,
  verifyTokenSignature: () => ({ jti: "jti-falso" }),
};

const pedirToken = async (container, body) => {
  let resposta = null;
  const res = {
    status() {
      return this;
    },
    json(corpo) {
      resposta = corpo;
      return this;
    },
  };
  let erro = null;
  await AuthController.issueCapabilityToken(
    { body, container, id: "req-teste" },
    res,
    (e) => {
      erro = e;
    },
  );
  if (erro) throw erro;
  return resposta.data;
};

describe("posse da sessão com pedidos simultâneos", () => {
  it("exatamente um de dois pedidos concorrentes vira dono", async () => {
    const redis = new FakeRedis();
    const container = {
      getRedis: () => redis,
      getTokenService: () => tokenServiceFalso,
    };
    const pedido = { sessionId: "AULA-1", role: "teacher", scope: "session" };

    const [a, b] = await Promise.all([
      pedirToken(container, pedido),
      pedirToken(container, pedido),
    ]);

    const donos = [a, b].filter((dados) => dados.token === "token.teacher");
    expect(donos).toHaveLength(1);
    expect(donos[0].ownerSecret).toBeTruthy();
    expect([a, b].filter((dados) => dados.ownerSecret)).toHaveLength(1);

    // O segredo emitido é o que o backend guardou: reivindicar de novo com ele funciona.
    const denovo = await pedirToken(container, {
      ...pedido,
      ownerSecret: donos[0].ownerSecret,
    });
    expect(denovo.token).toBe("token.teacher");
  });
});
