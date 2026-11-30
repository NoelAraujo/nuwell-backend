# Remoção das rotas e serviços do frontend legado

Data: 2025-11-29
Escopo: backend Nuwell (worktree `.ws/rotas-back`)

## Método

1. Listamos todas as rotas montadas em `src/app.js` e declaradas em `src/routes/**`.
2. Para cada rota candidata, rastreamos: router → controller → services/repositories/contracts/schemas/middlewares → testes.
3. Conferimos o frontend novo em `novo-frontend`
   com `grep -rn -F` por `/api/file`, `/api/upload`, `/api/files`, `/api/lesson`,
   `/api/presentation-builder`, `/api/mock`, `/api/offline`, `/api/test` em `src/` e `vite/`.
   **Nenhuma dessas rotas é chamada pelo frontend novo.**
4. A única rota da lista de assets usada pelo frontend novo é
   `/api/assets/model/` (`src/lib/blocos/figura/extratorCurvas/model-cdn.js:26`,
   `RAILWAY_BASE = '/api/assets/model/'`, fallback do extrator de curvas/legendas).
   Por isso ela foi preservada.

## Inventário das rotas candidatas

| Rota real no worktree                                                                  | Decisão                                                                       | Router                          | Controller                                              | Serviços/módulos exclusivos                                                                                                                                                   | Testes removidos/ajustados                                                                          |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------- | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `GET /api/mock/graphs`                                                                 | remover                                                                       | `routes/mock.js`                | handler inline                                          | `services/mockData.js` (`generateGraphs`, `generateMetadata`)                                                                                                                 | `mockRoutes.spec.js`, `mockData.spec.js`                                                            |
| `GET /api/mock/student-stream` (SSE)                                                   | remover                                                                       | `routes/mockStream.js`          | handler inline                                          | `services/mockData.js` (`generateStudent`)                                                                                                                                    | idem                                                                                                |
| `POST /api/upload` e `GET /api/file/:id` (o legado chamava de `/api/files`)            | remover                                                                       | `routes/upload.js`              | `controllers/UploadController.js`                       | usa storage efêmero (mantido por `sessionWorker`)                                                                                                                             | `storage.spec.js` (bloco de integração de upload removido; testes dos adapters mantidos)            |
| `GET /api/lesson/:lessonId` e `GET /api/lesson/:lessonId/asset/:filename`              | remover                                                                       | `routes/lesson.js`              | `controllers/LessonController.js`                       | `repositories/LessonRepository.js`, `services/lessonParserService.js`, `services/mathPlotMetadataService.js`, `middleware/validateLessonParams.js`, `schemas/presentation.js` | `lesson.spec.js`, `phase1-foundation.spec.js`, 2 casos de `phase3-extractions.spec.js`              |
| `GET /api/assets/model/imgly/:filename` e `GET /api/assets/model/:filename`            | **manter**                                                                    | `routes/assets.js`              | `controllers/AssetController.js` (métodos de modelo)    | `services/assets/ModelAssetDownloadService.js`, `middleware/checkBandwidthQuota.js`                                                                                           | `asset-route.spec.js` (parte de modelos mantida), `asset-route-corp.spec.js` (ajustado para modelo) |
| `GET /api/assets/image-missing.svg` e `GET /api/assets/:assetId`                       | remover                                                                       | `routes/assets.js`              | `controllers/AssetController.js` (placeholder/registry) | rota de assets registrados                                                                                                                                                    | 2 casos de `asset-route.spec.js`, `asset-route-corp.spec.js` original                               |
| `POST /api/presentation-builder/batches`                                               | remover                                                                       | `routes/presentationBuilder.js` | `controllers/PresentationBuilderController.js`          | `repositories/UploadBatchRepository.js`, `contracts/presentation-builder.contract.js`, `services/presentation-builder/**`                                                     | `presentation-builder-route.spec.js`                                                                |
| `GET/DELETE /api/presentation-builder/batches/:batchId`                                | remover                                                                       | idem                            | idem                                                    | idem                                                                                                                                                                          | idem                                                                                                |
| `POST /api/presentation-builder/batches/:batchId/files`                                | remover                                                                       | idem                            | idem                                                    | idem                                                                                                                                                                          | idem                                                                                                |
| `GET/DELETE /api/presentation-builder/batches/:batchId/files/:fileId`                  | remover                                                                       | idem                            | idem                                                    | idem                                                                                                                                                                          | idem                                                                                                |
| `POST /api/presentation-builder/batches/:batchId/parse` (o legado chamava de `/parse`) | remover                                                                       | idem                            | idem                                                    | idem                                                                                                                                                                          | idem                                                                                                |
| `GET /api/presentation-builder/batches/:batchId/progress`                              | remover                                                                       | idem                            | idem                                                    | idem                                                                                                                                                                          | idem                                                                                                |
| `PATCH /api/presentation-builder/batches/:batchId/files/order`                         | remover                                                                       | idem                            | idem                                                    | idem                                                                                                                                                                          | idem                                                                                                |
| `POST /api/presentation-builder/build`                                                 | remover                                                                       | idem                            | idem                                                    | idem                                                                                                                                                                          | idem                                                                                                |
| `/api/offline`                                                                         | não existe neste worktree                                                     | —                               | —                                                       | —                                                                                                                                                                             | —                                                                                                   |
| `/api/test`                                                                            | não existe neste worktree (só rotas de teste locais em `middlewares.spec.js`) | —                               | —                                                       | —                                                                                                                                                                             | —                                                                                                   |

## Serviços/arquivos removidos por ficarem órfãos

- `services/presentation-builder/**` (AssetResolverService, BeamerBatchPlanner,
  markdown-slide-renderer, PresentationBuildService, progressStore, RemoteImageDownloader,
  SlideCompilationPipeline, slide-content-normalizer, SlideMarkupRewriter, `markup/**`).
- `services/PresentationCache.js`, `services/ParserValidationService.js` (shim),
  `services/krokiClient.js`, `services/mermaidRenderService.js`, `services/tikzRenderService.js`.
  O frontend novo renderiza TikZ localmente e não chama mermaid/tikz do backend.
- `repositories/UploadBatchRepository.js`, `controllers/PresentationBuilderController.js`,
  `controllers/UploadController.js`, `controllers/LessonController.js`.
- `middleware/validateLessonParams.js`, `schemas/presentation.js`.
- `routes/mock.js`, `routes/mockStream.js`, `routes/upload.js`, `routes/lesson.js`,
  `routes/presentationBuilder.js`; `routes/assets.js` reduzido às rotas de modelo.
- `services/mockData.js`, `services/lessonParserService.js`, `services/mathPlotMetadataService.js`,
  `repositories/LessonRepository.js`.

## O que foi preservado e por quê

- Atividades ao vivo e de código (`/api/code-activity`, `/api/live-activity`), autenticação
  (`/api/auth`), socket, `/health`, `/api/stats/*`: usados pelo frontend novo e/ou decisão do dono.
- `/api/assets/model/*`: fallback do extrator de curvas/legendas do frontend novo.
- `services/AssetRegistryService.js`: **não é exclusivo da rota removida**; os adapters
  `pptx` e `odp` (`collectAssets`) e os testes de parser dependem dele.
- `src/parsers/formats/**` e `aula-exemplo/`: fixtures/parsers usados pelos testes de parser;
  mantidos integralmente (nenhum foi apagado).
- `services/storage/**`, `middleware/checkBandwidthQuota.js`,
  `services/assets/ModelAssetDownloadService.js`: storage é usado pelo `sessionWorker`;
  os dois últimos servem a rota de modelos mantida.
- `contracts/asset-roles.js`, `contracts/localasset-ref.js`, `contracts/parser-output.contract.js`
  (com os schemas de PPTX que antes vinham do contrato do presentation-builder):
  usados pelos parsers.

## Observação sobre o contrato de parser

`contracts/parser-output.contract.js` importava `ParserTypeSchema` e `PptxMetaSchema`
de `presentation-builder.contract.js`. Como o contrato do builder foi removido,
`ParserTypeSchema`, `PptxLayoutElementSchema`, `PptxLayoutSchema` e `PptxMetaSchema`
foram movidos para `parser-output.contract.js`, mantendo o contrato dos parsers intacto.

## Fora de escopo (documentado, não apagado)

`src/parsers/formats/**` e `aula-exemplo/` permanecem mesmo que parte dos adapters
só seja exercitada por testes, conforme instrução explícita do dono.

## Resultado da execução

- Antes: 111 arquivos de teste (110 passed, 1 skipped), 1362 testes (1352 passed, 10 skipped).
- Depois: 91 arquivos de teste (90 passed, 1 skipped), 1113 testes (1103 passed, 10 skipped).
- `npm run lint`: 0 erros (52 warnings preexistentes).
- `npx prettier --check` nos arquivos alterados: OK.
- `import('./src/app.js')` com `NODE_ENV=test`/`TOKEN_SECRET`: OK.
