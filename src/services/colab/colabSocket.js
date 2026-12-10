/**
 * Transporte em tempo real da sala. Fica num servidor Socket.IO próprio
 * (caminho `/colab-socket`) para não mexer nos limites das atividades ao vivo.
 */
import { Server } from "socket.io";
import { AppError } from "../../errors/AppError.js";

const canal = (id) => `sala:${id}`;
const codigoDoErro = (erro) =>
  erro instanceof AppError ? erro.code : "E_SERVER";

export function setupColabSocket(server, { salas, logger, origens }) {
  const io = new Server(server, {
    path: "/colab-socket",
    maxHttpBufferSize: salas.limites.documentoMax * 2,
    cors: { origin: origens.length ? origens : "*", credentials: true },
    pingInterval: 10000,
    pingTimeout: 8000,
    // Sem isto, este servidor derrubaria os upgrades do Socket.IO das atividades.
    destroyUpgrade: false,
  });

  const informar = async (id) => {
    const info = await salas.info(id);
    if (info) io.to(canal(id)).emit("sala", info);
  };
  const desligar = async (id, filtro, evento) => {
    for (const socket of await io.in(canal(id)).fetchSockets()) {
      if (!filtro(socket)) continue;
      socket.emit(evento);
      socket.disconnect(true);
    }
  };
  const ouvintes = {
    sala: (id) => informar(id).catch((e) => logger?.error(e.message)),
    removida: (id, pessoaId) =>
      desligar(id, (s) => s.data.pessoaId === pessoaId, "removido"),
    apagada: (id) => desligar(id, () => true, "apagada"),
    arquivo: (id, hash) => io.to(canal(id)).emit("arquivo", hash),
  };
  for (const [nome, ouvinte] of Object.entries(ouvintes))
    salas.on(nome, ouvinte);

  io.use(async (socket, next) => {
    const { salaId, chave } = socket.handshake.auth ?? {};
    try {
      const { pessoa, meta } = await salas.membro(
        String(salaId),
        String(chave),
      );
      Object.assign(socket.data, { salaId, chave, pessoaId: pessoa.id, meta });
      await salas.conectar(salaId, pessoa, meta);
      // Quem cai durante a conferência nunca emite "disconnect": sem desfazer
      // aqui, a aba fantasma ocupa a vaga até o servidor reiniciar.
      if (socket.conn.readyState !== "open") {
        await salas.desconectar(salaId, pessoa.id);
        return next(new Error("E_SERVER"));
      }
      socket.once("disconnect", () => {
        salas
          .desconectar(salaId, pessoa.id)
          .catch((e) => logger?.error(e.message));
        io.to(canal(salaId)).emit("saiu", socket.id);
      });
      next();
    } catch (erro) {
      next(new Error(codigoDoErro(erro)));
    }
  });

  io.on("connection", (socket) => {
    const { salaId, chave, pessoaId } = socket.data;
    socket.join(canal(salaId));
    const janela = { inicio: 0, total: 0 };

    const responder = (tarefa) => async (carga, ack) => {
      try {
        const resposta = await tarefa(carga ?? {});
        ack?.({ ok: true, ...resposta });
      } catch (erro) {
        if (!(erro instanceof AppError)) logger?.error(erro.message);
        ack?.({ ok: false, erro: codigoDoErro(erro), mensagem: erro.message });
      }
    };

    socket.on(
      "sync",
      responder(async ({ vetor }) => {
        await salas.membro(salaId, chave);
        return {
          ...(await salas.estadoPara(salaId, vetor)),
          sala: await salas.info(salaId),
        };
      }),
    );

    socket.on(
      "mudanca",
      responder(async ({ dados }) => {
        const agora = Date.now();
        if (agora - janela.inicio >= 1000)
          Object.assign(janela, { inicio: agora, total: 0 });
        if (++janela.total > salas.limites.mudancasPorSegundo)
          throw new AppError("Alterações rápidas demais.", 429, "E_RITMO");
        await salas.membro(salaId, chave);
        await salas.receber(salaId, dados);
        socket.to(canal(salaId)).emit("mudanca", { dados, pessoaId });
        return {};
      }),
    );

    // Cursor e “quem está onde”: efêmero, não vai para o documento.
    socket.on("presenca", (estado) => {
      if (JSON.stringify(estado ?? null).length > 2000) return;
      socket
        .to(canal(salaId))
        .emit("presenca", { id: socket.id, pessoaId, estado });
    });

    socket.on(
      "acao",
      responder(async (carga) => {
        await salas.acao(salaId, chave, carga);
        return {};
      }),
    );

    informar(salaId).catch((e) => logger?.error(e.message));
  });

  return {
    io,
    fechar() {
      for (const [nome, ouvinte] of Object.entries(ouvintes))
        salas.off(nome, ouvinte);
      io.disconnectSockets(true);
      io.engine.close();
    },
  };
}
