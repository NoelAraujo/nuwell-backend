import crypto from "crypto";

/**
 * Métricas públicas do NuWell.
 *
 * ## O que este serviço guarda
 *
 * Só existem dois tipos de dado no Redis:
 *
 * 1. **Contadores** — números inteiros por dia e um total acumulado. Não
 *    descrevem ninguém: `stats:t:class_delivered = 61` é só um número.
 * 2. **Um esboço HyperLogLog por janela** — usado para estimar quantos
 *    professores distintos apareceram na janela. O esboço não guarda os
 *    hashes que recebeu; guarda apenas os contadores internos do algoritmo.
 *    Mesmo com o sal em mãos não há como voltar de um esboço para uma pessoa,
 *    porque os hashes já não estão mais lá.
 *
 * Nunca entra aqui: IP, user-agent, cookie ou qualquer identificador vindo do
 * navegador. IP e user-agent existem apenas durante o cálculo do hash e são
 * descartados na mesma requisição.
 *
 * ## Por que o sal vive a janela inteira (e não um dia)
 *
 * Deduplicar dentro de 90 dias exige um identificador estável por 90 dias. Com
 * sal diário, a mesma pessoa vira números diferentes a cada dia e a união dos
 * esboços a contaria até 90 vezes. Então o sal nasce com a janela e é
 * **destruído quando ela termina** — a partir daí ninguém consegue gerar um
 * hash que se conecte àquela janela, nem nós.
 */

/** Tamanho da janela de apuração, em dias. */
export const JANELA_DIAS = 90;

/**
 * Data-âncora das janelas. As janelas são blocos fixos de 90 dias contados a
 * partir daqui, então elas não dependem de quando o site entrou no ar e duas
 * pessoas calculando a mesma data chegam à mesma janela.
 */
const ANCORA_MS = Date.UTC(2026, 0, 1);

const MS_POR_DIA = 24 * 60 * 60 * 1000;

/** Retenção de cada tipo de dado, em dias. */
export const RETENCAO_DIAS = Object.freeze({
  /** Contadores diários: só números, sem dado pessoal. Alimentam o gráfico. */
  contadores: 400,
  /** Esboços por janela: irreversíveis, mas ainda assim com prazo. */
  esbocos: 400,
  /** Marca de "já contei esta chave única" — evita contar duas vezes. */
  vistos: 90,
});

/** Eventos aceitos. A lista é o contrato: a validação da rota sai daqui. */
export const EVENTOS = Object.freeze({
  HOME_VIEW: "home_view",
  DOCS_VIEW: "docs_view",
  DONATION_OPEN: "donation_open",
  IMPORT: "import",
  BUILD: "build",
  SESSION_OPEN: "session_open",
  STUDENT_JOIN: "student_join",
  CLASS_DELIVERED: "class_delivered",
  /**
   * O professor copiou o convite da turma. É o degrau que mede se o loop de
   * divulgação por aula está acontecendo — sem o convite, o aluno nunca chega.
   */
  INVITE_COPIED: "invite_copied",
  /**
   * Um aluno clicou em "sou professor, quero isso na minha aula". É a única
   * aquisição que sai de graça de dentro da aula.
   */
  STUDENT_CTA_CLICK: "student_cta_click",
});

export const LISTA_EVENTOS = Object.freeze(Object.values(EVENTOS));

/**
 * Formatos de arquivo que o professor pode importar. `other` cobre o que não
 * estiver mapeado, para nenhum evento ser perdido por formato desconhecido.
 */
export const LISTA_FORMATOS = Object.freeze([
  "tex",
  "pptx",
  "md",
  "ipynb",
  "image",
  "other",
]);

/**
 * Eventos que representam uma pessoa ativa (e não uma ação qualquer). Só esses
 * alimentam o esboço de professores distintos.
 */
const EVENTOS_DE_PESSOA = new Set([EVENTOS.SESSION_OPEN]);

const diaISO = (data) => data.toISOString().slice(0, 10);

/** Primeiro dia do bloco de 90 dias que contém a data. */
const inicioDaJanela = (data) => {
  const meiaNoiteUTC = Date.UTC(
    data.getUTCFullYear(),
    data.getUTCMonth(),
    data.getUTCDate(),
  );
  const indice = Math.floor(
    (meiaNoiteUTC - ANCORA_MS) / MS_POR_DIA / JANELA_DIAS,
  );
  return new Date(ANCORA_MS + indice * JANELA_DIAS * MS_POR_DIA);
};

const fimDaJanela = (inicio) =>
  new Date(inicio.getTime() + JANELA_DIAS * MS_POR_DIA);

/** Lista de dias (mais antigo primeiro) terminando hoje, inclusive. */
const ultimosDias = (data, quantidade) => {
  const dias = [];
  for (let i = quantidade - 1; i >= 0; i -= 1) {
    dias.push(diaISO(new Date(data.getTime() - i * MS_POR_DIA)));
  }
  return dias;
};

const emSegundos = (data) => Math.floor(data.getTime() / 1000);

const somar = (valores) =>
  valores.reduce((total, valor) => total + (Number(valor) || 0), 0);

const chaves = {
  contador: (evento, dia) => `stats:c:${evento}:${dia}`,
  total: (evento) => `stats:t:${evento}`,
  formato: (formato, dia) => `stats:f:${formato}:${dia}`,
  totalFormato: (formato) => `stats:tf:${formato}`,
  esboco: (inicioISO) => `stats:u:${inicioISO}`,
  sal: (inicioISO) => `stats:salt:${inicioISO}`,
  visto: (evento, chaveUnica) => `stats:seen:${evento}:${chaveUnica}`,
};

export class StatsService {
  /**
   * @param {object} deps
   * @param {import('redis').RedisClientType} deps.redis
   * @param {{info: Function, error: Function}} [deps.logger]
   * @param {() => Date} [deps.agora] - Injetável para teste.
   */
  constructor({ redis, logger = null, agora = () => new Date() }) {
    this.redis = redis;
    this.logger = logger;
    this.agora = agora;
  }

  /**
   * Sal da janela. Criado na primeira escrita e destruído quando a janela
   * termina — depois disso nenhum hash daquela janela pode ser reproduzido.
   */
  async #salDaJanela(inicio) {
    const inicioISO = diaISO(inicio);
    const chave = chaves.sal(inicioISO);

    const existente = await this.redis.get(chave);
    if (existente) return existente;

    const candidato = crypto.randomBytes(24).toString("hex");
    const multi = this.redis.multi();
    // NX: se outra requisição criou o sal neste meio-tempo, o dela prevalece.
    multi.set(chave, candidato, { NX: true });
    multi.expireAt(chave, emSegundos(fimDaJanela(inicio)));
    await multi.exec();

    return this.redis.get(chave);
  }

  /**
   * Converte um visitante em hash de uso único. O resultado não é guardado em
   * lugar nenhum — vai direto para dentro do esboço.
   */
  async #hashVisitante({ ip, userAgent, inicio }) {
    const sal = await this.#salDaJanela(inicio);
    if (!sal) return null;
    return crypto
      .createHash("sha256")
      .update(`${ip}|${userAgent}|${sal}`)
      .digest("hex");
  }

  /**
   * Registra um evento.
   *
   * @param {object} dados
   * @param {string} dados.evento
   * @param {string|null} [dados.formato]
   * @param {string|null} [dados.ip]
   * @param {string|null} [dados.userAgent]
   * @param {string|null} [dados.chaveUnica] - Quando informado, o evento conta
   *   só na primeira vez para aquela chave (ex.: id da sessão).
   * @returns {Promise<{contabilizado: boolean}>}
   */
  async registrar({
    evento,
    formato = null,
    ip = null,
    userAgent = null,
    chaveUnica = null,
  }) {
    const agora = this.agora();
    const hoje = diaISO(agora);
    const inicio = inicioDaJanela(agora);

    if (chaveUnica) {
      const primeira = await this.redis.set(
        chaves.visto(evento, chaveUnica),
        "1",
        { NX: true, EX: RETENCAO_DIAS.vistos * 24 * 60 * 60 },
      );
      if (!primeira) return { contabilizado: false };
    }

    const expiraContador = emSegundos(
      new Date(agora.getTime() + RETENCAO_DIAS.contadores * MS_POR_DIA),
    );

    const multi = this.redis.multi();
    multi.incr(chaves.contador(evento, hoje));
    multi.expireAt(chaves.contador(evento, hoje), expiraContador);
    multi.incr(chaves.total(evento));

    if (formato) {
      multi.incr(chaves.formato(formato, hoje));
      multi.expireAt(chaves.formato(formato, hoje), expiraContador);
      multi.incr(chaves.totalFormato(formato));
    }

    await multi.exec();

    if (EVENTOS_DE_PESSOA.has(evento) && ip) {
      const hash = await this.#hashVisitante({ ip, userAgent, inicio });
      if (hash) {
        const chaveEsboco = chaves.esboco(diaISO(inicio));
        const expiraEsboco = emSegundos(
          new Date(agora.getTime() + RETENCAO_DIAS.esbocos * MS_POR_DIA),
        );
        const multiEsboco = this.redis.multi();
        // Somar o mesmo hash de novo é inofensivo: o esboço deduplica sozinho.
        multiEsboco.pfAdd(chaveEsboco, hash);
        multiEsboco.expireAt(chaveEsboco, expiraEsboco);
        await multiEsboco.exec();
      }
    }

    return { contabilizado: true };
  }

  /** Soma os contadores diários de um evento dentro da janela. */
  async #somarPeriodo(evento, dias) {
    const valores = await this.redis.mGet(
      dias.map((dia) => chaves.contador(evento, dia)),
    );
    return somar(valores);
  }

  /**
   * Monta o resumo que a página pública consome.
   *
   * @param {object} [opcoes]
   * @param {number} [opcoes.dias] - Tamanho do período exibido.
   */
  async resumo({ dias = JANELA_DIAS } = {}) {
    const agora = this.agora();
    const inicio = inicioDaJanela(agora);
    const inicioAnterior = new Date(
      inicio.getTime() - JANELA_DIAS * MS_POR_DIA,
    );

    const janela = ultimosDias(agora, dias);
    const semanas = ultimosDias(agora, 13 * 7);

    const [
      aulasEntregues,
      alunosEmAula,
      slidesCriados,
      visitasHome,
      visitasDocs,
      importacoes,
      sessoesAbertas,
      doacoesAbertas,
      convitesCopiados,
      cliquesDoAluno,
    ] = await Promise.all([
      this.#somarPeriodo(EVENTOS.CLASS_DELIVERED, janela),
      this.#somarPeriodo(EVENTOS.STUDENT_JOIN, janela),
      this.#somarPeriodo(EVENTOS.BUILD, janela),
      this.#somarPeriodo(EVENTOS.HOME_VIEW, janela),
      this.#somarPeriodo(EVENTOS.DOCS_VIEW, janela),
      this.#somarPeriodo(EVENTOS.IMPORT, janela),
      this.#somarPeriodo(EVENTOS.SESSION_OPEN, janela),
      this.#somarPeriodo(EVENTOS.DONATION_OPEN, janela),
      this.#somarPeriodo(EVENTOS.INVITE_COPIED, janela),
      this.#somarPeriodo(EVENTOS.STUDENT_CTA_CLICK, janela),
    ]);

    const [totalAulasEntregues, totalAlunos, totalSlides, totalImportacoes] =
      await this.redis.mGet([
        chaves.total(EVENTOS.CLASS_DELIVERED),
        chaves.total(EVENTOS.STUDENT_JOIN),
        chaves.total(EVENTOS.BUILD),
        chaves.total(EVENTOS.IMPORT),
      ]);

    const valoresSemanais = await this.redis.mGet(
      semanas.map((dia) => chaves.contador(EVENTOS.CLASS_DELIVERED, dia)),
    );

    const porSemana = [];
    for (let i = 0; i < 13; i += 1) {
      porSemana.push({
        inicio: semanas[i * 7],
        aulasEntregues: somar(valoresSemanais.slice(i * 7, i * 7 + 7)),
      });
    }

    const contagensFormato = await Promise.all(
      LISTA_FORMATOS.map(async (formato) => {
        const diarios = await this.redis.mGet(
          janela.map((dia) => chaves.formato(formato, dia)),
        );
        const [acumulado] = await this.redis.mGet([
          chaves.totalFormato(formato),
        ]);
        return {
          formato,
          periodo: somar(diarios),
          total: Number(acumulado) || 0,
        };
      }),
    );

    const totalFormatos = somar(contagensFormato.map((item) => item.periodo));

    let professoresAtivos = 0;
    let professoresAtivosAnterior = 0;
    try {
      professoresAtivos =
        Number(await this.redis.pfCount([chaves.esboco(diaISO(inicio))])) || 0;
      professoresAtivosAnterior =
        Number(
          await this.redis.pfCount([chaves.esboco(diaISO(inicioAnterior))]),
        ) || 0;
    } catch (err) {
      // Esboço ausente é normal em janela sem nenhum professor ativo; qualquer
      // outra falha aqui não pode derrubar a página pública inteira.
      this.logger?.warn?.("stats: falha ao ler esboço de professores", {
        erro: err?.message,
      });
    }

    return {
      atualizadoEm: agora.toISOString(),
      janela: {
        dias,
        inicio: diaISO(inicio),
        fim: diaISO(fimDaJanela(inicio)),
      },
      periodo: {
        aulasEntregues,
        alunosEmAula,
        professoresAtivos,
        slidesCriados,
        visitasHome,
        visitasDocs,
        importacoes,
        sessoesAbertas,
        doacoesAbertas,
        convitesCopiados,
        cliquesDoAluno,
      },
      total: {
        aulasEntregues: Number(totalAulasEntregues) || 0,
        alunosEmAula: Number(totalAlunos) || 0,
        slidesCriados: Number(totalSlides) || 0,
        importacoes: Number(totalImportacoes) || 0,
      },
      janelaAnterior: {
        professoresAtivos: professoresAtivosAnterior,
      },
      semanas: porSemana,
      formatos: contagensFormato.map((item) => ({
        ...item,
        participacao: totalFormatos > 0 ? item.periodo / totalFormatos : 0,
      })),
      retencao: {
        janelaDias: JANELA_DIAS,
        contadoresDias: RETENCAO_DIAS.contadores,
        esbocosDias: RETENCAO_DIAS.esbocos,
      },
    };
  }
}
