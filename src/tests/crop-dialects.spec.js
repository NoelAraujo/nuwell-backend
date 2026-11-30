import { describe, it, expect } from "vitest";
import {
  cropRatiosFromPptxSrcRect,
  cropRatiosFromOdpClip,
  cropRatiosFromOdpClipCm,
  PPTX_SRC_RECT_UNITS,
  ODP_CLIP_UNITS_PER_CM,
} from "../parsers/formats/shared/crop-dialects.js";

describe("crop-dialects — constantes de unidade", () => {
  it("PPTX_SRC_RECT_UNITS é 100000 (1/100000, percentual mil)", () => {
    expect(PPTX_SRC_RECT_UNITS).toBe(100000);
  });

  it("ODP_CLIP_UNITS_PER_CM é 96/2.54 (fator cm → px a 96 DPI)", () => {
    expect(ODP_CLIP_UNITS_PER_CM).toBeCloseTo(96 / 2.54, 12);
  });
});

describe("cropRatiosFromPptxSrcRect", () => {
  it("retorna null quando o srcRect é ausente", () => {
    expect(cropRatiosFromPptxSrcRect(null)).toBeNull();
    expect(cropRatiosFromPptxSrcRect(undefined)).toBeNull();
  });

  it("retorna null quando todos os lados estão zerados", () => {
    expect(
      cropRatiosFromPptxSrcRect({
        "@_l": "0",
        "@_t": "0",
        "@_r": "0",
        "@_b": "0",
      }),
    ).toBeNull();
  });
});

describe("cropRatiosFromOdpClip (caminho px)", () => {
  it("retorna null quando clip é ausente", () => {
    expect(
      cropRatiosFromOdpClip({ clip: null, rawWidthPx: 600, rawHeightPx: 400 }),
    ).toBeNull();
  });

  it("retorna null quando rawWidthPx é zero", () => {
    expect(
      cropRatiosFromOdpClip({
        clip: { topCm: 0, rightCm: 0, bottomCm: 0, leftCm: 0 },
        rawWidthPx: 0,
        rawHeightPx: 400,
      }),
    ).toBeNull();
  });

  it("retorna null quando rawHeightPx é zero", () => {
    expect(
      cropRatiosFromOdpClip({
        clip: { topCm: 0, rightCm: 0, bottomCm: 0, leftCm: 0 },
        rawWidthPx: 600,
        rawHeightPx: 0,
      }),
    ).toBeNull();
  });
});

describe("cropRatiosFromOdpClipCm (caminho cm, sem arredondamento)", () => {
  it("retorna null quando clip é ausente", () => {
    expect(
      cropRatiosFromOdpClipCm({
        clip: null,
        rawWidthCm: 10,
        rawHeightCm: 10,
      }),
    ).toBeNull();
  });

  it("retorna null quando rawWidthCm é zero", () => {
    expect(
      cropRatiosFromOdpClipCm({
        clip: { topCm: 0, rightCm: 0, bottomCm: 0, leftCm: 0 },
        rawWidthCm: 0,
        rawHeightCm: 5,
      }),
    ).toBeNull();
  });

  it("retorna null quando rawHeightCm é zero", () => {
    expect(
      cropRatiosFromOdpClipCm({
        clip: { topCm: 0, rightCm: 0, bottomCm: 0, leftCm: 0 },
        rawWidthCm: 10,
        rawHeightCm: 0,
      }),
    ).toBeNull();
  });
});

describe("equivalência PPTX ≡ ODP — mesmo recorte real", () => {
  // Tolerância pedida pelo cartão: 1e-6.
  const PRECISION_DIGITS = 6;

  const SIDES = ["left", "top", "right", "bottom"];

  /**
   * Monta o **mesmo recorte real** nos dois dialetos a partir de ratios-alvo.
   * Para o PPTX, converte ratios em "percentual mil" (`l = ratio * 100000`).
   * Para o ODP, escolhe dimensões cruas em cm (variante cm) tais que
   * `clip.ladoCm = ratio * dimensaoCm`, evitando perda de arredondamento.
   */
  function both(targets) {
    const srcRect = {
      "@_l": String(Math.round(targets.left * PPTX_SRC_RECT_UNITS)),
      "@_t": String(Math.round(targets.top * PPTX_SRC_RECT_UNITS)),
      "@_r": String(Math.round(targets.right * PPTX_SRC_RECT_UNITS)),
      "@_b": String(Math.round(targets.bottom * PPTX_SRC_RECT_UNITS)),
    };

    const rawWidthCm = 100;
    const rawHeightCm = 100;
    const clip = {
      topCm: targets.top * rawHeightCm,
      rightCm: targets.right * rawWidthCm,
      bottomCm: targets.bottom * rawHeightCm,
      leftCm: targets.left * rawWidthCm,
    };

    const pptx = cropRatiosFromPptxSrcRect(srcRect);
    const odp = cropRatiosFromOdpClipCm({ clip, rawWidthCm, rawHeightCm });
    return { pptx, odp };
  }

  function assertEquivalence(pptx, odp, targets) {
    for (const side of SIDES) {
      const ratio = `${side}Ratio`;
      expect(pptx).not.toBeNull();
      expect(odp).not.toBeNull();
      // 1) cada dialeto casa com o alvo declarado
      expect(pptx[ratio]).toBeCloseTo(targets[side], PRECISION_DIGITS);
      expect(odp[ratio]).toBeCloseTo(targets[side], PRECISION_DIGITS);
      // 2) os dois dialetos casam entre si, dentro da tolerância exigida
      expect(pptx[ratio]).toBeCloseTo(odp[ratio], PRECISION_DIGITS);
    }
  }

  it("caso 1 — 10% à esquerda, demais zeros", () => {
    const targets = { left: 0.1, top: 0, right: 0, bottom: 0 };
    const { pptx, odp } = both(targets);
    assertEquivalence(pptx, odp, targets);
  });

  it("caso 2 — preenchimento (lado negativo) em um único lado", () => {
    const targets = { left: -0.05, top: 0, right: 0, bottom: 0 };
    const { pptx, odp } = both(targets);
    assertEquivalence(pptx, odp, targets);
  });

  it("caso 3 — assimétrico nos quatro lados", () => {
    const targets = { left: 0.05, top: 0.1, right: 0.15, bottom: 0.2 };
    const { pptx, odp } = both(targets);
    assertEquivalence(pptx, odp, targets);
  });

  it("caso 4 — recorte zero (imagem inteira): ambos devolvem null", () => {
    const targets = { left: 0, top: 0, right: 0, bottom: 0 };
    const { pptx, odp } = both(targets);
    // Sem recorte = sem efeito: a normalização descarta.
    expect(pptx).toBeNull();
    expect(odp).toBeNull();
    // Equivalência entre dialetos: ambos são null.
    expect(pptx).toBe(odp);
  });
});
