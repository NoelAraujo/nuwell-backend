/**
 * Salas de edição em grupo com Redis de verdade (um servidor próprio, em porta
 * livre e sem disco). Sem `redis-server` na máquina, o arquivo é pulado.
 */
import { spawn, spawnSync } from "child_process";
import { createHash } from "crypto";
import { createServer } from "http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer as portaLivre } from "net";
import { createClient } from "redis";
import { io as Cliente } from "socket.io-client";
import request from "supertest";
import * as Y from "yjs";
import { createApp } from "../app.js";
import { container } from "../config/container.js";
import { setupColabSocket } from "../services/colab/colabSocket.js";
import { SalaService } from "../services/colab/salaService.js";
import { setupWebsocket } from "../services/websocket.js";

const temRedis = spawnSync("redis-server", ["--version"]).status === 0;
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const livre = () =>
  new Promise((resolve) => {
    const s = portaLivre().listen(0, () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

describe.skipIf(!temRedis)("edição em grupo: salas", () => {
  let processo,
    redis,
    salas,
    app,
    http,
    transporte,
    url,
    atividades,
    pastaVideos;
  const abertos = [];

  beforeAll(async () => {
    const porta = await livre();
    processo = spawn("redis-server", [
      "--port",
      String(porta),
      "--save",
      "",
      "--appendonly",
      "no",
    ]);
    redis = createClient({ url: `redis://127.0.0.1:${porta}` });
    redis.on("error", () => {});
    await redis.connect();
    pastaVideos = await mkdtemp(join(tmpdir(), "nuwell-colab-teste-"));
    salas = new SalaService({
      pastaVideos,
      redis,
      limites: { errosPorMinuto: 5, documentoMax: 20000, imagensMax: 100 },
    });
    app = createApp({
      colab: true,
      customContainer: {
        getLogger: () => container.getLogger(),
        getSalaService: () => salas,
        getStatsService: () => ({}),
        getAbuseListService: () => ({ isFlagged: async () => false }),
        getTokenService: () => ({}),
      },
    });
    http = createServer(app);
    transporte = setupColabSocket(http, { salas, origens: [] });
    await new Promise((r) => http.listen(0, r));
    url = `http://127.0.0.1:${http.address().port}`;
  }, 20000);

  beforeEach(async () => {
    await redis.flushAll();
  });
  afterEach(() => {
    for (const s of abertos.splice(0)) s.close();
  });
  afterAll(async () => {
    transporte?.fechar();
    atividades?.close();
    salas?.parar();
    await new Promise((r) => http?.close(r));
    await redis?.quit();
    processo?.kill();
    if (pastaVideos) await rm(pastaVideos, { recursive: true, force: true });
  });

  const criar = async (vagas = 4, extra = {}) =>
    (
      await request(app)
        .post("/api/colab/salas")
        .send({ nome: "Grupo", vagas, apelido: "Ana", ...extra })
        .expect(201)
    ).body.data;
  const entrar = (corpo) => request(app).post("/api/colab/entrar").send(corpo);

  const conectar = (pessoa, sala = pessoa.salaId) =>
    new Promise((resolve, reject) => {
      const socket = Cliente(url, {
        path: "/colab-socket",
        transports: ["websocket"],
        forceNew: true,
        reconnection: false,
        auth: { salaId: sala, chave: pessoa.chave },
      });
      abertos.push(socket);
      socket.eventos = [];
      socket.onAny((nome, carga) => socket.eventos.push([nome, carga]));
      socket.once("connect", () => resolve(socket));
      socket.once("connect_error", reject);
    });
  const pedir = (socket, evento, carga) =>
    socket.timeout(3000).emitWithAck(evento, carga);

  /** Um cliente Yjs mínimo: sincroniza e envia o que escreve. */
  async function participante(pessoa) {
    const socket = await conectar(pessoa);
    const doc = new Y.Doc();
    socket.on("mudanca", ({ dados }) =>
      Y.applyUpdate(doc, new Uint8Array(dados), "remoto"),
    );
    const sincronizar = async (s = socket) => {
      const r = await pedir(s, "sync", { vetor: Y.encodeStateVector(doc) });
      Y.applyUpdate(doc, new Uint8Array(r.dados), "remoto");
      const falta = Y.encodeStateAsUpdate(doc, new Uint8Array(r.vetor));
      await pedir(s, "mudanca", { dados: falta });
      return r;
    };
    await sincronizar();
    const escrever = (texto, posicao = doc.getText("t").length) => {
      const antes = Y.encodeStateVector(doc);
      doc.getText("t").insert(posicao, texto);
      return pedir(socket, "mudanca", {
        dados: Y.encodeStateAsUpdate(doc, antes),
      });
    };
    return { socket, doc, escrever, sincronizar };
  }

  it("20 entradas simultâneas numa sala de 4 resultam em exatamente 4", async () => {
    const dono = await criar(4);
    const respostas = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        entrar({ codigo: dono.codigo, apelido: `p${i}` }),
      ),
    );
    expect(respostas.filter((r) => r.status === 200)).toHaveLength(3);
    expect(
      respostas.filter((r) => r.body.error?.code === "E_CHEIA"),
    ).toHaveLength(17);
    expect((await salas.info(dono.salaId)).pessoas).toHaveLength(4);
  });

  it("entrega o vídeo da sala aos membros e recusa quem está fora", async () => {
    const dono = await criar(4, { imagens: true });
    const colega = (await entrar({ codigo: dono.codigo, apelido: "Bia" })).body
      .data;
    const destino = `/api/colab/salas/${dono.salaId}/videos/video-123456781234123412341234567890ab.webm`;
    const video = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x02]);

    try {
      await request(app)
        .put(destino)
        .type("application/octet-stream")
        .send(video)
        .expect(403);
      await request(app)
        .put(destino)
        .set("x-colab-chave", dono.chave)
        .type("application/octet-stream")
        .send(video)
        .expect(201);

      const resposta = await fetch(url + destino, {
        headers: { "x-colab-chave": colega.chave },
      });
      expect(resposta.status).toBe(200);
      expect(resposta.headers.get("content-type")).toBe("video/webm");
      expect(Buffer.from(await resposta.arrayBuffer()).equals(video)).toBe(
        true,
      );
      await request(app).get(destino).expect(403);
    } finally {
      await salas.store.apagar(dono.salaId, dono.codigo);
      await salas.varrer();
    }
  });

  it("vagas fora de 2 a 8 são recusadas", async () => {
    for (const vagas of [1, 9, 2.5])
      await request(app).post("/api/colab/salas").send({ vagas }).expect(400);
  });

  it("só código errado conta no limite; quem já tem vaga continua entrando", async () => {
    const dono = await criar(8);
    const colega = (await entrar({ codigo: dono.codigo, apelido: "Bia" })).body
      .data;
    for (let i = 0; i < 30; i++)
      await entrar({ codigo: dono.codigo, chave: colega.chave }).expect(200);
    for (let i = 0; i < 5; i++)
      await entrar({ codigo: "ZZZZZZZZ" }).expect(404);
    await entrar({ codigo: "ZZZZZZZZ" }).expect(429);
    await entrar({ codigo: dono.codigo, apelido: "novo" }).expect(429);
    const volta = await entrar({
      codigo:
        `${dono.codigo.slice(0, 4)}-${dono.codigo.slice(4)}`.toLowerCase(),
      chave: colega.chave,
    }).expect(200);
    expect(volta.body.data.pessoaId).toBe(colega.pessoaId);
  });

  it("40 pessoas da mesma rede entram em 5 salas e reconectam", async () => {
    const donos = [];
    for (let i = 0; i < 5; i++) donos.push(await criar(8));
    const pessoas = await Promise.all(
      donos.flatMap((dono) =>
        Array.from({ length: 7 }, async (_, i) => ({
          codigo: dono.codigo,
          ...(await entrar({ codigo: dono.codigo, apelido: `a${i}` })).body
            .data,
        })),
      ),
    );
    expect(pessoas.every((p) => p.chave)).toBe(true);
    const voltas = await Promise.all(
      pessoas.map((p) => entrar({ codigo: p.codigo, chave: p.chave })),
    );
    expect(voltas.every((r) => r.status === 200)).toBe(true);
    const todos = await Promise.all(
      [...donos, ...pessoas].map((p) => participante(p)),
    );
    expect(todos).toHaveLength(40);
    await Promise.all(todos.map((p) => p.escrever("x", 0)));
    await espera(400);
    for (const p of todos) expect(p.doc.getText("t").length).toBe(8);
  }, 30000);

  it("mesmo parágrafo, queda e volta, sem perda", async () => {
    const dono = await criar(2);
    const outro = (await entrar({ codigo: dono.codigo, apelido: "Bia" })).body
      .data;
    const a = await participante(dono);
    const b = await participante(outro);
    await a.escrever("base");
    await espera(100);
    await Promise.all([a.escrever("A ", 0), b.escrever(" B")]);
    await espera(150);
    expect(a.doc.getText("t").toString()).toBe("A base B");
    expect(b.doc.getText("t").toString()).toBe("A base B");
    b.socket.close();
    b.doc.getText("t").insert(0, "offline ");
    await a.escrever(" e mais");
    const volta = await conectar(outro);
    await b.sincronizar(volta);
    await espera(150);
    expect(a.doc.getText("t").toString()).toBe("offline A base B e mais");
    expect(b.doc.getText("t").toString()).toBe("offline A base B e mais");
  });

  it("o documento sobrevive à reinicialização do processo", async () => {
    const dono = await criar(2);
    const a = await participante(dono);
    await a.escrever("guardado");
    salas.abertas.clear();
    const estado = await salas.estadoPara(dono.salaId);
    const doc = new Y.Doc();
    Y.applyUpdate(doc, estado.dados);
    expect(doc.getText("t").toString()).toBe("guardado");
  });

  it("transições: novo código, remover, fechar e pausar", async () => {
    const dono = await criar(4);
    const bia = (await entrar({ codigo: dono.codigo, apelido: "Bia" })).body
      .data;
    const caio = (await entrar({ codigo: dono.codigo, apelido: "Caio" })).body
      .data;
    const a = await participante(dono);
    const b = await participante(bia);
    const c = await participante(caio);

    expect((await pedir(b.socket, "acao", { tipo: "novoCodigo" })).erro).toBe(
      "E_DONO",
    );
    expect((await pedir(a.socket, "acao", { tipo: "novoCodigo" })).ok).toBe(
      true,
    );
    const { codigo } = await salas.info(dono.salaId);
    expect(codigo).not.toBe(dono.codigo);
    await entrar({ codigo: dono.codigo }).expect(404);
    // Quem está dentro continua escrevendo e vendo.
    await b.escrever("depois do código");
    await espera(100);
    expect(a.doc.getText("t").toString()).toBe("depois do código");

    await pedir(a.socket, "acao", {
      tipo: "remover",
      pessoaId: caio.pessoaId,
    });
    await espera(150);
    expect(c.socket.connected).toBe(false);
    expect(c.socket.eventos.map(([n]) => n)).toContain("removido");
    await expect(conectar(caio)).rejects.toThrow("E_VAGA");
    await a.escrever("!");
    await espera(100);
    expect(b.doc.getText("t").toString()).toBe("depois do código!");
    expect(c.doc.getText("t").toString()).toBe("depois do código");

    await pedir(a.socket, "acao", { tipo: "fecharEntrada" });
    await entrar({ codigo }).expect(423);
    await entrar({ codigo, chave: bia.chave }).expect(200);

    await pedir(a.socket, "acao", { tipo: "pausar" });
    expect((await b.escrever("x")).erro).toBe("E_PAUSADA");
    await pedir(b.socket, "acao", { tipo: "retomar" });
    expect((await a.escrever("y")).ok).toBe(true);
  });

  it("no máximo duas abas por vaga", async () => {
    const dono = await criar(2);
    await conectar(dono);
    await conectar(dono);
    await expect(conectar(dono)).rejects.toThrow("E_ABAS");
  });

  it("queda durante a conexão não deixa aba fantasma ocupando a vaga", async () => {
    const dono = await salas.criar({ vagas: 2, apelido: "Ana" });
    const original = salas.conectar.bind(salas);
    salas.conectar = async (...args) => {
      await espera(200);
      return original(...args);
    };
    try {
      const socket = Cliente(url, {
        path: "/colab-socket",
        auth: { salaId: dono.salaId, chave: dono.chave },
        transports: ["websocket"],
        forceNew: true,
        reconnection: false,
      });
      await espera(80);
      socket.close();
      await espera(300);
    } finally {
      salas.conectar = original;
    }
    expect(salas.abertas.get(dono.salaId).online.size).toBe(0);
  });

  it("cair não libera a vaga; sair libera", async () => {
    const dono = await criar(2);
    const bia = (await entrar({ codigo: dono.codigo })).body.data;
    const b = await conectar(bia);
    b.close();
    await espera(100);
    await entrar({ codigo: dono.codigo }).expect(409);
    const volta = await conectar(bia);
    await pedir(volta, "acao", { tipo: "sair" });
    await entrar({ codigo: dono.codigo }).expect(200);
  });

  it("quem perdeu a chave volta à própria vaga com o mesmo apelido", async () => {
    const dono = await criar(2);
    const entrada = (apelido) => entrar({ codigo: dono.codigo, apelido });
    const bia = (await entrada("Bia")).body.data;
    // Quem acabou de entrar e ainda não conectou não perde a vaga para um xará.
    await entrada("Bia").expect(409);
    const b = await conectar(bia);
    await entrada("Bia").expect(409);
    b.close();
    await espera(100);
    const volta = (await entrada(" bia ")).body.data;
    expect(volta.pessoaId).toBe(bia.pessoaId);
    await conectar(volta);
    await expect(conectar(bia)).rejects.toThrow("E_VAGA");
    expect((await salas.info(dono.salaId)).pessoas).toHaveLength(2);
  });

  it("o nome do dono não dá o comando a quem só tem o link", async () => {
    const dono = await criar(2);
    const a = await conectar(dono);
    a.close();
    await espera(100);
    const outra = (await entrar({ codigo: dono.codigo, apelido: "Ana" })).body
      .data;
    expect(outra.pessoaId).not.toBe(dono.pessoaId);
  });

  it("sala criada com prazo menor passa a valer o prazo atual", async () => {
    salas.limites.duracaoMs = 60_000;
    const dono = await criar(2);
    salas.limites.duracaoMs = 48 * 60 * 60 * 1000;
    await conectar(dono);
    const info = await salas.info(dono.salaId);
    expect(info.fimEm - info.criadaEm).toBe(salas.limites.duracaoMs);
    for (const chave of [
      `colab:sala:${dono.salaId}`,
      `colab:sala:${dono.salaId}:pessoas`,
      `colab:codigo:${dono.codigo}`,
    ])
      expect(await redis.pTTL(chave)).toBeGreaterThan(47 * 60 * 60 * 1000);
  });

  it("sala antiga sai da pausa automática e passa a aceitar imagens", async () => {
    const dono = await criar(2);
    await salas.store.gravarMeta(dono.salaId, {
      imagens: false,
      pausada: true,
    });
    await redis.hDel(`colab:sala:${dono.salaId}`, "versao");
    const a = await participante(dono);
    const info = await salas.info(dono.salaId);
    expect([info.imagens, info.pausada]).toEqual([true, false]);
    expect((await a.escrever("de volta")).ok).toBe(true);
    // A pausa pedida depois disso continua valendo.
    await pedir(a.socket, "acao", { tipo: "pausar" });
    await salas.membro(dono.salaId, dono.chave);
    expect((await salas.info(dono.salaId)).pausada).toBe(true);
  });

  it("dono fora: o coautor mais antigo pode assumir depois do prazo", async () => {
    const dono = await criar(3);
    const bia = (await entrar({ codigo: dono.codigo })).body.data;
    const b = await conectar(bia);
    expect((await pedir(b, "acao", { tipo: "assumirDono" })).ok).toBe(false);
    salas.limites.donoForaMs = 50;
    await espera(80);
    expect((await pedir(b, "acao", { tipo: "assumirDono" })).ok).toBe(true);
    expect((await salas.info(dono.salaId)).donoId).toBe(bia.pessoaId);
    salas.limites.donoForaMs = 15 * 60 * 1000;
  });

  it("não pausa sozinha, encerra no fim e apaga após a retenção", async () => {
    const dono = await criar(2);
    const a = await participante(dono);
    await a.escrever("texto");
    const agora = Date.now();
    const relogio = vi
      .spyOn(Date, "now")
      .mockReturnValue(agora + 47 * 60 * 60 * 1000);
    await salas.varrer();
    relogio.mockRestore();
    expect((await salas.info(dono.salaId)).pausada).toBe(false);

    await salas.store.gravarMeta(dono.salaId, { fimEm: Date.now() - 1 });
    await salas.varrer();
    expect((await a.escrever("tarde")).erro).toBe("E_FIM");
    // Somente leitura: ainda dá para baixar.
    expect((await a.sincronizar()).sala.encerradaEm).toBeGreaterThan(0);
    await entrar({ codigo: dono.codigo }).expect(404);
    expect(
      await redis.pTTL(`colab:sala:${dono.salaId}:doc`),
    ).toBeLessThanOrEqual(salas.limites.retencaoMs);

    await salas.store.gravarMeta(dono.salaId, {
      encerradaEm: Date.now() - salas.limites.retencaoMs - 1,
    });
    await salas.varrer();
    await espera(100);
    expect(await redis.keys("colab:sala:*")).toEqual([]);
    expect(a.socket.connected).toBe(false);
  });

  it("recusa documento grande, atualização ilegível e cópia de outro grupo", async () => {
    const dono = await criar(2);
    const a = await participante(dono);
    expect((await a.escrever("x".repeat(30000))).erro).toBe("E_TAMANHO");
    expect(
      (await pedir(a.socket, "mudanca", { dados: Buffer.from([255, 255, 9]) }))
        .ok,
    ).toBe(false);
    const r = await entrar({ codigo: dono.codigo, grupoId: "outro" });
    expect(r.body.error.code).toBe("E_GRUPO");
  });

  it("imagens: sempre aceitas, hash, vaga, limite e apagamento", async () => {
    const sem = await criar(2);
    const com = await criar(2);
    const dados = Buffer.from("imagem de teste");
    const hash = createHash("sha256").update(dados).digest("hex");
    const enviar = (sala, chave, h = hash, corpo = dados) =>
      request(app)
        .put(`/api/colab/salas/${sala.salaId}/imagens/${h}`)
        .set("x-colab-chave", chave)
        .set("x-colab-tipo", "image/png")
        .set("content-type", "application/octet-stream")
        .send(corpo);
    await enviar(com, sem.chave).expect(403);
    await enviar(com, com.chave, "0".repeat(64)).expect(400);
    const avisado = await conectar(com);
    await enviar(com, com.chave).expect(201);
    await espera(50);
    expect(avisado.eventos).toContainEqual(["arquivo", hash]);
    const grande = Buffer.alloc(200, 1);
    await enviar(
      com,
      com.chave,
      createHash("sha256").update(grande).digest("hex"),
      grande,
    ).expect(413);
    const lida = await request(app)
      .get(`/api/colab/salas/${com.salaId}/imagens/${hash}`)
      .set("x-colab-chave", com.chave)
      .expect(200);
    expect(Buffer.from(lida.body).equals(dados)).toBe(true);
    await salas.encerrar(com.salaId);
    await salas.store.apagar(com.salaId, com.codigo);
    expect(await redis.keys(`colab:sala:${com.salaId}*`)).toEqual([]);
  });

  it("sem a flag, as rotas não existem", async () => {
    const semColab = createApp({ colab: false });
    await request(semColab).post("/api/colab/salas").send({}).expect(404);
  });

  it("convive com o Socket.IO das atividades no mesmo servidor", async () => {
    // O servidor das atividades continua atendendo o próprio caminho.
    atividades = setupWebsocket(http, {
      getLogger: () => container.getLogger(),
      getRedis: () => redis,
      getRedisPubClient: () => redis.duplicate(),
      getRedisSubClient: () => redis.duplicate(),
      getTokenService: () => ({}),
      getAbuseListService: () => ({ isFlagged: async () => false }),
    });
    const resposta = await fetch(
      `${url}/socket.io/?EIO=4&transport=polling`,
    ).then((r) => r.text());
    expect(resposta).toContain('"sid"');
    const dono = await criar(2);
    expect((await conectar(dono)).connected).toBe(true);
  });
});
