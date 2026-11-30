import { describe, it, expect, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import { FakeRedis } from "./fixtures/fakeRedis.js";
import { StatsService, EVENTOS } from "../services/statsService.js";
import { createStatsRouter } from "../routes/stats.js";
import { canonicalPayload } from "../middleware/canonicalPayload.js";
import { errorHandler } from "../middleware/errorHandler.js";

/**
 * Testes da borda HTTP: contrato de entrada, envelope canônico e o resumo.
 * O serviço é exercitado com o mesmo dublê de Redis usado no teste do serviço.
 */
describe("rotas de métrica", () => {
  let app;
  let redis;
  let servico;

  beforeEach(() => {
    redis = new FakeRedis();
    servico = new StatsService({
      redis,
      agora: () => new Date("2026-09-12T10:00:00.000Z"),
    });

    app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.id = "req-de-teste";
      next();
    });
    app.use(canonicalPayload);
    app.use("/api/stats", createStatsRouter({ statsService: servico }));
    app.use(errorHandler);
  });

  it("aceita um evento válido e responde 202 no envelope canônico", async () => {
    const resposta = await request(app)
      .post("/api/stats/track")
      .send({ event: EVENTOS.HOME_VIEW });

    expect(resposta.status).toBe(202);
    expect(resposta.body).toMatchObject({
      success: true,
      requestId: "req-de-teste",
      data: { counted: true },
    });
  });

  it("aceita import com formato e recusa formato desconhecido", async () => {
    const valido = await request(app)
      .post("/api/stats/track")
      .send({ event: EVENTOS.IMPORT, format: "tex" });
    expect(valido.status).toBe(202);

    const invalido = await request(app)
      .post("/api/stats/track")
      .send({ event: EVENTOS.IMPORT, format: "docx" });
    expect(invalido.status).toBe(400);
    expect(invalido.body.success).toBe(false);
    expect(invalido.body.error.code).toBe("E_VALIDATION");
  });

  it("recusa evento desconhecido", async () => {
    const resposta = await request(app)
      .post("/api/stats/track")
      .send({ event: "evento_inventado" });

    expect(resposta.status).toBe(400);
    expect(resposta.body.error.code).toBe("E_VALIDATION");
  });

  it("respeita a chave única enviada pelo cliente", async () => {
    const corpo = {
      event: EVENTOS.CLASS_DELIVERED,
      dedupeKey: "sessao-xyz",
    };

    const primeira = await request(app).post("/api/stats/track").send(corpo);
    const segunda = await request(app).post("/api/stats/track").send(corpo);

    expect(primeira.body.data.counted).toBe(true);
    expect(segunda.body.data.counted).toBe(false);
  });

  it("não guarda o IP nem o user-agent enviados na requisição", async () => {
    await request(app)
      .post("/api/stats/track")
      .set("User-Agent", "Mozilla/5.0 (Macintosh) Chrome/140")
      .send({ event: EVENTOS.SESSION_OPEN });

    const conteudo = redis.todoOConteudo();
    expect(conteudo).not.toContain("Chrome");
    expect(conteudo).not.toContain("Mozilla");
    expect(conteudo).not.toContain("127.0.0.1");
  });

  it("devolve o resumo agregado no GET", async () => {
    await request(app).post("/api/stats/track").send({ event: EVENTOS.BUILD });
    await request(app)
      .post("/api/stats/track")
      .send({ event: EVENTOS.CLASS_DELIVERED, dedupeKey: "s1" });

    const resposta = await request(app).get("/api/stats");

    expect(resposta.status).toBe(200);
    expect(resposta.body.success).toBe(true);
    expect(resposta.body.data.periodo.aulasEntregues).toBe(1);
    expect(resposta.body.data.periodo.slidesCriados).toBe(1);
  });

  it("recusa um período fora dos limites aceitos", async () => {
    const resposta = await request(app).get("/api/stats?days=9999");

    expect(resposta.status).toBe(400);
    expect(resposta.body.error.code).toBe("E_VALIDATION");
  });
});
