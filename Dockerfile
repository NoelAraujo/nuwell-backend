# ---------------------------------------------------------------------------
# nuwell-backend — imagem de produção
#
# POR QUE A IMAGEM BASE NÃO É "node:20-alpine" (Docker Hub) DIRETO?
#
# O builder do Railway falhava ANTES de rodar qualquer linha nossa:
#
#   failed to resolve source metadata for docker.io/library/node:20-alpine:
#   Head "https://registry-1.docker.io/v2/library/node/manifests/20-alpine":
#   dial tcp 32.199.74.36:443: i/o timeout
#
# Ou seja: o problema não é código, é a rede do builder (Metal) não conseguindo
# resolver o manifesto no Docker Hub. A solução é puxar os MESMOS bytes oficiais
# de outro registry — o espelho público da AWS (ECR Public) serve as imagens
# `library/*` do Docker Hub com digest idêntico.
#
# Espelhos equivalentes (troque se algum dia precisar):
#   public.ecr.aws/docker/library/node:20-alpine   (padrão abaixo)
#   mirror.gcr.io/library/node:20-alpine           (espelho do Google)
#   node:20-alpine                                 (Docker Hub, o original)
#
# Dá para trocar sem editar o arquivo: defina a variável NODE_IMAGE no serviço.
#
# Observação: NÃO adicione a diretiva `# syntax=docker/dockerfile:1` — ela faz o
# builder baixar `docker/dockerfile` do Docker Hub, reintroduzindo o timeout.
# ---------------------------------------------------------------------------
ARG NODE_IMAGE=public.ecr.aws/docker/library/node:20-alpine

# --- Estágio 1: dependências de produção -----------------------------------
FROM ${NODE_IMAGE} AS builder

WORKDIR /app
ENV NODE_ENV=production

# Camada de dependências primeiro: só é reconstruída quando o lockfile muda.
# --ignore-scripts evita os postinstall (ex.: download de browsers do playwright).
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts

# Código-fonte (o que entra de fato no contexto é filtrado pelo .dockerignore).
COPY . .


# --- Estágio 2: runtime enxuto ---------------------------------------------
FROM ${NODE_IMAGE} AS release

WORKDIR /app
ENV NODE_ENV=production

# Usuário sem privilégios criado ANTES dos COPY para poder usar --chown.
RUN addgroup -S appgroup && adduser -S appuser -G appgroup

# node_modules já vem sem devDependencies (npm ci --omit=dev no estágio 1).
COPY --from=builder --chown=appuser:appgroup /app/node_modules ./node_modules
COPY --from=builder --chown=appuser:appgroup /app/src ./src
COPY --from=builder --chown=appuser:appgroup /app/package.json ./package.json

# Diretórios que a aplicação ESCREVE em runtime (AssetRegistryService e
# ModelAssetDownloadService). Sem eles, o processo rodando como appuser estoura
# EACCES ao registrar um asset ou baixar um modelo ONNX. Em produção o ideal é
# montar um volume do Railway e apontar ASSET_CACHE_DIR para ele.
RUN mkdir -p /app/asset_cache /app/model_cache \
    && chown -R appuser:appgroup /app/asset_cache /app/model_cache

USER appuser

EXPOSE 3000

# O Railway usa o healthcheckPath do railway.json; este HEALTHCHECK cobre
# execuções locais e outros PaaS.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD wget -qO- "http://127.0.0.1:${PORT:-3000}/health" > /dev/null || exit 1

CMD ["node", "src/index.js"]
