/** Salas gravadas antes desta versão são atualizadas ao primeiro acesso. */
const VERSAO = 2;

/**
 * Regras da sala de edição em grupo: vagas, papéis, prazos e o documento Yjs.
 *
 * Papéis próprios (`dono` e coautor): nada aqui usa os tokens de professor ou
 * aluno das atividades ao vivo. A credencial é a chave aleatória que cada
 * pessoa guarda no navegador; o papel é consultado no servidor a cada ação, e
 * remover alguém vale na mesma hora.
 */
import { createHash, randomBytes, randomUUID } from "crypto";
import { EventEmitter } from "events";
import { setImmediate } from "timers";
import * as Y from "yjs";
import { AppError } from "../../errors/AppError.js";
import { SalaStore } from "./salaStore.js";
import {
  abrirVideo,
  gravarVideo,
  limparVideos,
  pastaPadraoVideos,
} from "./videos.js";

export const LIMITES_PADRAO = Object.freeze({
  duracaoMs: 48 * 60 * 60 * 1000,
  retencaoMs: 10 * 60 * 1000,
  donoForaMs: 15 * 60 * 1000,
  varreduraMs: 5000,
  documentoMax: 5 * 1024 * 1024,
  imagensMax: 80 * 1024 * 1024,
  errosPorMinuto: 30,
  mudancasPorSegundo: 40,
});

const ALFABETO = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
// Imagens e modelos 3D (GLB) que viajam com a apresentação.
const TIPOS_DE_IMAGEM =
  /^(image\/(png|jpeg|gif|webp|svg\+xml|avif)|model\/gltf-binary)$/;
const COMPACTAR_A_CADA = 200;

// 24 símbolos de 32 (120 bits): só circula dentro de um link e não se confunde com os 8 do aluno.
export const gerarCodigo = () =>
  [...randomBytes(24)].map((b) => ALFABETO[b % ALFABETO.length]).join("");
export const normalizarCodigo = (texto) =>
  String(texto ?? "")
    .toUpperCase()
    .replace(/[\s-]/g, "");
const hashDaChave = (chave) =>
  createHash("sha256").update(String(chave)).digest("hex");
const limparTexto = (texto, maximo) =>
  String(texto ?? "")
    .replace(/\p{Cc}/gu, "")
    .trim()
    .slice(0, maximo);

export class SalaService extends EventEmitter {
  constructor({
    redis,
    logger,
    limites = {},
    pastaVideos = pastaPadraoVideos(),
  }) {
    super();
    this.store = new SalaStore(redis);
    this.logger = logger;
    this.pastaVideos = pastaVideos;
    this.limites = { ...LIMITES_PADRAO, ...limites };
    /** Salas em memória neste processo (uma instância na primeira versão). */
    this.abertas = new Map();
    this.varredura = null;
  }

  iniciar() {
    this.varredura ??= setInterval(() => {
      this.varrer().catch((erro) =>
        this.logger?.error(`colab: varredura falhou: ${erro.message}`),
      );
    }, this.limites.varreduraMs);
    this.varredura.unref?.();
  }

  parar() {
    clearInterval(this.varredura);
    this.varredura = null;
    for (const sala of this.abertas.values()) sala.doc.destroy();
    this.abertas.clear();
  }

  async criar({ nome, vagas, apelido, grupoId, estado }) {
    const total = Number(vagas);
    if (!Number.isInteger(total) || total < 2 || total > 8)
      throw AppError.badRequest("A sala tem de 2 a 8 vagas.");
    const inicial = estado ? Buffer.from(estado, "base64") : null;
    if (inicial) {
      if (inicial.length > this.limites.documentoMax)
        throw new AppError("Apresentação grande demais.", 413, "E_TAMANHO");
      validarMudanca(inicial);
    }
    const id = randomUUID();
    const chave = randomBytes(32).toString("base64url");
    const pessoa = this.novaPessoa(apelido);
    const agora = Date.now();
    const meta = {
      id,
      nome: limparTexto(nome, 80) || "Sala",
      codigo: gerarCodigo(),
      vagas: total,
      // Sem as imagens, os colegas veem quadros cinza no lugar: elas sempre viajam.
      imagens: true,
      versao: VERSAO,
      grupoId: limparTexto(grupoId, 64) || randomUUID(),
      donoId: pessoa.id,
      criadaEm: agora,
      fimEm: agora + this.limites.duracaoMs,
      encerradaEm: 0,
      donoForaDesde: agora,
      fechada: false,
      pausada: false,
    };
    await this.store.criar(
      meta,
      this.limites.duracaoMs + this.limites.retencaoMs,
    );
    await this.store.ocuparVaga(id, hashDaChave(chave), pessoa);
    if (inicial) await this.store.acrescentarMudanca(id, inicial);
    return {
      salaId: id,
      codigo: meta.codigo,
      chave,
      pessoaId: pessoa.id,
      grupoId: meta.grupoId,
    };
  }

  novaPessoa(apelido) {
    return {
      id: randomBytes(6).toString("hex"),
      apelido: limparTexto(apelido, 24) || "Sem nome",
      desde: Date.now(),
    };
  }

  /**
   * Entrada por código. Só tentativa com código errado conta para o limite: uma
   * turma inteira sai pelo mesmo IP. Quem já tem vaga nunca é barrado.
   */
  async entrar({ codigo, apelido, chave, grupoId, ip }) {
    const bloqueado =
      (await this.store.erros(ip)) >= this.limites.errosPorMinuto;
    const id = await this.store.salaDoCodigo(normalizarCodigo(codigo));
    const meta = id ? await this.store.meta(id) : null;
    const temVaga =
      meta && chave
        ? Boolean(await this.store.pessoa(id, hashDaChave(chave)))
        : false;
    if (bloqueado && !temVaga)
      throw new AppError(
        "Muitas tentativas com código errado nesta rede. Aguarde um minuto.",
        429,
        "E_RATE_LIMIT",
      );
    if (!meta) {
      await this.store.contarErro(ip);
      throw new AppError("Código não encontrado.", 404, "E_CODIGO");
    }
    if (grupoId && grupoId !== meta.grupoId)
      throw new AppError("Sua cópia é de outra apresentação.", 409, "E_GRUPO");
    const minha = temVaga ? chave : randomBytes(32).toString("base64url");
    let pessoa = temVaga
      ? await this.store.pessoa(id, hashDaChave(minha))
      : await this.retomarVaga(meta, apelido, hashDaChave(minha));
    if (!pessoa) {
      pessoa = this.novaPessoa(apelido);
      const resultado = await this.store.ocuparVaga(
        id,
        hashDaChave(minha),
        pessoa,
      );
      if (resultado === "cheia")
        throw new AppError("A sala está cheia.", 409, "E_CHEIA");
      if (resultado === "fechada")
        throw new AppError(
          "A entrada nesta sala está fechada.",
          423,
          "E_FECHADA",
        );
      if (resultado === "sumiu")
        throw new AppError("Código não encontrado.", 404, "E_CODIGO");
      this.emit("sala", id);
    }
    return {
      salaId: id,
      chave: minha,
      pessoaId: pessoa.id,
      grupoId: meta.grupoId,
      nome: meta.nome,
    };
  }

  /**
   * Quem perdeu a chave (outro computador, dados do navegador apagados) volta à
   * própria vaga com o mesmo apelido. Só vale para quem já esteve conectado e
   * está fora. A vaga do dono fica de fora: daria o comando a qualquer um com o link.
   */
  async retomarVaga(meta, apelido, novoHash) {
    const nome = limparTexto(apelido, 24).toLocaleLowerCase("pt-BR");
    if (!nome || meta.encerradaEm) return null;
    const online = this.abertas.get(meta.id)?.online;
    for (const [hash, pessoa] of await this.store.pessoas(meta.id)) {
      if (
        pessoa.id !== meta.donoId &&
        pessoa.vistoEm &&
        !online?.get(pessoa.id) &&
        pessoa.apelido.toLocaleLowerCase("pt-BR") === nome &&
        (await this.store.trocarChave(meta.id, hash, novoHash))
      )
        return pessoa;
    }
    return null;
  }

  /**
   * Salas de versões antigas: valem o prazo atual, aceitam imagens e saem da
   * pausa automática, que não existe mais.
   */
  async atualizarSala(meta) {
    if (meta.versao < VERSAO && !meta.encerradaEm) {
      const campos = { versao: VERSAO, imagens: true, pausada: false };
      await this.store.gravarMeta(meta.id, campos);
      Object.assign(meta, campos);
      this.emit("sala", meta.id);
    }
    const fimEm = meta.criadaEm + this.limites.duracaoMs;
    if (meta.encerradaEm || meta.fimEm >= fimEm || Date.now() >= fimEm) return;
    await this.store.gravarMeta(meta.id, { fimEm });
    await this.store.esticar(
      meta.id,
      fimEm - Date.now() + this.limites.retencaoMs,
      meta.codigo,
    );
    meta.fimEm = fimEm;
  }

  /** Confere a credencial; é chamada em toda mensagem. */
  async membro(salaId, chave) {
    const meta = await this.store.meta(salaId);
    if (!meta) throw new AppError("A sala não existe mais.", 404, "E_SALA");
    const pessoa = await this.store.pessoa(salaId, hashDaChave(chave));
    if (!pessoa) throw new AppError("Você não está nesta sala.", 403, "E_VAGA");
    await this.atualizarSala(meta);
    return { meta, pessoa, chaveHash: hashDaChave(chave) };
  }

  async abrir(id) {
    let sala = this.abertas.get(id);
    if (!sala) {
      sala = { doc: new Y.Doc(), bytes: 0, online: new Map(), pronta: null };
      this.abertas.set(id, sala);
      sala.pronta = this.store.mudancas(id).then((lista) => {
        for (const dados of lista) {
          Y.applyUpdate(sala.doc, dados);
          sala.bytes += dados.length;
        }
      });
    }
    await sala.pronta;
    return sala;
  }

  async conectar(salaId, pessoa, meta) {
    const sala = await this.abrir(salaId);
    const abas = sala.online.get(pessoa.id) ?? 0;
    if (abas >= 2)
      throw new AppError(
        "Sua vaga já está aberta em duas abas.",
        409,
        "E_ABAS",
      );
    sala.online.set(pessoa.id, abas + 1);
    if (pessoa.id === meta.donoId)
      await this.store.gravarMeta(salaId, { donoForaDesde: 0 });
    this.emit("sala", salaId);
  }

  async desconectar(salaId, pessoaId) {
    const sala = this.abertas.get(salaId);
    if (!sala) return;
    const abas = (sala.online.get(pessoaId) ?? 1) - 1;
    if (abas > 0) sala.online.set(pessoaId, abas);
    else {
      sala.online.delete(pessoaId);
      await this.store.marcarVisto(salaId, pessoaId);
    }
    const meta = await this.store.meta(salaId);
    if (meta?.donoId === pessoaId && abas <= 0)
      await this.store.gravarMeta(salaId, { donoForaDesde: Date.now() });
    this.emit("sala", salaId);
  }

  async info(id) {
    const meta = await this.store.meta(id);
    if (!meta) return null;
    const online = this.abertas.get(id)?.online;
    const pessoas = [...(await this.store.pessoas(id)).values()]
      .sort((a, b) => a.desde - b.desde)
      .map((p) => ({ ...p, online: Boolean(online?.get(p.id)) }));
    return {
      ...meta,
      pessoas,
      assumirAPartirDe: meta.donoForaDesde
        ? meta.donoForaDesde + this.limites.donoForaMs
        : 0,
      apagaEm: meta.encerradaEm
        ? meta.encerradaEm + this.limites.retencaoMs
        : 0,
      agora: Date.now(),
    };
  }

  async estadoPara(id, vetor) {
    const { doc } = await this.abrir(id);
    return {
      dados: Y.encodeStateAsUpdate(
        doc,
        vetor ? new Uint8Array(vetor) : undefined,
      ),
      vetor: Y.encodeStateVector(doc),
    };
  }

  async receber(id, dados) {
    const meta = await this.store.meta(id);
    if (!meta) throw new AppError("A sala não existe mais.", 404, "E_SALA");
    if (meta.encerradaEm || Date.now() >= meta.fimEm)
      throw new AppError("A sala terminou.", 409, "E_FIM");
    if (meta.pausada)
      throw new AppError("A sala está pausada.", 409, "E_PAUSADA");
    const bytes = new Uint8Array(dados);
    validarMudanca(bytes);
    const sala = await this.abrir(id);
    if (sala.bytes + bytes.length > this.limites.documentoMax) {
      sala.bytes = Y.encodeStateAsUpdate(sala.doc).length;
      if (sala.bytes + bytes.length > this.limites.documentoMax)
        throw new AppError(
          "A apresentação passou do limite.",
          413,
          "E_TAMANHO",
        );
    }
    Y.applyUpdate(sala.doc, bytes);
    sala.bytes += bytes.length;
    const total = await this.store.acrescentarMudanca(id, bytes);
    if (total > COMPACTAR_A_CADA) {
      const estado = Y.encodeStateAsUpdate(sala.doc);
      sala.bytes = estado.length;
      await this.store.compactar(id, estado);
    }
  }

  async acao(salaId, chave, { tipo, pessoaId } = {}) {
    const { meta, pessoa, chaveHash } = await this.membro(salaId, chave);
    const soDono = () => {
      if (meta.donoId !== pessoa.id)
        throw new AppError(
          "Só o dono do grupo pode fazer isso.",
          403,
          "E_DONO",
        );
    };
    const outra = async () => {
      for (const [hash, p] of await this.store.pessoas(salaId))
        if (p.id === pessoaId) return { hash, p };
      throw new AppError("Pessoa não encontrada.", 404, "E_PESSOA");
    };
    switch (tipo) {
      case "remover": {
        soDono();
        const alvo = await outra();
        if (alvo.p.id === pessoa.id)
          throw AppError.badRequest("Para sair, use “Sair da sala”.");
        await this.store.removerPessoa(salaId, alvo.hash);
        this.emit("removida", salaId, alvo.p.id);
        break;
      }
      case "novoCodigo":
        soDono();
        await this.store.trocarCodigo(salaId, meta.codigo, gerarCodigo());
        break;
      case "fecharEntrada":
      case "abrirEntrada":
        soDono();
        await this.store.gravarMeta(salaId, {
          fechada: tipo === "fecharEntrada",
        });
        break;
      case "passarDono": {
        soDono();
        const alvo = await outra();
        await this.store.gravarMeta(salaId, {
          donoId: alvo.p.id,
          donoForaDesde: this.abertas.get(salaId)?.online.get(alvo.p.id)
            ? 0
            : Date.now(),
        });
        break;
      }
      case "assumirDono": {
        const online = this.abertas.get(salaId)?.online;
        const maisAntigo = [...(await this.store.pessoas(salaId)).values()]
          .filter((p) => p.id !== meta.donoId && online?.get(p.id))
          .sort((a, b) => a.desde - b.desde)[0];
        if (
          !meta.donoForaDesde ||
          Date.now() - meta.donoForaDesde < this.limites.donoForaMs ||
          maisAntigo?.id !== pessoa.id
        )
          throw new AppError("Ainda não dá para assumir.", 403, "E_DONO");
        await this.store.gravarMeta(salaId, {
          donoId: pessoa.id,
          donoForaDesde: 0,
        });
        break;
      }
      case "pausar":
        soDono();
        await this.store.gravarMeta(salaId, { pausada: true });
        break;
      case "retomar":
        await this.store.gravarMeta(salaId, { pausada: false });
        break;
      case "encerrar":
        soDono();
        await this.encerrar(salaId);
        return;
      case "sair": {
        await this.store.removerPessoa(salaId, chaveHash);
        const restantes = [...(await this.store.pessoas(salaId)).values()].sort(
          (a, b) => a.desde - b.desde,
        );
        if (!restantes.length) {
          await this.encerrar(salaId);
          return;
        }
        if (meta.donoId === pessoa.id)
          await this.store.gravarMeta(salaId, {
            donoId: restantes[0].id,
            donoForaDesde: 0,
          });
        // Depois da resposta, para quem saiu receber a confirmação.
        setImmediate(() => this.emit("removida", salaId, pessoa.id));
        break;
      }
      default:
        throw AppError.badRequest("Ação desconhecida.");
    }
    this.emit("sala", salaId);
  }

  /** Somente leitura por `retencaoMs`, para todos terminarem de baixar. */
  async encerrar(id) {
    const meta = await this.store.meta(id);
    if (!meta || meta.encerradaEm) return;
    await this.store.gravarMeta(id, { encerradaEm: Date.now() });
    await this.store.expirarEm(id, this.limites.retencaoMs, meta.codigo);
    this.emit("sala", id);
  }

  async varrer() {
    const agora = Date.now();
    for (const [id, sala] of this.abertas) {
      const meta = await this.store.meta(id);
      if (
        !meta ||
        (meta.encerradaEm &&
          agora - meta.encerradaEm >= this.limites.retencaoMs)
      ) {
        if (meta) await this.store.apagar(id, meta.codigo);
        sala.doc.destroy();
        this.abertas.delete(id);
        this.emit("apagada", id);
      } else if (!meta.encerradaEm && agora >= meta.fimEm) {
        await this.encerrar(id);
      }
    }
    await limparVideos(this.pastaVideos, (id) => this.store.meta(id));
  }

  async guardarVideo(salaId, chave, arquivo, fluxo) {
    const autorizar = async () => {
      const { meta } = await this.membro(salaId, chave);
      if (!meta.imagens)
        throw AppError.forbidden(
          "Esta sala não compartilha mídia.",
          "E_IMAGENS",
        );
      if (meta.encerradaEm || meta.pausada)
        throw AppError.conflict("A sala não está recebendo arquivos.", "E_FIM");
    };
    await autorizar();
    await gravarVideo(this.pastaVideos, salaId, arquivo, fluxo, autorizar);
    this.emit("arquivo", salaId, arquivo);
  }

  async video(salaId, chave, arquivo) {
    await this.membro(salaId, chave);
    return abrirVideo(this.pastaVideos, salaId, arquivo);
  }

  async guardarImagem(salaId, chave, hash, tipo, dados) {
    const { meta } = await this.membro(salaId, chave);
    if (!meta.imagens)
      throw new AppError("Esta sala não aceita imagens.", 403, "E_IMAGENS");
    if (meta.encerradaEm) throw new AppError("A sala terminou.", 409, "E_FIM");
    if (!TIPOS_DE_IMAGEM.test(tipo))
      throw AppError.badRequest("Formato de imagem não aceito.");
    if (createHash("sha256").update(dados).digest("hex") !== hash)
      throw AppError.badRequest("A imagem não confere com o identificador.");
    const coube = await this.store.guardarImagem(
      salaId,
      hash,
      { tipo, dados },
      this.limites.imagensMax,
    );
    if (!coube)
      throw new AppError(
        "A sala chegou ao limite de imagens.",
        413,
        "E_TAMANHO",
      );
    // Quem espera por este arquivo baixa na hora, sem esperar a próxima tentativa.
    this.emit("arquivo", salaId, hash);
  }

  async imagem(salaId, chave, hash) {
    await this.membro(salaId, chave);
    const imagem = await this.store.imagem(salaId, hash);
    if (!imagem) throw AppError.notFound("Imagem não encontrada.");
    return imagem;
  }
}

/** Recusa o que não é uma atualização Yjs legível antes de tocar no documento. */
function validarMudanca(bytes) {
  try {
    Y.decodeUpdate(bytes);
  } catch {
    throw AppError.badRequest("Alteração ilegível.");
  }
}
