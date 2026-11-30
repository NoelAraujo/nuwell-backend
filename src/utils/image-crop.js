import { spawnSync } from "node:child_process";
import { readImageDimensions } from "./image-dimensions.js";

let cachedMagickCommand = null;

/**
 * Detecta se `magick` ou `convert` está disponível no sistema operacional.
 *
 * @returns {string | null}
 */
export function detectMagickCommand() {
  if (cachedMagickCommand !== null) {
    return cachedMagickCommand;
  }

  for (const cmd of ["magick", "convert"]) {
    try {
      const res = spawnSync(cmd, ["-version"], { stdio: "ignore" });
      if (res.status === 0) {
        cachedMagickCommand = cmd;
        return cachedMagickCommand;
      }
    } catch {
      // Ignora erro de execução e tenta o próximo
    }
  }

  cachedMagickCommand = false;
  return null;
}

/**
 * Normaliza o formato de saída do ImageMagick com base no contentType ou extensão.
 *
 * @param {string} [contentType]
 * @param {string} [filePath]
 * @returns {string}
 */
function resolveMagickFormat(contentType = "", filePath = "") {
  const mime = String(contentType || "").toLowerCase();
  if (mime.includes("png")) return "png";
  if (mime.includes("jpeg") || mime.includes("jpg")) return "jpg";
  if (mime.includes("webp")) return "webp";
  if (mime.includes("gif")) return "gif";

  const ext = String(filePath || "")
    .split(".")
    .pop()
    ?.toLowerCase();
  if (ext === "png") return "png";
  if (ext === "webp") return "webp";
  if (ext === "gif") return "gif";
  return "jpg";
}

/**
 * Proporção mínima (em cada eixo) que precisa sobrar da imagem para o recorte
 * ser considerado válido. Evita geometrias degeneradas vindas de arquivos
 * corrompidos.
 */
const MIN_REMAINING_RATIO = 0.01;

/** Fator máximo de expansão aceito em cada eixo (clip negativo = preenchimento). */
const MAX_EXPANSION_RATIO = 4;

/** Abaixo disso o recorte é irrelevante e a imagem original é preservada. */
const NEGLIGIBLE_RATIO = 0.005;

/**
 * Normaliza proporções de recorte preservando o sinal.
 *
 * Valores positivos cortam a partir da borda; valores negativos representam
 * preenchimento (o quadro mostra mais área do que a imagem tem — é assim que o
 * LibreOffice grava `fo:clip` negativo e o PowerPoint grava `a:srcRect`
 * negativo). Zerar o lado negativo e manter o positivo distorceria a proporção
 * final, então ambos são mantidos.
 *
 * O limite é aplicado ao par (esquerda+direita e topo+base), não a cada lado
 * isolado: um recorte legítimo de 70% em um único lado é válido desde que
 * ainda sobre imagem.
 *
 * @param {object} ratios
 * @param {number} [ratios.leftRatio=0]
 * @param {number} [ratios.topRatio=0]
 * @param {number} [ratios.rightRatio=0]
 * @param {number} [ratios.bottomRatio=0]
 * @returns {{ leftRatio: number, topRatio: number, rightRatio: number, bottomRatio: number } | null}
 */
export function normalizeCropRatios({
  leftRatio = 0,
  topRatio = 0,
  rightRatio = 0,
  bottomRatio = 0,
} = {}) {
  const sides = [leftRatio, topRatio, rightRatio, bottomRatio].map((value) => {
    const num = Number(value);
    if (!Number.isFinite(num)) return 0;
    // Expansão residual (< 0.5%) é ruído de arredondamento do editor. Zerar
    // evita converter uma foto JPEG em PNG só para ganhar meia linha de pixel
    // transparente.
    if (num < 0 && num > -NEGLIGIBLE_RATIO) return 0;
    return num;
  });
  const [left, top, right, bottom] = sides;

  const horizontal = left + right;
  const vertical = top + bottom;

  if (
    Math.abs(left) < NEGLIGIBLE_RATIO &&
    Math.abs(right) < NEGLIGIBLE_RATIO &&
    Math.abs(top) < NEGLIGIBLE_RATIO &&
    Math.abs(bottom) < NEGLIGIBLE_RATIO
  ) {
    return null;
  }

  // Sobra menos que o mínimo (corte total) ou expande mais que o teto.
  const remainingH = 1 - horizontal;
  const remainingV = 1 - vertical;
  if (
    remainingH < MIN_REMAINING_RATIO ||
    remainingV < MIN_REMAINING_RATIO ||
    remainingH > MAX_EXPANSION_RATIO ||
    remainingV > MAX_EXPANSION_RATIO
  ) {
    return null;
  }

  return {
    leftRatio: left,
    topRatio: top,
    rightRatio: right,
    bottomRatio: bottom,
  };
}

/**
 * Calcula a geometria de recorte a partir das dimensões da imagem e das proporções.
 *
 * Espelha a aritmética do `computeCropGeometry` do frontend
 * (`src/lib/professor-builder/localMediaCrop.ts`) e da fixture canônica
 * compartilhada (`src/tests/fixtures/crop-ratios.json`). Mudar este cálculo
 * quebra os dois lados do contrato.
 *
 * @param {number} width Largura da imagem original em pixels
 * @param {number} height Altura da imagem original em pixels
 * @param {object} ratios Proporções de corte relativas
 * @param {number} [ratios.leftRatio=0]
 * @param {number} [ratios.topRatio=0]
 * @param {number} [ratios.rightRatio=0]
 * @param {number} [ratios.bottomRatio=0]
 * @returns {{ originX: number, originY: number, targetW: number, targetH: number, needsPadding: boolean } | null}
 *   `null` quando `normalizeCropRatios` descarta o recorte (sem sobras
 *   válidas, expansão absurda ou zerado por `NEGLIGIBLE_RATIO`).
 */
export function computeCropGeometry(width, height, ratios = {}) {
  const normalized = normalizeCropRatios(ratios);
  if (!normalized) {
    return null;
  }

  const { leftRatio, topRatio, rightRatio, bottomRatio } = normalized;

  const originX = Math.round(width * leftRatio);
  const originY = Math.round(height * topRatio);
  const targetW = Math.max(1, Math.round(width * (1 - leftRatio - rightRatio)));
  const targetH = Math.max(
    1,
    Math.round(height * (1 - topRatio - bottomRatio)),
  );

  // A região pedida escapa da imagem em algum lado: é preenchimento, não corte.
  const needsPadding =
    originX < 0 ||
    originY < 0 ||
    originX + targetW > width ||
    originY + targetH > height;

  return { originX, originY, targetW, targetH, needsPadding };
}

/**
 * Executa o recorte físico de um buffer de imagem a partir de proporções.
 *
 * Proporções positivas cortam a partir da borda; negativas expandem a tela com
 * fundo transparente (o quadro do slide mostra mais área do que a imagem tem).
 * Quando há expansão a saída é sempre PNG, para preservar a transparência.
 *
 * @param {object} params
 * @param {Buffer} params.buffer Buffer original da imagem
 * @param {string} [params.contentType] Tipo MIME da imagem
 * @param {string} [params.filePath] Caminho ou nome do arquivo
 * @param {object} params.crop Proporções de corte relativas
 * @param {number} [params.crop.leftRatio=0]
 * @param {number} [params.crop.topRatio=0]
 * @param {number} [params.crop.rightRatio=0]
 * @param {number} [params.crop.bottomRatio=0]
 * @returns {{ buffer: Buffer, width: number, height: number, cropped: boolean, contentType: string, extension: string }}
 */
export function cropImageBuffer({
  buffer,
  contentType = "",
  filePath = "",
  crop = {},
}) {
  const sourceFormat = resolveMagickFormat(contentType, filePath);
  const untouched = (width, height) => ({
    buffer,
    width,
    height,
    cropped: false,
    contentType,
    extension: `.${sourceFormat}`,
  });

  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return untouched(0, 0);
  }

  const rawDims = readImageDimensions(buffer);
  if (!rawDims || !rawDims.width || !rawDims.height) {
    return untouched(0, 0);
  }

  const geo = computeCropGeometry(rawDims.width, rawDims.height, crop);
  if (!geo) {
    return untouched(rawDims.width, rawDims.height);
  }

  const { originX, originY, targetW, targetH, needsPadding } = geo;

  const magickCmd = detectMagickCommand();
  if (!magickCmd) {
    return untouched(targetW, targetH);
  }

  const format = needsPadding ? "png" : sourceFormat;
  const outContentType = needsPadding ? "image/png" : contentType;
  const geometry = `${targetW}x${targetH}${signed(originX)}${signed(originY)}`;
  const args = needsPadding
    ? [
        "-",
        "-background",
        "none",
        "-extent",
        geometry,
        "+repage",
        `${format}:-`,
      ]
    : ["-", "-crop", geometry, "+repage", `${format}:-`];

  try {
    const res = spawnSync(magickCmd, args, {
      input: buffer,
      maxBuffer: 50 * 1024 * 1024,
    });

    if (res.status === 0 && res.stdout && res.stdout.length > 0) {
      const croppedDims = readImageDimensions(res.stdout);
      return {
        buffer: res.stdout,
        width: croppedDims?.width || targetW,
        height: croppedDims?.height || targetH,
        cropped: true,
        contentType: outContentType,
        extension: `.${format}`,
      };
    }
  } catch {
    // Falha silenciosa com fallback para imagem original
  }

  return untouched(targetW, targetH);
}

/**
 * Formata um deslocamento de geometria do ImageMagick, que exige sinal
 * explícito ("+10" / "-10").
 *
 * @param {number} value
 * @returns {string}
 */
function signed(value) {
  return value < 0 ? String(value) : `+${value}`;
}
