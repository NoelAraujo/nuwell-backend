/**
 * Dados de uma sala de edição em grupo no Redis. Tudo tem prazo de validade:
 * o servidor não guarda o trabalho depois que a sala acaba.
 */

// Conferir a vaga e ocupá-la precisa ser um passo só: separado, 20 pessoas
// entravam numa sala de 4.
const OCUPAR_VAGA = `
if redis.call('EXISTS', KEYS[1]) == 0 then return 'sumiu' end
if redis.call('HEXISTS', KEYS[2], ARGV[1]) == 1 then return 'ja' end
if redis.call('HGET', KEYS[1], 'fechada') == '1' then return 'fechada' end
if redis.call('HGET', KEYS[1], 'encerradaEm') ~= '0' then return 'sumiu' end
if redis.call('HLEN', KEYS[2]) >= tonumber(redis.call('HGET', KEYS[1], 'vagas')) then return 'cheia' end
redis.call('HSET', KEYS[2], ARGV[1], ARGV[2])
local ttl = redis.call('PTTL', KEYS[1])
if ttl > 0 then redis.call('PEXPIRE', KEYS[2], ttl) end
return 'ok'
`;

const TROCAR_CHAVE = `
local pessoa = redis.call('HGET', KEYS[1], ARGV[1])
if not pessoa then return 0 end
redis.call('HDEL', KEYS[1], ARGV[1])
redis.call('HSET', KEYS[1], ARGV[2], pessoa)
return 1
`;

const NUMEROS = [
  "vagas",
  "criadaEm",
  "fimEm",
  "encerradaEm",
  "donoForaDesde",
  "versao",
];
const BOOLEANOS = ["imagens", "fechada", "pausada"];

export class SalaStore {
  constructor(redis) {
    this.redis = redis;
  }

  chaves(id) {
    const base = `colab:sala:${id}`;
    return {
      meta: base,
      pessoas: `${base}:pessoas`,
      doc: `${base}:doc`,
      imagens: `${base}:imagens`,
      bytes: `${base}:bytes`,
      imagem: (hash) => `${base}:imagem:${hash}`,
    };
  }

  async criar(meta, ttlMs) {
    const k = this.chaves(meta.id);
    await this.gravarMeta(meta.id, meta);
    await this.redis.pExpire(k.meta, ttlMs);
    await this.redis.set(`colab:codigo:${meta.codigo}`, meta.id, { PX: ttlMs });
  }

  async gravarMeta(id, campos) {
    const texto = Object.fromEntries(
      Object.entries(campos).map(([campo, valor]) => [
        campo,
        typeof valor === "boolean" ? (valor ? "1" : "0") : String(valor),
      ]),
    );
    await this.redis.hSet(this.chaves(id).meta, texto);
  }

  async meta(id) {
    const bruto = await this.redis.hGetAll(this.chaves(id).meta);
    if (!bruto || !bruto.id) return null;
    const meta = { ...bruto };
    for (const campo of NUMEROS) meta[campo] = Number(meta[campo] ?? 0);
    for (const campo of BOOLEANOS) meta[campo] = meta[campo] === "1";
    return meta;
  }

  salaDoCodigo(codigo) {
    return this.redis.get(`colab:codigo:${codigo}`);
  }

  async trocarCodigo(id, antigo, novo) {
    const ttl = await this.redis.pTTL(this.chaves(id).meta);
    await this.redis.del(`colab:codigo:${antigo}`);
    await this.redis.set(`colab:codigo:${novo}`, id, { PX: Math.max(ttl, 1) });
    await this.gravarMeta(id, { codigo: novo });
  }

  ocuparVaga(id, chaveHash, pessoa) {
    const k = this.chaves(id);
    return this.redis.eval(OCUPAR_VAGA, {
      keys: [k.meta, k.pessoas],
      arguments: [chaveHash, JSON.stringify(pessoa)],
    });
  }

  /** @returns {Promise<Map<string, object>>} pessoas por hash da chave */
  async pessoas(id) {
    const bruto = await this.redis.hGetAll(this.chaves(id).pessoas);
    return new Map(
      Object.entries(bruto ?? {}).map(([hash, json]) => [
        hash,
        JSON.parse(json),
      ]),
    );
  }

  async pessoa(id, chaveHash) {
    const json = await this.redis.hGet(this.chaves(id).pessoas, chaveHash);
    return json ? JSON.parse(json) : null;
  }

  removerPessoa(id, chaveHash) {
    return this.redis.hDel(this.chaves(id).pessoas, chaveHash);
  }

  /** A mesma pessoa passa a usar outra chave; `false` se a antiga já não vale. */
  async trocarChave(id, antiga, nova) {
    const trocou = await this.redis.eval(TROCAR_CHAVE, {
      keys: [this.chaves(id).pessoas],
      arguments: [antiga, nova],
    });
    return trocou === 1;
  }

  /** Anota que a pessoa já esteve conectada e quando saiu. */
  async marcarVisto(id, pessoaId) {
    for (const [hash, pessoa] of await this.pessoas(id))
      if (pessoa.id === pessoaId)
        await this.redis.hSet(
          this.chaves(id).pessoas,
          hash,
          JSON.stringify({ ...pessoa, vistoEm: Date.now() }),
        );
  }

  async esticar(id, ms, codigo) {
    for (const chave of await this.todasAsChaves(id))
      await this.redis.pExpire(chave, ms);
    await this.redis.set(`colab:codigo:${codigo}`, id, { PX: ms });
  }

  async acrescentarMudanca(id, dados) {
    const k = this.chaves(id);
    const tamanho = await this.redis.rPush(
      k.doc,
      Buffer.from(dados).toString("base64"),
    );
    if (tamanho === 1) await this.herdarPrazo(id, k.doc);
    return tamanho;
  }

  async mudancas(id) {
    const lista = await this.redis.lRange(this.chaves(id).doc, 0, -1);
    return lista.map((item) => Buffer.from(item, "base64"));
  }

  async compactar(id, estado) {
    const k = this.chaves(id);
    await this.redis
      .multi()
      .del(k.doc)
      .rPush(k.doc, Buffer.from(estado).toString("base64"))
      .exec();
    await this.herdarPrazo(id, k.doc);
  }

  async herdarPrazo(id, chave) {
    const ttl = await this.redis.pTTL(this.chaves(id).meta);
    if (ttl > 0) await this.redis.pExpire(chave, ttl);
  }

  /** Guarda a imagem se couber no total da sala; devolve `false` se não couber. */
  async guardarImagem(id, hash, { tipo, dados }, limite) {
    const k = this.chaves(id);
    if (await this.redis.sIsMember(k.imagens, hash)) return true;
    const total = await this.redis.incrBy(k.bytes, dados.length);
    if (total > limite) {
      await this.redis.decrBy(k.bytes, dados.length);
      return false;
    }
    await this.redis.set(
      k.imagem(hash),
      JSON.stringify({ tipo, dados: dados.toString("base64") }),
    );
    await this.redis.sAdd(k.imagens, hash);
    for (const chave of [k.imagem(hash), k.imagens, k.bytes])
      await this.herdarPrazo(id, chave);
    return true;
  }

  async imagem(id, hash) {
    const json = await this.redis.get(this.chaves(id).imagem(hash));
    if (!json) return null;
    const { tipo, dados } = JSON.parse(json);
    return { tipo, dados: Buffer.from(dados, "base64") };
  }

  async todasAsChaves(id) {
    const k = this.chaves(id);
    const hashes = await this.redis.sMembers(k.imagens);
    return [
      k.meta,
      k.pessoas,
      k.doc,
      k.imagens,
      k.bytes,
      ...hashes.map(k.imagem),
    ];
  }

  /** Reduz o prazo de tudo (sala encerrada antes da hora). */
  async expirarEm(id, ms, codigo) {
    for (const chave of await this.todasAsChaves(id))
      await this.redis.pExpire(chave, ms);
    await this.redis.del(`colab:codigo:${codigo}`);
  }

  async apagar(id, codigo) {
    await this.redis.del([
      ...(await this.todasAsChaves(id)),
      `colab:codigo:${codigo}`,
    ]);
  }

  /** Conta tentativas com código errado por IP numa janela de um minuto. */
  async contarErro(ip) {
    const chave = `colab:erros:${ip}`;
    const total = await this.redis.incr(chave);
    if (total === 1) await this.redis.pExpire(chave, 60_000);
    return total;
  }

  async erros(ip) {
    return Number((await this.redis.get(`colab:erros:${ip}`)) ?? 0);
  }
}
