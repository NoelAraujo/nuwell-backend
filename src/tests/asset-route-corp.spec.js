import { describe, it, expect, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import fs from "fs";
import os from "os";
import path from "path";
import { createAssetRouter } from "../routes/assets.js";

/**
 * The app is served cross-origin isolated (the Vite plugin sets
 * `Cross-Origin-Embedder-Policy: require-corp` so the curve extractor can run
 * multi-threaded WASM). Under require-corp a browser refuses to embed any
 * cross-origin response that does not opt in, and the model fallback is
 * fetched from a different origin than the app.
 *
 * Losing this header does not break curl or server logs — it returns a healthy
 * 200 either way. It breaks the extractor in the browser. Hence the test.
 */
describe("asset route cross-origin embedding", () => {
  let app;
  let testCacheDir;

  beforeEach(() => {
    testCacheDir = path.join(os.tmpdir(), `test-cache-corp-${Date.now()}`);
    fs.mkdirSync(testCacheDir, { recursive: true });

    const downloadService = {
      ensureGeneralModel: async (filename) => {
        if (filename !== "model.onnx") return null;
        const filePath = path.join(testCacheDir, filename);
        fs.writeFileSync(filePath, Buffer.from("onnx model data"));
        return filePath;
      },
    };

    app = express();
    app.use("/api/assets", createAssetRouter({ downloadService }));
  });

  it("marks a served model as embeddable from another origin", async () => {
    const response = await request(app).get("/api/assets/model/model.onnx");

    expect(response.status).toBe(200);
    expect(response.headers["cross-origin-resource-policy"]).toBe(
      "cross-origin",
    );
  });
});
