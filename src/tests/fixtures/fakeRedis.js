/**
 * Redis de mentira, em memória, cobrindo só o que o StatsService usa.
 *
 * O esboço é implementado como um Set exato (e não como HyperLogLog de
 * verdade): o serviço não depende do comportamento probabilístico, e o Set
 * deixa o teste determinístico. Fica compartilhado entre o teste do serviço e
 * o teste da rota para os dois exercitarem exatamente o mesmo dublê.
 */
class FakeRedis {
  constructor() {
    this.dados = new Map();
    this.esbocos = new Map();
    /** Quando definido, chaves com expiração menor ou igual a ele somem. */
    this.agora = null;
  }

  #itemVivo(chave) {
    const item = this.dados.get(chave);
    if (!item) return null;
    if (
      this.agora !== null &&
      item.expiraEm !== null &&
      item.expiraEm <= this.agora
    ) {
      this.dados.delete(chave);
      return null;
    }
    return item;
  }

  async get(chave) {
    const item = this.#itemVivo(chave);
    return item ? item.valor : null;
  }

  async set(chave, valor, opcoes = {}) {
    if (opcoes.NX && this.#itemVivo(chave)) return null;
    const expiraEm =
      opcoes.EX != null ? Math.floor(Date.now() / 1000) + opcoes.EX : null;
    this.dados.set(chave, { valor: String(valor), expiraEm });
    return "OK";
  }

  async incr(chave) {
    const item = this.#itemVivo(chave);
    const proximo = (item ? Number(item.valor) : 0) + 1;
    this.dados.set(chave, {
      valor: String(proximo),
      expiraEm: item?.expiraEm ?? null,
    });
    return proximo;
  }

  /** `SETEX chave segundos valor` — usado pelo AuthController. */
  async del(chave) {
    return this.dados.delete(chave) ? 1 : 0;
  }

  async setEx(chave, segundos, valor) {
    this.dados.set(chave, {
      valor: String(valor),
      expiraEm: Math.floor(Date.now() / 1000) + Number(segundos),
    });
    return "OK";
  }

  /** Comandos de conjunto/ordenado que o AuthController chama sem ler o retorno. */
  async zAdd() {
    return 1;
  }

  async sAdd() {
    return 1;
  }

  async expire() {
    return 1;
  }

  async expireAt(chave, segundos) {
    const item = this.#itemVivo(chave);
    if (item) item.expiraEm = segundos;
    return item ? 1 : 0;
  }

  async mGet(chaves) {
    return Promise.all(chaves.map((chave) => this.get(chave)));
  }

  async pfAdd(chave, valor) {
    if (!this.esbocos.has(chave)) this.esbocos.set(chave, new Set());
    const conjunto = this.esbocos.get(chave);
    const novo = !conjunto.has(valor);
    conjunto.add(valor);
    return novo ? 1 : 0;
  }

  async pfCount(chaves) {
    const uniao = new Set();
    for (const chave of chaves) {
      for (const valor of this.esbocos.get(chave) ?? []) uniao.add(valor);
    }
    return uniao.size;
  }

  multi() {
    const fila = [];
    const api = {
      set: (c, v, o) => (fila.push(() => this.set(c, v, o)), api),
      incr: (c) => (fila.push(() => this.incr(c)), api),
      expireAt: (c, t) => (fila.push(() => this.expireAt(c, t)), api),
      pfAdd: (c, v) => (fila.push(() => this.pfAdd(c, v)), api),
      exec: async () => {
        const resultados = [];
        for (const comando of fila) resultados.push(await comando());
        return resultados;
      },
    };
    return api;
  }

  /** Todos os valores gravados, para inspeção nos testes. */
  todoOConteudo() {
    const partes = [];
    for (const [chave, item] of this.dados)
      partes.push(`${chave}=${item.valor}`);
    for (const [chave, conjunto] of this.esbocos) {
      for (const valor of conjunto) partes.push(`${chave}=${valor}`);
    }
    return partes.join("\n");
  }

  chaves() {
    return [...this.dados.keys()];
  }
}

export { FakeRedis };
