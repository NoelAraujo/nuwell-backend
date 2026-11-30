import { describe, it, expect, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import fs from "fs";
import path from "path";
import os from "os";
import { createAssetRouter } from "../routes/assets.js";
import { BANDWIDTH_KEY } from "../middleware/checkBandwidthQuota.js";

describe("asset routes comprehensive suite", () => {
  let app;
  let mockRedis;
  let testCacheDir;
  let mockDownloadService;

  beforeEach(() => {
    const store = new Map();
    mockRedis = {
      async get(key) {
        return store.get(key) || null;
      },
      async set(key, val) {
        store.set(key, String(val));
      },
      async incrBy(key, amount) {
        const current = parseInt(store.get(key) || "0", 10);
        const updated = current + amount;
        store.set(key, String(updated));
        return updated;
      },
      async expire() {
        return 1;
      },
    };

    testCacheDir = path.join(os.tmpdir(), `test-cache-${Date.now()}`);
    fs.mkdirSync(testCacheDir, { recursive: true });

    mockDownloadService = {
      ensureImglyModel: async (filename) => {
        const filePath = path.join(testCacheDir, filename);
        if (filename === "found.wasm") {
          fs.writeFileSync(filePath, Buffer.from("wasm binary data"));
          return filePath;
        }
        return null;
      },
      ensureGeneralModel: async (filename) => {
        const filePath = path.join(testCacheDir, filename);
        if (filename === "model.onnx") {
          fs.writeFileSync(filePath, Buffer.from("onnx model data"));
          return filePath;
        }
        return null;
      },
    };

    app = express();
    app.use((req, _res, next) => {
      req.id = "test-request-id";
      req.container = {
        getRedis: () => mockRedis,
      };
      next();
    });

    app.use(
      "/api/assets",
      createAssetRouter({
        downloadService: mockDownloadService,
      }),
    );
  });

  it("rejeita nomes de arquivo com tentativa de Path Traversal", async () => {
    const res = await request(app).get("/api/assets/model/..%2f..%2fpasswd");

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe("E_VALIDATION");
  });

  it("responde 503 com E_LIMIT_EXCEEDED quando a cota de 2GB for atingida", async () => {
    // 2 GB em bytes
    await mockRedis.set(BANDWIDTH_KEY, 2 * 1024 * 1024 * 1024 + 10);

    const res = await request(app).get("/api/assets/model/model.onnx");

    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe("E_LIMIT_EXCEEDED");
    expect(res.body.error.message).toContain("Bandwidth limit exceeded");
  });

  it("serve modelo geral encontrado, define tipo MIME e registra consumo no Redis", async () => {
    const res = await request(app).get("/api/assets/model/model.onnx");

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("application/octet-stream");
    expect(res.headers["cross-origin-resource-policy"]).toBe("cross-origin");

    const used = await mockRedis.get(BANDWIDTH_KEY);
    expect(parseInt(used, 10)).toBeGreaterThan(0);
  });

  it("serve arquivo wasm do imgly com MIME application/wasm", async () => {
    const res = await request(app).get("/api/assets/model/imgly/found.wasm");

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("application/wasm");
    expect(res.headers["cross-origin-resource-policy"]).toBe("cross-origin");
  });

  it("retorna 404 quando o modelo não for encontrado nos fallbacks", async () => {
    const res = await request(app).get("/api/assets/model/nao-existe.onnx");

    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe("E_NOT_FOUND");
  });
});
