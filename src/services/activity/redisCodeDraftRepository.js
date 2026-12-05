import { ACTIVITY_TTL_SECONDS } from "./BaseInteractiveActivityService.js";
import {
  alterarDocumentoCodigo,
  criarDocumentoCodigo,
} from "../codeDraftDocument.js";

const GET_OR_CREATE = `
local current = redis.call('GET', KEYS[1])
if current then return current end
redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2])
return ARGV[1]
`;

/**
 * CAS do documento + manutenção do índice de leases no mesmo script. Assim uma
 * reserva nunca fica gravada no documento sem estar indexada, e liberar/retomar
 * remove a entrada antiga antes que um worker atrasado possa usá-la.
 *
 * KEYS[1] documento; KEYS[2] índice de leases.
 * ARGV[1] JSON lido; ARGV[2] JSON novo; ARGV[3] TTL do documento;
 * ARGV[4] membro do lease anterior ("" se não havia); ARGV[5] membro do lease
 * novo ("" se não há); ARGV[6] score do lease novo; ARGV[7] TTL do índice.
 */
const COMPARE_AND_SET = `
local current = redis.call('GET', KEYS[1])
if not current then return -1 end
if current ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])
if ARGV[4] ~= '' and ARGV[4] ~= ARGV[5] then
  redis.call('ZREM', KEYS[2], ARGV[4])
end
if ARGV[5] ~= '' then
  redis.call('ZADD', KEYS[2], tonumber(ARGV[6]), ARGV[5])
  redis.call('EXPIRE', KEYS[2], tonumber(ARGV[7]))
end
return 1
`;

/**
 * Reivindica um lease vencido empurrando o score para `agora + claimTtl`.
 * Só uma instância leva `1` porque ZSCORE/ZADD são atômicos no Redis. Se o
 * processo morrer depois da reivindicação, a entrada volta a vencer sozinha
 * quando o claimTtl passar e a próxima varredura a recupera.
 */
const CLAIM_LEASE = `
local score = redis.call('ZSCORE', KEYS[1], ARGV[1])
if not score then return 0 end
if tonumber(score) > tonumber(ARGV[2]) then return 0 end
redis.call('ZADD', KEYS[1], tonumber(ARGV[3]), ARGV[1])
return 1
`;

/** Remove a entrada só se ela ainda for a mesma reivindicação deste worker. */
const REMOVE_LEASE_IF_SCORE = `
local score = redis.call('ZSCORE', KEYS[1], ARGV[1])
if not score then return 0 end
if tonumber(score) ~= tonumber(ARGV[2]) then return 0 end
redis.call('ZREM', KEYS[1], ARGV[1])
return 1
`;

const LEASE_INDEX_KEY = "code-activity:draft:leases";

function codificarIdentidade({ sessionId, activityId, studentId }) {
  return [sessionId, activityId, studentId]
    .map((parte) => encodeURIComponent(String(parte ?? "")))
    .join(":");
}

function decodificarIdentidade(membro) {
  if (typeof membro !== "string" || !membro) return null;

  // encodeURIComponent codifica ":"; logo o separador é inequívoco.
  const partes = membro.split(":");
  if (partes.length !== 4) return null;

  try {
    const [sessionId, activityId, studentId, expiraEm] = partes.map((parte) =>
      decodeURIComponent(parte),
    );
    if (!/^\d+$/.test(expiraEm)) return null;
    const leaseExpiraEm = Number(expiraEm);

    if (
      !sessionId ||
      !activityId ||
      !studentId ||
      !Number.isSafeInteger(leaseExpiraEm) ||
      leaseExpiraEm <= 0
    ) {
      return null;
    }

    return {
      member: membro,
      identity: { sessionId, activityId, studentId },
      leaseExpiraEm,
    };
  } catch {
    return null;
  }
}

/** Rascunho individual. O chamador valida atividade, sessão e identidade. */
export class RedisCodeDraftRepository {
  constructor({
    redis,
    ttlSeconds = ACTIVITY_TTL_SECONDS,
    leaseIndexTtlSeconds = ACTIVITY_TTL_SECONDS,
    relogio = Date.now,
  }) {
    this.redis = redis;
    this.ttlSeconds = String(ttlSeconds);
    this.leaseIndexTtlSeconds = String(leaseIndexTtlSeconds);
    this.relogio = relogio;
  }

  chave({ sessionId, activityId, studentId }) {
    const partes = [sessionId, activityId, studentId].map(encodeURIComponent);
    return `code-activity:draft:${partes.join(":")}`;
  }

  chaveLeases() {
    return LEASE_INDEX_KEY;
  }

  /**
   * O membro do índice carrega a identidade já validada pelo servidor e o
   * instante exato da reserva. Identificadores são sempre codificados para que
   * ":" e "%" do cliente não mudem o formato do índice.
   */
  membroLease(identidade, leaseExpiraEm) {
    if (!Number.isSafeInteger(leaseExpiraEm) || leaseExpiraEm <= 0) return "";
    return codificarIdentidade(identidade) + ":" + String(leaseExpiraEm);
  }

  lerMembroLease(membro) {
    return decodificarIdentidade(membro);
  }

  membroDoDocumento(identidade, documento) {
    return Number.isSafeInteger(documento?.leaseExpiraEm)
      ? this.membroLease(identidade, documento.leaseExpiraEm)
      : "";
  }

  async ler(identidade) {
    const bruto = await this.redis.get(this.chave(identidade));
    return bruto === null ? null : JSON.parse(bruto);
  }

  async abrir(identidade, codigoInicial) {
    const documento = criarDocumentoCodigo(codigoInicial, this.relogio());
    const bruto = await this.redis.eval(GET_OR_CREATE, {
      keys: [this.chave(identidade)],
      arguments: [JSON.stringify(documento), this.ttlSeconds],
    });
    return JSON.parse(bruto);
  }

  async alterar(identidade, comando) {
    const chave = this.chave(identidade);
    const bruto = await this.redis.get(chave);
    if (bruto === null) return { ok: false, erro: "missing" };

    const atual = JSON.parse(bruto);
    const resultado = alterarDocumentoCodigo(atual, comando, this.relogio());
    if (!resultado.ok) return resultado;

    const leaseAnterior = this.membroDoDocumento(identidade, atual);
    const leaseNovo = this.membroDoDocumento(identidade, resultado.documento);

    const gravado = await this.redis.eval(COMPARE_AND_SET, {
      keys: [chave, this.chaveLeases()],
      arguments: [
        bruto,
        JSON.stringify(resultado.documento),
        this.ttlSeconds,
        leaseAnterior,
        leaseNovo,
        leaseNovo ? String(resultado.documento.leaseExpiraEm) : "",
        this.leaseIndexTtlSeconds,
      ],
    });
    if (gravado === 1) return resultado;
    return { ok: false, erro: gravado === -1 ? "missing" : "revision" };
  }

  /**
   * Lista somente leases já vencidos, direto do sorted set. Não usa SCAN e não
   * percorre rascunhos que não tenham reserva pendente.
   */
  async listarLeasesVencidos(agora = this.relogio(), { limite = 100 } = {}) {
    if (typeof this.redis.zRangeByScore !== "function") return [];

    const membros = await this.redis.zRangeByScore(
      this.chaveLeases(),
      "-inf",
      String(agora),
      { LIMIT: { offset: 0, count: limite } },
    );
    if (!Array.isArray(membros)) return [];

    return membros.map((membro) => this.lerMembroLease(membro)).filter(Boolean);
  }

  /** Tenta reivindicar um lease para esta instância sem retirá-lo do índice. */
  async reivindicarLease(membro, agora, claimTtlMs) {
    if (typeof this.redis.eval !== "function") return false;
    const resultado = await this.redis.eval(CLAIM_LEASE, {
      keys: [this.chaveLeases()],
      arguments: [
        membro,
        String(agora),
        String(agora + Math.max(1, claimTtlMs)),
      ],
    });
    return Number(resultado) === 1;
  }

  /**
   * Sem `score`, remove pelo membro. Com `score`, só remove se o índice ainda
   * apontar para a reivindicação esperada — uma reserva renovada tem outro
   * membro/score e não pode ser apagada por um worker atrasado.
   */
  async removerLease(membro, { score = null } = {}) {
    if (!membro) return false;

    if (score === null) {
      if (typeof this.redis.zRem !== "function") return false;
      return Number(await this.redis.zRem(this.chaveLeases(), membro)) === 1;
    }

    if (typeof this.redis.eval !== "function") return false;
    const resultado = await this.redis.eval(REMOVE_LEASE_IF_SCORE, {
      keys: [this.chaveLeases()],
      arguments: [membro, String(score)],
    });
    return Number(resultado) === 1;
  }
}
