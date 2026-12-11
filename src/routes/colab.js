/** HTTP da edição em grupo: criar sala, entrar e imagens. */
import { pipeline } from "node:stream/promises";
import {
  erroLimiteVideo,
  LIMITE_VIDEO_COLAB,
} from "../services/colab/videos.js";
import express, { Router } from "express";
import { createRateLimiter } from "../middleware/rateLimiter.js";

export function createColabRouter({ salas }) {
  const router = Router();
  const rota = (tarefa) => async (req, res, next) => {
    try {
      await tarefa(req, res);
    } catch (erro) {
      next(erro);
    }
  };
  const criacao = createRateLimiter({ limit: 30, windowMs: 60_000 });
  const chaveDe = (req) => String(req.get("x-colab-chave") ?? "");

  router.post(
    "/salas",
    criacao,
    rota(async (req, res) => {
      res.status(201).json(await salas.criar(req.body ?? {}));
    }),
  );

  router.post(
    "/entrar",
    rota(async (req, res) => {
      res.json(await salas.entrar({ ...(req.body ?? {}), ip: req.ip }));
    }),
  );

  router.put(
    "/salas/:id/videos/:arquivo",
    rota(async (req, res) => {
      if (Number(req.get("content-length")) > LIMITE_VIDEO_COLAB) {
        req.resume();
        throw erroLimiteVideo();
      }
      await salas.guardarVideo(
        req.params.id,
        chaveDe(req),
        req.params.arquivo,
        req,
      );
      res.status(201).json({});
    }),
  );

  router.get(
    "/salas/:id/videos/:arquivo",
    rota(async (req, res) => {
      const video = await salas.video(
        req.params.id,
        chaveDe(req),
        req.params.arquivo,
      );
      res.set({
        "Content-Type": video.tipo,
        "Content-Length": String(video.tamanho),
        "X-Content-Type-Options": "nosniff",
        "Cross-Origin-Resource-Policy": "cross-origin",
        "Cache-Control": "no-store, no-transform",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      });
      if (req.method === "HEAD") {
        video.fluxo.destroy();
        res.end();
        return;
      }
      await pipeline(video.fluxo, res);
    }),
  );

  router.put(
    "/salas/:id/imagens/:hash",
    express.raw({ type: () => true, limit: "30mb" }),
    rota(async (req, res) => {
      await salas.guardarImagem(
        req.params.id,
        chaveDe(req),
        req.params.hash,
        String(req.get("x-colab-tipo") ?? ""),
        req.body,
      );
      res.status(201).json({});
    }),
  );

  router.get(
    "/salas/:id/imagens/:hash",
    rota(async (req, res) => {
      const imagem = await salas.imagem(
        req.params.id,
        chaveDe(req),
        req.params.hash,
      );
      res.set({
        "Content-Type": "application/octet-stream",
        "X-Colab-Tipo": imagem.tipo,
        "X-Content-Type-Options": "nosniff",
        "Cross-Origin-Resource-Policy": "cross-origin",
        "Cache-Control": "no-store",
        "Access-Control-Expose-Headers": "X-Colab-Tipo",
      });
      res.end(imagem.dados);
    }),
  );

  return router;
}
