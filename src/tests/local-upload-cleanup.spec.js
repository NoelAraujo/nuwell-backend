import fs from "fs/promises";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { listLocalUploadFileKeys } from "../services/storage/localUploadCleanup.js";

const cleanupRoot = path.join(
  os.tmpdir(),
  `nuwell-upload-cleanup-${process.pid}`,
);

describe("listLocalUploadFileKeys", () => {
  beforeEach(async () => {
    await fs.rm(cleanupRoot, { recursive: true, force: true });
    await fs.mkdir(path.join(cleanupRoot, "presentation-builder", "batch-1"), {
      recursive: true,
    });
    await fs.writeFile(path.join(cleanupRoot, "stale.txt"), "stale");
    await fs.writeFile(
      path.join(cleanupRoot, "presentation-builder", "batch-1", "slide.py"),
      "print(1)",
    );
  });

  afterEach(async () => {
    await fs.rm(cleanupRoot, { recursive: true, force: true });
  });

  it("lista arquivos locais aninhados como storage keys e ignora diretorios", async () => {
    const keys = await listLocalUploadFileKeys(cleanupRoot);

    expect(keys.sort()).toEqual([
      "presentation-builder/batch-1/slide.py",
      "stale.txt",
    ]);
  });
});
