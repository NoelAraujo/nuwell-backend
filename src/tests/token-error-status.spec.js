import express from "express";
import request from "supertest";
import jwt from "jsonwebtoken";
import { describe, expect, it } from "vitest";

import { canonicalPayload } from "../middleware/canonicalPayload.js";
import { errorHandler } from "../middleware/errorHandler.js";
import { createLiveActivityRouter } from "../routes/liveActivity.js";
import { createCodeActivityRouter } from "../routes/codeActivity.js";
import authRouter from "../routes/auth.js";
import { TokenService } from "../services/tokenService.js";

const SECRET = "segredo-somente-para-testes-0123456789";
const SESSION = "S1A";

const redis = {
  get: async () => null,
};

const tokenService = new TokenService(redis, SECRET);

function makeToken({
  role = "student",
  sessionId = SESSION,
  expiresIn = "1h",
  secret = SECRET,
} = {}) {
  return jwt.sign({ sessionId, scope: "session", role }, secret, {
    expiresIn,
    jwtid: `${role}-${sessionId}-${Date.now()}-${Math.random()}`,
  });
}

const MALFORMED = "lixo";
const EXPIRED = makeToken({ expiresIn: -10 });
const WRONG_SIGNATURE = makeToken({ secret: "outra-assinatura" });

const ROUTES = [
  {
    name: "GET live-activity progress",
    method: "get",
    path: `/api/live-activity/${SESSION}/progress?kind=open-response.text`,
  },
  {
    name: "POST live-activity student rename",
    method: "post",
    path: `/api/live-activity/${SESSION}/student/rename`,
    body: { name: "Ana" },
  },
  {
    name: "GET live-activity prompt-html",
    method: "get",
    path: `/api/live-activity/${SESSION}/open-response/activity-1/prompt-html`,
  },
  {
    name: "GET code-activity progress",
    method: "get",
    path: `/api/code-activity/${SESSION}/progress`,
  },
  {
    name: "POST code-activity progress",
    method: "post",
    path: `/api/code-activity/${SESSION}/progress`,
    body: {
      activityId: "activity-1",
      studentId: "aluno",
      studentName: "Aluno",
      linesCompleted: 1,
      totalLines: 1,
      status: "typing",
    },
  },
  {
    name: "GET auth protected",
    method: "get",
    path: "/api/auth/protected",
  },
];

function createApp() {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.id = "token-error-status-test";
    req.container = {
      getTokenService: () => tokenService,
      getRedis: () => redis,
      getLogger: () => ({
        warn() {},
        error() {},
        info() {},
        debug() {},
      }),
    };
    next();
  });
  app.set("io", { to: () => ({ emit() {} }) });
  app.use(canonicalPayload);
  app.use(
    "/api/live-activity",
    createLiveActivityRouter({ activityAuthMode: "enforce" }),
  );
  app.use(
    "/api/code-activity",
    createCodeActivityRouter({ activityAuthMode: "enforce" }),
  );
  app.use("/api/auth", authRouter);
  app.use(errorHandler);
  return app;
}

async function call(app, route, token) {
  const req = request(app)[route.method](route.path);
  if (token) req.set("Authorization", `Bearer ${token}`);
  if (route.body) req.send(route.body);
  return req;
}

describe("token inválido nunca vira 500", () => {
  for (const route of ROUTES) {
    it(`${route.name}: ausente, malformado, expirado e assinatura errada dão 401 E_AUTH`, async () => {
      const app = createApp();

      for (const [label, token] of [
        ["malformado", MALFORMED],
        ["expirado", EXPIRED],
        ["assinatura errada", WRONG_SIGNATURE],
        ["ausente", null],
      ]) {
        const response = await call(app, route, token);
        expect(response.status, label).toBe(401);
        expect(response.body.success, label).toBe(false);
        expect(response.body.error.code, label).toBe("E_AUTH");
      }
    });
  }

  it("token válido de outra sessão continua 403 E_AUTH", async () => {
    const app = createApp();
    const response = await call(
      app,
      ROUTES[0],
      makeToken({ sessionId: "OUTRA-SESSAO" }),
    );

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("E_AUTH");
  });
});
