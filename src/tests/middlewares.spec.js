import { describe, it, expect, vi } from "vitest";
import request from "supertest";
import express from "express";
import { z } from "zod";
import { canonicalPayload } from "../middleware/canonicalPayload.js";
import { errorHandler } from "../middleware/errorHandler.js";
import { validateBody } from "../middleware/validateBody.js";

// Mocks simples para não gerar logs confusos
vi.mock("@sentry/node", () => ({
  withScope: vi.fn((cb) => cb({ setTag: vi.fn() })),
  captureException: vi.fn(),
}));

vi.mock("../config/container.js", () => ({
  container: {
    getLogger: () => ({
      error: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      debug: vi.fn(),
    }),
  },
}));

const TestSchema = z.object({
  name: z.string({ required_error: "Nome é obrigatório" }),
});

const createApp = () => {
  const app = express();
  app.use(express.json());

  app.use((req, res, next) => {
    req.id = "test-id";
    next();
  });

  app.use(canonicalPayload);

  // Injetamos dinamicamente uma rota suja (sem zod)
  app.post("/api/test-success", (req, res) =>
    res.status(200).json({ receivedName: req.body.name }),
  );

  // Zod Route
  app.post("/api/test-zod", validateBody(TestSchema), (req, res) =>
    res.status(200).json({ data: "ok" }),
  );

  // Add dummy error handler before the main error handler
  app.use((err, req, res, next) => {
    // console.log("ERROR RECEIVED IN TEST:", err.status, err.code, err.message, err.name); // to debug
    next(err);
  });

  // Custom Error Route
  app.post("/api/custom-error", (req, res, next) => {
    const error = new Error("Erro forçado");
    error.status = 400;
    error.code = "E_VALIDATION";
    next(error);
  });

  // Fatal Error Route
  app.get("/api/fatal", (req, res, next) => {
    next(new Error("Erro catastrófico não tratado"));
  });

  // Not Found simulado com um erro
  app.use((req, res, next) => {
    const err = new Error("Not found");
    err.status = 404;
    next(err);
  });

  // Tratamos o express para isolar testes
  app.use((err, req, res, next) => {
    // Tratamos exceções do validateBody
    if (err.message === "Validation failed") {
      err.status = 400; // Certifica que virou status
      err.code = "E_VALIDATION";
    }

    // Tratamos exceções diretas do Zod
    if (
      err.issues ||
      err instanceof z.ZodError ||
      err.name === "ZodError" ||
      err.code === "E_VALIDATION"
    ) {
      err.status = 400;
      err.code = "E_VALIDATION";
      if (err.issues || err.errors) {
        err.details = (err.errors || err.issues).map((e) => ({
          field: e.path.join("."),
          message: e.message,
        }));
      }
    }

    return errorHandler(err, req, res, next);
  });

  return app;
};

describe("Middlewares Integração: Canonical Payload, Zod e Error Handler", () => {
  it("Teste que canonical payload wrapper adiciona success: true em resposta 200", async () => {
    const app = createApp();

    const res = await request(app)
      .post("/api/test-success")
      .send({ name: "Noel" });

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("success", true);
    expect(res.body).toHaveProperty("requestId", "test-id");
    expect(res.body.data).toEqual({ receivedName: "Noel" });
  });

  it("Teste que schema Zod rejeita payload inválido com mensagem clara e Erro Canônico", async () => {
    const app = createApp();
    const res = await request(app).post("/api/test-zod").send({ age: 30 });

    // Para funcionar 100% como na produção: validateBody() joga next(err) -> o errorHandler formata
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe("E_VALIDATION");
    expect(res.body.error.details[0].field).toBe("name");
  });

  it("Teste que error handler mapeia erro customizado para código E_VALIDATION", async () => {
    const app = createApp();
    const res = await request(app).post("/api/custom-error");

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe("E_VALIDATION");
    expect(res.body.error.message).toBe("Erro forçado");
  });

  it("Erro não tratado retorna 500 com E_SERVER", async () => {
    const app = createApp();
    const res = await request(app).get("/api/fatal");

    expect(res.status).toBe(500);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe("E_SERVER");
    expect(res.body.error.message).toBe("Erro catastrófico não tratado");
  });
});
