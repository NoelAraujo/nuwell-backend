// Binários da sala ficam em disco. O Redis continua guardando o documento e as vagas.
import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { link, mkdir, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { AppError } from "../../errors/AppError.js";

const LIMITE = 600_000_000;
const SALA = /^[0-9a-f-]{36}$/;
const VIDEO = /^video-[0-9a-f-]{32,36}\.(mp4|webm)$/;
export const pastaPadraoVideos = () =>
  process.env.COLAB_VIDEO_DIR || join(tmpdir(), "nuwell-colab-videos");

export const erroLimiteVideo = () =>
  new AppError("O vídeo excede o limite de 600 MB.", 413, "E_TAMANHO");

function caminho(raiz, id, arquivo) {
  if (!SALA.test(id) || !VIDEO.test(arquivo))
    throw AppError.badRequest("Identificador de vídeo inválido.");
  return join(raiz, id, arquivo);
}

export async function gravarVideo(raiz, id, arquivo, fluxo, confirmar) {
  const destino = caminho(raiz, id, arquivo);
  const pasta = join(raiz, id);
  const temporario = join(pasta, `.${randomUUID()}.tmp`);
  await mkdir(pasta, { recursive: true });
  try {
    let total = 0;
    const medir = new Transform({
      transform(chunk, _encoding, callback) {
        total += chunk.length;
        callback(null, total <= LIMITE ? chunk : undefined);
      },
    });
    await pipeline(
      fluxo,
      medir,
      createWriteStream(temporario, { flags: "wx" }),
    );
    if (total > LIMITE) throw erroLimiteVideo();
    if (!total) throw AppError.badRequest("O vídeo está vazio.");
    await confirmar();
    // Publica de forma atômica e preserva o primeiro arquivo se houver reenvios concorrentes.
    await link(temporario, destino).catch((erro) => {
      if (erro.code !== "EEXIST") throw erro;
    });
  } finally {
    await rm(temporario, { force: true });
  }
}

export async function abrirVideo(raiz, id, arquivo) {
  const destino = caminho(raiz, id, arquivo);
  const info = await stat(destino).catch((erro) => {
    if (erro.code === "ENOENT") return null;
    throw erro;
  });
  if (!info?.isFile()) throw AppError.notFound("Vídeo não encontrado.");
  return {
    tamanho: info.size,
    tipo: arquivo.endsWith(".mp4") ? "video/mp4" : "video/webm",
    fluxo: createReadStream(destino),
  };
}

export async function limparVideos(raiz, temSala) {
  const pastas = await readdir(raiz, { withFileTypes: true }).catch((erro) => {
    if (erro.code === "ENOENT") return [];
    throw erro;
  });
  for (const pasta of pastas) {
    if (
      pasta.isDirectory() &&
      SALA.test(pasta.name) &&
      !(await temSala(pasta.name))
    )
      await rm(join(raiz, pasta.name), { recursive: true, force: true });
  }
}

export { LIMITE as LIMITE_VIDEO_COLAB };
