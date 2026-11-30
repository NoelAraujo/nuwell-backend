import { describe, it, expect } from "vitest";
import { cropImageBuffer, normalizeCropRatios } from "../utils/image-crop.js";
import { readImageDimensions } from "../utils/image-dimensions.js";
import {
  calculateOdpCropRatios,
  parseFoClip,
} from "../parsers/formats/odp/odp-styles.js";
import { extractSrcRect } from "../parsers/formats/pptx/picture-extractor.js";
import childProcess from "node:child_process";

describe("Image Crop & Aspect Ratio Recovery", () => {
  describe("ODP fo:clip parsing and ratio calculation", () => {
    it("parses fo:clip syntax rect(top, right, bottom, left)", () => {
      const parsed = parseFoClip("rect(0cm, 2.548cm, 0cm, 2.549cm)");
      expect(parsed).toEqual({
        topCm: 0,
        rightCm: 2.548,
        bottomCm: 0,
        leftCm: 2.549,
      });
    });

    it("calculates crop ratios correctly for ODP shape dimensions", () => {
      const clip = { topCm: 0, rightCm: 2.548, bottomCm: 0, leftCm: 2.549 };
      const ratios = calculateOdpCropRatios({
        clip,
        rawWidthPx: 600,
        rawHeightPx: 400,
      });

      expect(ratios).toBeDefined();
      expect(ratios.leftRatio).toBeCloseTo(0.16, 2);
      expect(ratios.rightRatio).toBeCloseTo(0.16, 2);
      expect(ratios.topRatio).toBe(0);
      expect(ratios.bottomRatio).toBe(0);
    });

    it("preserva fo:clip negativo como preenchimento em vez de zerar o lado", () => {
      // rect(-0.53cm, -4.35cm, 9.43cm, 6.75cm) em uma imagem 650x1000 @96dpi
      const ratios = calculateOdpCropRatios({
        clip: { topCm: -0.53, rightCm: -4.35, bottomCm: 9.43, leftCm: 6.75 },
        rawWidthPx: 650,
        rawHeightPx: 1000,
      });

      expect(ratios.leftRatio).toBeCloseTo(0.392, 2);
      expect(ratios.rightRatio).toBeCloseTo(-0.252, 2);
      expect(ratios.topRatio).toBeCloseTo(-0.02, 2);
      expect(ratios.bottomRatio).toBeCloseTo(0.356, 2);
    });

    it("aceita corte maior que 49% em um único lado", () => {
      // 7cm de 650px @96dpi = 264px = 40.7% ... um corte forte de um lado só
      const ratios = calculateOdpCropRatios({
        clip: { topCm: 0, rightCm: 0, bottomCm: 0, leftCm: 18 },
        rawWidthPx: 1000,
        rawHeightPx: 1000,
      });

      // 18cm @96dpi = 680px de 1000 = 68%, antes truncado em 49%
      expect(ratios.leftRatio).toBeCloseTo(0.68, 2);
    });
  });

  describe("normalizeCropRatios", () => {
    it("descarta geometria que não deixa imagem sobrando", () => {
      expect(
        normalizeCropRatios({ leftRatio: 0.6, rightRatio: 0.6 }),
      ).toBeNull();
    });

    it("descarta expansão absurda", () => {
      expect(normalizeCropRatios({ leftRatio: -5 })).toBeNull();
    });

    it("ignora recorte irrelevante", () => {
      expect(
        normalizeCropRatios({ leftRatio: 0.001, topRatio: -0.002 }),
      ).toBeNull();
    });
  });

  describe("PPTX a:srcRect extraction", () => {
    it("extracts percentage ratios from a:srcRect node", () => {
      const blipFillNode = {
        "a:srcRect": {
          "@_l": "16000", // 16%
          "@_t": "10000", // 10%
          "@_r": "16000", // 16%
          "@_b": "10000", // 10%
        },
      };

      const crop = extractSrcRect(blipFillNode);
      expect(crop).toEqual({
        leftRatio: 0.16,
        topRatio: 0.1,
        rightRatio: 0.16,
        bottomRatio: 0.1,
      });
    });

    it("returns null when no a:srcRect is present or all zeroes", () => {
      expect(extractSrcRect({})).toBeNull();
      expect(
        extractSrcRect({ "a:srcRect": { "@_l": "0", "@_t": "0" } }),
      ).toBeNull();
    });
  });

  describe("cropImageBuffer with ImageMagick", () => {
    it("physically crops an image buffer to the specified ratios", async () => {
      const rawPng = childProcess.execSync("magick -size 100x100 xc:red png:-");
      const initialDims = readImageDimensions(rawPng);
      expect(initialDims).toEqual({ width: 100, height: 100 });

      // Crop 20% from left, 10% from top, 30% from right, 10% from bottom
      // Expected width: 100 - 20 - 30 = 50px
      // Expected height: 100 - 10 - 10 = 80px
      const cropped = cropImageBuffer({
        buffer: rawPng,
        contentType: "image/png",
        crop: {
          leftRatio: 0.2,
          topRatio: 0.1,
          rightRatio: 0.3,
          bottomRatio: 0.1,
        },
      });

      expect(cropped.cropped).toBe(true);
      expect(cropped.width).toBe(50);
      expect(cropped.height).toBe(80);

      const croppedDims = readImageDimensions(cropped.buffer);
      expect(croppedDims).toEqual({ width: 50, height: 80 });
    });

    it("expande com fundo transparente quando o recorte é negativo", async () => {
      const rawPng = childProcess.execSync("magick -size 100x100 xc:red png:-");

      // 20% de preenchimento à esquerda, nada nos outros lados:
      // largura final 100 * (1 + 0.2) = 120px
      const padded = cropImageBuffer({
        buffer: rawPng,
        contentType: "image/png",
        crop: { leftRatio: -0.2, topRatio: 0, rightRatio: 0, bottomRatio: 0 },
      });

      expect(padded.cropped).toBe(true);
      expect(padded.width).toBe(120);
      expect(padded.height).toBe(100);
      expect(padded.contentType).toBe("image/png");
      expect(padded.extension).toBe(".png");
    });

    it("converte para PNG ao expandir um JPEG, para manter a transparência", async () => {
      const rawJpg = childProcess.execSync("magick -size 100x100 xc:red jpg:-");

      const padded = cropImageBuffer({
        buffer: rawJpg,
        contentType: "image/jpeg",
        filePath: "media/image1.jpg",
        crop: {
          leftRatio: 0.1,
          topRatio: -0.25,
          rightRatio: 0.1,
          bottomRatio: 0,
        },
      });

      expect(padded.cropped).toBe(true);
      expect(padded.width).toBe(80);
      expect(padded.height).toBe(125);
      expect(padded.contentType).toBe("image/png");
      expect(padded.extension).toBe(".png");
    });

    it("corta mais de 49% de um lado só", async () => {
      const rawPng = childProcess.execSync("magick -size 100x100 xc:red png:-");

      const cropped = cropImageBuffer({
        buffer: rawPng,
        contentType: "image/png",
        crop: { leftRatio: 0.7, topRatio: 0, rightRatio: 0, bottomRatio: 0 },
      });

      expect(cropped.cropped).toBe(true);
      expect(cropped.width).toBe(30);
      expect(cropped.height).toBe(100);
    });
  });
});
