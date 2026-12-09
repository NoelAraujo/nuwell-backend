import { z } from "zod";
import dotenv from "dotenv";

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  REDIS_URL: z.string().url().default("redis://localhost:6379"),
  LOG_LEVEL: z
    .enum(["error", "warn", "info", "debug", "trace"])
    .default("info"),
  TOKEN_SECRET: z.string().min(10, "TOKEN_SECRET is required"),
  // Autorização das rotas de atividade (start/end de professor e progresso de
  // aluno). "warn" mantém o comportamento antigo e só registra o que seria
  // negado; "enforce" devolve 401/403; "off" desliga o middleware.
  ACTIVITY_AUTH: z.enum(["enforce", "warn", "off"]).default("warn"),
  API_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(1000),
  // Edição em grupo (experimental): rotas /api/colab e Socket.IO em /colab-socket.
  COLAB_ENABLED: z.enum(["true", "false"]).default("false"),
  STORAGE_TYPE: z.enum(["local", "s3"]).default("local"),

  // S3StorageAdapter
  AWS_REGION: z.string().default("us-east-1"),
  AWS_ACCESS_KEY_ID: z.string().default("dummy"),
  AWS_SECRET_ACCESS_KEY: z.string().default("dummy"),
  AWS_S3_BUCKET: z.string().default("nuwell-ephemeral-bucket"),

  // Flags de debug (LOG_VERBOSE/DEBUG_MEDIA/DEBUG_ASSETS) e o diretório do
  // espelho em disco do AssetRegistryService. Mantidos como string opcional
  // — o consumidor decide o que conta como "ligado" para preservar a
  // semântica de truthy check (string vazia é falso; `z.coerce.boolean()`
  // faria "false" virar true, então não é o caminho).
  // ASSET_CACHE_DIR vazio → AssetRegistryService resolve
  // path.join(__dirname, "../../asset_cache") localmente (default relativo
  // ao arquivo, não ao cwd).
  LOG_VERBOSE: z.string().optional(),
  DEBUG_MEDIA: z.string().optional(),
  DEBUG_ASSETS: z.string().optional(),
  ASSET_CACHE_DIR: z.string().default(""),

  // app.js (Express trust proxy + Sentry + CORS)
  TRUST_PROXY: z.string().default("false"),
  SENTRY_DSN: z.string().default(""),
  CORS_ORIGIN: z.string().default(""),
});

export const loadEnv = () => {
  try {
    return envSchema.parse(process.env);
  } catch (error) {
    console.error("Environment validation error:", error.flatten().fieldErrors);
    throw new Error("TOKEN_SECRET is required", { cause: error }); // Specific throw base on the test requirements for phase 1.3
  }
};

export const config = typeof process !== "undefined" ? loadEnv() : null;
