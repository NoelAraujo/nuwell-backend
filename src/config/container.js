import { createClient } from "redis";
import { config } from "./env.js";
import { createLogger } from "../services/logger.js";

import { StorageFactory } from "../services/storage/StorageFactory.js";
import { TokenService } from "../services/tokenService.js";
import { AbuseListService } from "../services/abuseListService.js";
import { StatsService } from "../services/statsService.js";
import { SalaService } from "../services/colab/salaService.js";

class Container {
  constructor() {
    this.redisClient = null;
    this.redisPubClient = null;
    this.redisSubClient = null;
    this.logger = null;
    this.storage = null;
    this.tokenService = null;
    this.abuseListService = null;
    this.statsService = null;
    this.salaService = null;
  }

  /**
   * Obtém a instância do cliente Redis principal com connection pooling.
   * @returns {ReturnType<typeof createClient>} Cliente Redis
   */
  getRedis() {
    if (!this.redisClient) {
      this.redisClient = createClient({
        url: config.REDIS_URL,
        socket: {
          connectTimeout: 5000,
          reconnectStrategy: (retries) => Math.min(retries * 50, 2000),
        },
        database: 0,
      });
      this.redisClient.on("error", (err) =>
        this.getLogger().error("Redis Client Error", err),
      );
    }
    return this.redisClient;
  }

  /**
   * Obtém a instância do cliente Redis para Publish do Socket.io.
   * @returns {ReturnType<typeof createClient>} Cliente Redis de Pub
   */
  getRedisPubClient() {
    if (!this.redisPubClient) {
      this.redisPubClient = createClient({
        url: config.REDIS_URL,
        socket: {
          connectTimeout: 5000,
          reconnectStrategy: (retries) => Math.min(retries * 50, 2000),
        },
      });
      this.redisPubClient.on("error", (err) =>
        this.getLogger().error("Redis PubClient Error", err),
      );
    }
    return this.redisPubClient;
  }

  /**
   * Obtém a instância do cliente Redis para Subscribe do Socket.io.
   * @returns {ReturnType<typeof createClient>} Cliente Redis de Sub
   */
  getRedisSubClient() {
    if (!this.redisSubClient) {
      // Usar a lógica segura para duplicar o pubClient caso exista no ambiente real
      this.redisSubClient = this.getRedisPubClient().duplicate();
      this.redisSubClient.on("error", (err) =>
        this.getLogger().error("Redis SubClient Error", err),
      );
    }
    return this.redisSubClient;
  }

  /**
   * Obtém a instância singleton do logger Winston (apenas stdout).
   * Documentação canônica obrigatória.
   * @returns {ReturnType<typeof createLogger>} Logger configurado
   */
  getLogger() {
    if (!this.logger) {
      this.logger = createLogger();
    }
    return this.logger;
  }

  /**
   * Obtém a instância de Storage Ephemeral baseada no ambiente.
   * @returns {import('../services/storage/IEphemeralStorageService.js').IEphemeralStorageService}
   */
  getStorage() {
    if (!this.storage) {
      this.storage = StorageFactory.getStorage();
    }
    return this.storage;
  }

  /**
   * Obtém o serviço de Tokens (Capability Tokens e TRL).
   * @returns {TokenService} Instância do serviço de tokens
   */
  getTokenService() {
    if (!this.tokenService) {
      this.tokenService = new TokenService(
        this.getRedis(),
        config.TOKEN_SECRET,
      );
    }
    return this.tokenService;
  }

  /**
   * Obtém o serviço de contenção de abuso (lista de IPs/jti flagados).
   * @returns {AbuseListService} Instância do serviço de lista de abuso
   */
  getAbuseListService() {
    if (!this.abuseListService) {
      this.abuseListService = new AbuseListService(this.getRedis());
    }
    return this.abuseListService;
  }

  /**
   * Obtém o serviço de métricas públicas (contadores agregados e um esboço
   * HyperLogLog por janela).
   * @returns {StatsService} Instância do serviço de métricas
   */
  getStatsService() {
    if (!this.statsService) {
      this.statsService = new StatsService({
        redis: this.getRedis(),
        logger: this.getLogger(),
      });
    }
    return this.statsService;
  }

  /**
   * Salas de edição em grupo (só usadas com `COLAB_ENABLED=true`).
   * @returns {SalaService}
   */
  getSalaService() {
    if (!this.salaService) {
      this.salaService = new SalaService({
        redis: this.getRedis(),
        logger: this.getLogger(),
      });
    }
    return this.salaService;
  }
}

export const container = new Container();
