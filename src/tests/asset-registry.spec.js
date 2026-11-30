import { describe, it, expect, beforeEach } from "vitest";
import AssetRegistryService from "../services/AssetRegistryService.js";

function createPngHeader(width, height) {
  const buffer = Buffer.alloc(24);
  buffer.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  buffer.writeUInt32BE(13, 8);
  buffer.write("IHDR", 12, "ascii");
  buffer.writeUInt32BE(width, 16);
  buffer.writeUInt32BE(height, 20);
  return buffer;
}

describe("AssetRegistryService", () => {
  beforeEach(() => {
    AssetRegistryService.clear();
  });

  it("registers an asset and returns a UUID", () => {
    const buffer = Buffer.from("image data");
    const assetId = AssetRegistryService.register(
      buffer,
      "test.jpg",
      "image/jpeg",
    );

    expect(assetId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(AssetRegistryService.getAssetMetadata(assetId)).toBeTruthy();
  });

  it("deduplicates assets with identical content", () => {
    const buffer = Buffer.from("image data");
    const assetId1 = AssetRegistryService.register(
      buffer,
      "test1.jpg",
      "image/jpeg",
    );
    const assetId2 = AssetRegistryService.register(
      buffer,
      "test2.jpg",
      "image/jpeg",
    );

    expect(assetId1).toBe(assetId2);
    expect(AssetRegistryService.listAssets()).toHaveLength(1);
  });

  it("tracks parser usage for assets", () => {
    const buffer = Buffer.from("image data");
    const assetId = AssetRegistryService.register(
      buffer,
      "test.jpg",
      "image/jpeg",
      {
        parserType: "beamer",
        sourceFileId: "file-123",
      },
    );

    const metadata = AssetRegistryService.getAssetMetadata(assetId);
    expect(metadata.usage.parsers).toContain("beamer");
    expect(metadata.usage.sourceFileIds).toContain("file-123");
  });

  it("infers MIME type from filename", () => {
    const buffer = Buffer.from("image data");
    const assetId = AssetRegistryService.register(buffer, "photo.png");

    const metadata = AssetRegistryService.getAssetMetadata(assetId);
    expect(metadata.mimeType).toBe("image/png");
  });

  it("stores asset metadata correctly", () => {
    const buffer = Buffer.from("test content here");
    const assetId = AssetRegistryService.register(
      buffer,
      "document.pdf",
      "application/pdf",
    );

    const metadata = AssetRegistryService.getAssetMetadata(assetId);
    expect(metadata.filename).toBe("document.pdf");
    expect(metadata.mimeType).toBe("application/pdf");
    expect(metadata.sizeBytes).toBe(buffer.length);
    expect(metadata.registeredAt).toBeTruthy();
  });

  it("extracts intrinsic dimensions for registered images", () => {
    const buffer = createPngHeader(320, 240);
    const assetId = AssetRegistryService.register(
      buffer,
      "preview.png",
      "image/png",
    );

    const metadata = AssetRegistryService.getAssetMetadata(assetId);
    expect(metadata.width).toBe(320);
    expect(metadata.height).toBe(240);
  });

  it("retrieves raw asset payload by asset id", () => {
    const buffer = Buffer.from("binary-ish image bytes");
    const assetId = AssetRegistryService.register(
      buffer,
      "preview.png",
      "image/png",
    );

    const payload = AssetRegistryService.getAssetPayload(assetId);
    expect(payload).toBeTruthy();
    expect(payload.filename).toBe("preview.png");
    expect(payload.mimeType).toBe("image/png");
    expect(payload.buffer.equals(buffer)).toBe(true);
  });

  it("retrieves asset by content hash", () => {
    const buffer = Buffer.from("unique content");
    const assetId = AssetRegistryService.register(buffer, "file.txt");

    const found = AssetRegistryService.getAssetByContent(buffer);
    expect(found).toBeTruthy();
    expect(found.assetId).toBe(assetId);
  });

  it("lists all registered assets", () => {
    const assets = [
      Buffer.from("content1"),
      Buffer.from("content2"),
      Buffer.from("content3"),
    ];

    assets.forEach((buf, i) => {
      AssetRegistryService.register(buf, `file${i}.jpg`);
    });

    const list = AssetRegistryService.listAssets();
    expect(list).toHaveLength(3);
    expect(list.map((a) => a.filename)).toContain("file0.jpg");
  });

  it("provides registry statistics", () => {
    const buffer1 = Buffer.from("data1");
    const buffer2 = Buffer.from("data2");

    AssetRegistryService.register(buffer1, "test1.jpg", "image/jpeg", {
      parserType: "beamer",
    });
    AssetRegistryService.register(buffer2, "test2.png", "image/png", {
      parserType: "pptx",
    });

    const stats = AssetRegistryService.getStatistics();
    expect(stats.totalAssets).toBe(2);
    expect(stats.totalSizeBytes).toBe(buffer1.length + buffer2.length);
    expect(stats.parserUsage.beamer).toBe(1);
    expect(stats.parserUsage.pptx).toBe(1);
  });

  it("throws when trying to register non-buffer", () => {
    expect(() => {
      AssetRegistryService.register("not a buffer", "test.jpg");
    }).toThrow(TypeError);
  });
});
