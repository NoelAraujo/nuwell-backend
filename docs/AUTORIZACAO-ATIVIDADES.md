# Autorização das atividades (item 5.1)

Documento de referência para o modelo de tokens das atividades ao vivo e de
código, o estado real de autorização de cada rota/evento, as ameaças que
justificam o fechamento e a proposta implementada atrás da flag
`ACTIVITY_AUTH`.

Escopo: `src/routes/codeActivity.js`, `src/routes/liveActivity.js`,
`src/middleware/activityAuth.js`, `src/config/env.js`. O frontend
(`novo-frontend`) é somente leitura; as linhas citadas dele são a evidência de
compatibilidade.

> Correção em relação ao levantamento inicial: o roteador de
> `/api/live-activity` também não usa `authenticateToken`, mas o
> `LiveActivityController` **já** chama `resolveTokenUser`, `requireRole` e
> `assertTokenSession` em `start`, `getProgress`, `reportProgress`, `end`,
> `saveImage`, `getPromptHtml` e `rename` (ver
> `src/controllers/activityRequest.js`). Ou seja, o buraco de autorização
> descrito em B.8/B.3 é real em `/api/code-activity/*` e em rotas específicas
> de mídia do live, não em todas as rotas live. O novo middleware não substitui
> essas checagens: ele as antecipa para o roteador e permite o modo `warn`.

## 1. Modelo de tokens hoje

### 1.1 Emissão

`POST /api/auth` (`src/routes/auth.js`) recebe
`CreateCapabilityTokenSchema` (`src/schemas/auth.js`):

```json
{
  "sessionId": "7F3A-1C2D",
  "role": "teacher",
  "scope": "session",
  "professorName": "opcional",
  "ownerSecret": "opcional, exigido para reivindicar professor já existente"
}
```

`AuthController.issueCapabilityToken` (`src/controllers/AuthController.js`)
resolve o papel, grava os metadados da sessão no Redis e chama
`TokenService.createCapabilityToken` (`src/services/tokenService.js`).

### 1.2 Claims reais

O JWT é assinado com HS256 por `TOKEN_SECRET`, tem `jti` UUID aleatório gerado
pelo `jsonwebtoken`, `iat`/`exp` automáticos e TTL de 4 h
(`AUTH_TOKEN_TTL_SECONDS = 14_400`, `src/contracts/live-activity.contract.js`).
Os claims de domínio emitidos são exatamente:

| Claim | Origem | Significado | Observação |
|---|---|---|---|
| `sessionId` | corpo validado | sessão (sala) dona do token | string de 3–64 caracteres |
| `scope` | corpo validado | escopo lógico pedido | livre; não é usado como identidade |
| `role` | corpo + TOFU | `"teacher"` ou `"student"` | papel **resolvido**, não necessariamente o pedido |
| `jti` | servidor | identidade daquele token | aleatório por emissão; **não é um `studentId` estável** |
| `iat` / `exp` | servidor | emissão/expiração | 4 h |

Não existe claim `studentId`, `userId`, `name` ou `ownerSecret`. O único
identificador por requisição que o backend pode derivar do token é o `jti`.
Consequência direta: forçar `studentId = jti` (como este item exige) faz cada
nova emissão de token virar uma identidade de aluno diferente. O frontend hoje
persiste um `studentId` estável em `readSessionIdentity`/`getStableStudentId`
(`StudentSessionShell.svelte:377`) e o envia no corpo; esse valor **não** tem
relação com o `jti`. Isso é aceitável em `warn` (nada muda) e deve ser tratado
antes de ligar `enforce` em produção (ver §4.4). O GET do aluno em `warn`/`off`
usa um vínculo `jti` → `studentId` gravado no primeiro `reportProgress`/`rename`
(§4.5); em `enforce` a identidade continua sendo o `jti`.

### 1.3 TOFU do professor

- Primeiro `role=teacher` de uma sessão sem dono: `SET NX` em
  `session:<id>:owner` grava o hash SHA-256 de um `ownerSecret` aleatório de 32
  bytes. O segredo em claro só é devolvido nessa resposta (`ownerSecret`).
- Professor existente: só quem envia `ownerSecret` cujo hash bate com o dono é
  mantido como `teacher`. Segredo ausente/errado é **rebaixado em silêncio**
  para `student` (`ownership: downgraded:*`).
- Corrida de dois primeiros professores: exatamente um vence o `SET NX`; o
  outro é rebaixado.
- O dono e os metadados expiram em 4 h (`session:<id>:owner`,
  `session:<id>`, `session:<id>:tokens`, `sessions:expires`).

### 1.4 Revogação e validação

- `POST /api/auth/revoke-token` grava `trl:<jti>` por 4 h. A rota exige
  `Authorization: Bearer` válido (assinatura, expiração, fora da TRL) via
  `requireRevokeTokenAuth` (`src/middleware/revokeTokenAuth.js`) e só permite
  revogar (a) o **próprio** `jti` ou (b) um `jti` da mesma sessão quando o
  chamador é professor dela (pertença confirmada em `session:<id>:tokens`).
  Caso contrário responde 401/403 `E_AUTH`. Segue `ACTIVITY_AUTH`: `enforce`
  nega, `warn` só loga `activity_auth_would_deny`, `off` não checa. O frontend
  não chama esta rota hoje; `student:leave` no socket revoga o próprio `jti`
  internamente (`tokenService`), sem passar por HTTP.
- `POST /api/auth/validate-token` valida o próprio Bearer e consulta a TRL.
- `authenticateToken` (`src/middleware/authenticateToken.js`) exige
  `Authorization: Bearer <token>`, verifica assinatura, expiração e TRL, e
  injeta `req.user`. Só é usado em `GET /api/protected` hoje.
- Socket.IO valida `socket.handshake.auth.token` no middleware
  `createSocketAuthMiddleware` (`src/services/websocket/socketAuthMiddleware.js`),
  consulta TRL e listas de abuso por IP/`jti`, e guarda `socket.data.user`.

### 1.5 Como o frontend envia o token

- HTTP: `apiFetch` monta `Authorization: Bearer <token>` quando recebe
  `token` (`novo-frontend/src/lib/backend/apiFetch.ts:34-36`).
- Socket: `socketStore.connect(token, code)` envia
  `auth: { token }` (`novo-frontend/src/lib/backend/socketStore.svelte.ts:50`).
- Não há cookie de sessão; `credentials: true` no CORS não é usado pelo
  frontend novo.

## 2. Quem deveria chamar cada rota/evento (e o que acontece hoje)

Legenda de "Hoje":

- **enforce (controller)**: o controller já exige token/papel/sessão e devolve
  403/E_AUTH.
- **parcial**: exige token/sessão, mas aceita identidade vinda do corpo.
- **aberto**: nenhuma verificação de token.
- **público**: sem token por desenho (ex.: health).

### 2.1 `/api/live-activity` (HTTP)

| Método e rota | Deveria poder chamar | Hoje | Com `ACTIVITY_AUTH=enforce` |
|---|---|---|---|
| `POST /start` | professor da sessão | enforce (controller: `requireRole("teacher")` + `assertTokenSession`; corpo pode trazer `sessionId`, mas o controller usa `body.sessionId || user.sessionId` e confere) | `requireTeacher` no router: 401 sem token, 403 papel/sessão errados |
| `GET /:sessionId/progress` | professor da sessão (visão completa) ou aluno da sessão (visão limpa) | enforce (token + sessão; aluno recebe `cleanLiveProgressForStudent` filtrado pelo `studentId` vinculado ao `jti` em `warn`/`off`, ou pelo próprio `jti` em `enforce` — §4.5) | **não alterado no router**; continua enforce no controller, agora usando `jti` |
| `POST /:sessionId/progress` | aluno da sessão | parcial (token de aluno + sessão; `studentId` do corpo tem precedência sobre `jti` em `warn`/`off`) | `requireStudentOfSession`: 401/403 e `studentId = user.jti` sempre |
| `POST /:sessionId/end` | professor da sessão | enforce (teacher + sessão) | `requireTeacher` no router: 401/403 antes do controller |
| `POST /:sessionId/open-response-image` | aluno da sessão | parcial (token de aluno + sessão; `studentId` do corpo tem precedência) | **não alterado neste item**; documentado como próximo passo (forçar `jti`) |
| `GET /:sessionId/open-response/:activityId/image/:contentKey` | professor ou aluno da sessão (Bearer) | enforce: `requireSessionMember` (`middleware/sessionMemberAuth.js`) exige token da sessão (401/403 `E_AUTH`); aluno só lê a imagem cujo dono (`studentKey`/`jti`) é ele, professor lê qualquer uma; `warn` só loga `activity_auth_would_deny` (inclui `image_owner_mismatch`), `off` não checa. Resposta com `nosniff` e `Cache-Control: private, no-store` | **fechado**: o frontend busca com `fetch` + Bearer e exibe via `Blob`/object URL (`liveActivityImage.ts`), não mais `<img src=url>` |
| `GET /:sessionId/open-response/:activityId/prompt-html` | membro da sessão | enforce (token + sessão, qualquer papel) | não alterado |
| `POST /:sessionId/student/rename` | aluno da sessão | parcial (token + sessão; `studentId` do corpo, memorizado para o GET — §4.5) | `studentId = user.jti` no controller (sem guard novo no router) |

### 2.2 `/api/code-activity` (HTTP)

| Método e rota | Deveria poder chamar | Hoje | Com `ACTIVITY_AUTH=enforce` |
|---|---|---|---|
| `POST /start` | professor da sessão | **aberto** (token opcional; sem papel/sessão; com token, o `sessionId` do token vence o do corpo) | `requireTeacher` no router: 401/403; professor da sessão, `sessionId` do corpo precisa bater com o token quando presente |
| `GET /:sessionId/progress` | professor da sessão (completo) ou aluno da sessão (limpo) | **aberto** em `warn`/`off`: sem token devolve `students` completos; com token de aluno devolve `students: []` | `requireSessionMember` no router: 401 sem token, 403 de outra sessão/revogado. Professor recebe a visão completa; aluno recebe a visão limpa só com o próprio registro (`studentIdentityOf(user)`: `studentKey` ou `jti`), `summary` zerado |
| `POST /:sessionId/progress` | aluno da sessão | **aberto**; `studentId`, `studentName`, status e percentual vêm do corpo | `requireStudentOfSession`: 401/403 e `studentId = user.jti` (nunca o do corpo) |
| `POST /:sessionId/end` | professor da sessão | **aberto** | `requireTeacher` no router: 401/403 |
| `POST /:sessionId/session` | professor da sessão | **aberto** em `warn`/`off`; emite `session:lifecycle` para qualquer sala | `requireTeacher({ sessionFrom: "params" })` no router (depois do rate-limit): 401 sem token, 403 de aluno, de outra sessão ou token revogado. O frontend obtém o token via `obterCredenciaisProfessor` (renova se faltar/expirar) |

### 2.3 Socket.IO

O handshake já é autenticado (token no `handshake.auth`, TRL e listas de
abuso). O papel do token decide quais listeners são registrados; não há
checagem de papel por evento além disso. Todos os eventos de atividade são
emitidos **pelo servidor** no evento `update` (o cliente não pode emiti-los).

| Evento | Direção | Deveria poder chamar/receber | Hoje |
|---|---|---|---|
| `connection` (handshake) | cliente → servidor | qualquer portador de token válido da sessão | enforce no middleware de socket |
| `student:answer` | aluno → servidor | aluno da sessão | listener só para `role=student`; `studentId` forçado para `tokenJti` (`socketEventRouter.js:124`) |
| `student:leave` | aluno → servidor | aluno da sessão | listener só para aluno; revoga o próprio `jti` |
| `teacher:next-slide` | professor → servidor | professor da sessão | listener só para `role=teacher` |
| `teacher:broadcast` | professor → servidor | professor da sessão | listener só para `role=teacher` |
| `teacher:update-professor-name` | professor → servidor | professor da sessão | listener só para `role=teacher` |
| `update` (`<kind>:started`/`:progress`/`:ended`, `session:lifecycle`) | servidor → sala | membros da sessão; `progress` só professor | sala `session:<id>`; `progress` vai para `session:<id>:teacher` |
| `student:slide-updated` | servidor → sala | membros da sessão | sala da sessão |
| `broadcast` | servidor → sala | membros da sessão | sala da sessão |
| `professor:name-updated` | servidor → sala/aluno | membros da sessão | sala ou socket do aluno |

Observação: como `POST /api/auth` é aberto, qualquer pessoa consegue um token
`role=student` para **qualquer** `sessionId` conhecido/advinhado. Isso não
permite virar professor de sessão já reivindicada (TOFU), mas permite entrar na
sala, ouvir eventos, responder e (hoje) ler/escrever progresso em code
activity e ler imagem de resposta aberta.

## 3. Ameaças

### 3.1 Forjar progresso

- Code activity: `POST /:sessionId/progress` aceita qualquer corpo, sem token,
  com `studentId`/`studentName`/`status`/`progressPercent` arbitrários. Um
  atacante pode criar dezenas de alunos falsos, marcar “concluído”, escolher
  nomes ofensivos no monitor e distorcer `summary`.
- Live activity: exige token de aluno da sessão, mas aceita `studentId` do
  corpo. Um aluno Autenticado pode escrever no registro de **outro** aluno da
  mesma sessão (inclusive responder no lugar dele em open-response) e
  sobrescrever nome/status.
- Socket `student:answer` já usa `tokenJti`, então é o único caminho que já
  amarra a identidade ao token.

### 3.2 Iniciar/encerrar atividade alheia

- Code activity: `start`, `end` e `session` abertos. Qualquer um encerra a
  atividade da turma ou inicia uma nova (o serviço rejeita conflito com live,
  mas não com identidade). `session:lifecycle` pode ser emitido para qualquer
  sala, derrubando o estado local dos alunos.
- Live activity: `start`/`end` já exigem professor + sessão. Porém o TOFU é
  first-come-first-served: quem adivinhar o código de uma sessão **antes** do
  professor vira dono e recebe o `ownerSecret`; o professor legítimo é
  rebaixado em silêncio. Também não há como o professor recuperar a posse se
  perder o segredo.

### 3.3 Ler resposta aberta/imagem

- `GET .../open-response/.../image/:contentKey` **(fechado)**: exige Bearer da sessão; aluno só lê a própria imagem. (Histórico: era público; o `contentKey` UUID vazava por log/histórico/referrer.)
- `GET /api/code-activity/:sessionId/progress` sem token devolve nomes,
  progresso e status de todos os alunos.
- `GET .../prompt-html` exige token da sessão, mas qualquer papel; o HTML é
  servido como `text/html` e deve ser tratado como conteúdo não confiável.

### 3.4 Enumeração de `sessionId`

- `POST /api/auth` é aberto e aceita `sessionId` de 3–64 caracteres com
  rate-limit de 20/min por IP. O frontend usa códigos de acesso curtos e
  legíveis (ex.: `7F3A-1C2D`), pensados para serem digitados — logo, são
  adivinháveis/enumeráveis.
- Rotas code abertas e a imagem pública permitem confirmar sessões existentes
  e ler dados sem nenhum token.
- Mitigação atual é só rate-limit por IP e TTL de 4 h; não há prova de posse
  para `role=student`.

### 3.5 Roubo/replay de token

- Token vale 4 h, sem refresh, e não é vinculado a IP no HTTP (a lista de
  abuso por IP/`jti` só atua no Socket.IO). Quem obtém o token usa até expirar
  ou ser revogado.
- `revoke-token` ~~era aberto~~ agora exige Bearer e dono/professor da sessão
  (ver §1.4); em `warn` ainda só registra a violação.
- O `jti` é aleatório por emissão; usá-lo como identidade de aluno (exigência
  deste item) impede correlação estável entre reconexões e cria registros
  duplicados se o frontend pedir um token novo a cada entrada.

### 3.6 Fora do escopo deste item

Fechar `revoke-token`, `GET /api/code-activity/:sessionId/progress`,
`POST /:sessionId/session`, `open-response-image` e a imagem pública exige
decisões de produto (URL assinada, claim estável de aluno, rate-limit por
sessão). Este documento registra a lacuna e a ordem recomendada, mas a
implementação mínima abaixo cobre apenas `start`/`end` (professor) e
`POST progress` (aluno) nas duas famílias.

## 4. Middleware proposto e implementado

### 4.1 Flag

`src/config/env.js` passa a aceitar:

```env
ACTIVITY_AUTH=enforce|warn|off
```

- **`warn` (padrão)**: o novo middleware não bloqueia; registra no logger
  estruturado que a chamada **seria** negada e deixa o controller decidir
  (nas rotas live, o controller já existente continua negando sem token). Não
  registra token, corpo, `sessionId` nem nome.
- **`enforce`**: nega com o envelope de erro existente (`success:false`,
  `error.code = "E_AUTH"`, `error.message`, `details:null`, `requestId`) e
  status 401 (sem token/assinatura inválida/expirada) ou 403 (papel/sessão
  errados, token revogado).
- **`off`**: middleware não faz nada (nem loga), preservando o comportamento
  anterior para rollback.

O valor é resolvido na criação do router a partir de
`process.env.ACTIVITY_AUTH` (fonte da flag), com fallback para
`config.ACTIVITY_AUTH`; qualquer valor fora do enum cai em `warn`. Nos testes,
as fábricas `createCodeActivityRouter`/`createLiveActivityRouter` também aceitam
a opção `activityAuthMode` para forçar o modo sem mexer no ambiente.

### 4.2 `src/middleware/activityAuth.js`

Exporta:

- `requireTeacher({ mode, sessionFrom })` — exige `role === "teacher"` e, se
  houver `sessionId` na origem indicada (`"body"` no `start`, `"params"` no
  `end`), exige `user.sessionId === sessionId`.
- `requireStudentOfSession({ mode })` — exige `role === "student"` e
  `user.sessionId === req.params.sessionId`; em `enforce`, grava
  `req.body.studentId = user.jti` **depois** de validar o token e **antes** do
  schema Zod, de modo que o corpo nunca escolhe a identidade.
- `resolveActivityAuthMode(override)` — normaliza a flag, com fallback seguro
  para `warn`.

Fluxo de decisão (idêntico nos dois middlewares):

1. Lê `Authorization: Bearer <token>` (mesmo header do `apiFetch`).
2. `tokenService.verifyTokenSignature(token)`; erro de assinatura/expiracao →
   401.
3. `tokenService.isTokenRevoked(jti)` quando há `jti` → 403 se revogado.
4. Confere `role` e `sessionId` contra os claims reais.
5. Em `warn`, qualquer falha vira um único `logger.warn` com
   `{ event: "activity_auth_would_deny", mode, requiredRole, reason, method, path }`
   e a requisição segue. `reason` é um enum curto (`missing_token`,
   `invalid_token`, `expired_token`, `revoked_token`, `role_mismatch`,
   `session_mismatch`, `missing_jti`); nunca inclui token/corpo/sessão.
6. Em `enforce`, a falha vira `AppError.unauthorized`/`AppError.forbidden` e
   segue para o `errorHandler`, que já produz o formato canônico.

O middleware **não** inventa claims: usa apenas `role`, `sessionId` e `jti`
emitidos por `AuthController`. Em `enforce`, `req.user` é preenchido com o
token validado, mas os controllers atuais continuam chamando
`resolveTokenUser` (o que é defesa em profundidade e mantém a TRL checada duas
vezes).

### 4.3 Onde foi aplicado

`src/routes/liveActivity.js` e `src/routes/codeActivity.js`:

| Rota | Middleware |
|---|---|
| `POST /api/live-activity/start` | `requireTeacher({ sessionFrom: "body" })` |
| `POST /api/live-activity/:sessionId/progress` | `requireStudentOfSession()` |
| `POST /api/live-activity/:sessionId/end` | `requireTeacher({ sessionFrom: "params" })` |
| `POST /api/code-activity/start` | `requireTeacher({ sessionFrom: "body" })` |
| `POST /api/code-activity/:sessionId/progress` | `requireStudentOfSession()` |
| `POST /api/code-activity/:sessionId/end` | `requireTeacher({ sessionFrom: "params" })` |
| `GET /api/code-activity/:sessionId/progress` | `requireSessionMember()` (professor ou aluno da sessão) |
| `POST /api/code-activity/:sessionId/session` | `requireTeacher({ sessionFrom: "params" })` |

Ordem: rate-limit → autorização → validação Zod → controller. Em `enforce`,
uma requisição sem token recebe 401/E_AUTH mesmo com corpo inválido; em `warn`,
o comportamento antigo (inclusive 400 de validação) é preservado.

### 4.4 Compatibilidade com o frontend atual

O frontend **já envia** `Authorization` nas chamadas cobertas:

| Chamada | Onde o token é anexado | Quem passa o token |
|---|---|---|
| code `start` | `codeActivityApi.ts:40-45` | `codeActivityStore.svelte.ts:111-117` (`ensureTeacherSession` → `teacherSession.ts:25-63`) |
| code `GET progress` | `codeActivityApi.ts:56-59` | `codeActivityStore.svelte.ts:176-180`; `StudentSessionShell.svelte:226` |
| code `POST progress` | `codeActivityApi.ts:105-109` | `StudentSessionShell.svelte:272`; beacon `StudentSessionShell.svelte:442-449` |
| code `end` | `codeActivityApi.ts:70-74` | `codeActivityStore.svelte.ts:157-158` |
| live `start` | `liveActivityApi.ts:75-79` | `liveActivityStore.svelte.ts:89-91` |
| live `GET progress` | `liveActivityApi.ts:92` | `liveActivityStore.svelte.ts:117-118`; `AtividadeInterativaAluno.svelte:90` |
| live `POST progress` | `liveActivityApi.ts:101-105` | `AtividadeInterativaAluno.svelte:78-80,122,139,153` |
| live `end` | `liveActivityApi.ts:117-121` | `liveActivityStore.svelte.ts:140-141` |
| socket connect | `socketStore.svelte.ts:50` (`auth: { token }`) | `StudentSessionShell.svelte:423`; `liveActivityStore` |

Portanto `enforce` é viável para as seis rotas acima **sem alterar o
frontend**. Duas ressalvas importantes:

1. **Identidade do aluno**: o corpo manda o `studentId` estável local
   (`StudentSessionShell.svelte:377`, `montarCorpoProgresso` em `:252-255`;
   `pedidoBase` em `AtividadeInterativaAluno.svelte:71`). Em `warn`/`off` o GET
   do aluno passou a usar o vínculo `jti` → `studentId` (§4.5), então a recarga
   recupera a resposta porque o `joinSession` refaz o `rename` com o mesmo id
   antes do GET. Em `enforce`, o backend ignora esse valor e usa o `jti`: como o
   frontend pede um token novo a cada `joinSession`
   (`StudentSessionShell.svelte:380-387`), o aluno pode aparecer duplicado
   depois de recarregar e o nome salvo por `renameStudent(..., stableId, ...)`
   (`StudentSessionShell.svelte:390`) não casa com o registro de progresso.
   Antes de produção com `enforce`, escolher uma das opções: (a) reutilizar o
   token por sessão no frontend; (b) o `AuthController` passar a emitir um claim
   estável de aluno; ou (c) manter o `jti` e ajustar o rename para o mesmo
   identificador.
2. **Rotas ainda fora do mínimo**: a imagem pública
   (`LiveActivityMonitor.svelte:150,152` usa `<img src>` e não consegue mandar
   `Authorization`; precisaria de URL assinada ou `fetch` + `blob:`) e o
   lifecycle code (`codeActivityStore.svelte.ts:196-200` pode passar
   `sessionStore.authToken` nulo) não devem ser fechados sem antes mudar essas
   chamadas.

### 4.5 Identidade do aluno no GET de progresso

O GET `/:sessionId/progress` do aluno precisa filtrar pelo mesmo identificador
usado na gravação. Em `warn`/`off`, `reportProgress` e `student/rename` gravam
`session:<sessionId>:student-identity:<jti>` = `studentId` estável (TTL de 4 h,
igual ao token/sessão) e o GET resolve esse vínculo. Sem vínculo, cai no `jti`.
O vínculo é *first-write-wins*: um token já ligado a um `studentId` não troca de
identidade em chamadas seguintes. É isso que faz a recarga funcionar: o
`joinSession` pede um token novo e refaz o `rename` com o mesmo `studentId`
estável antes de buscar o progresso.

Em `enforce` o vínculo não é usado: o middleware força `studentId = user.jti` e
o GET filtra pelo `jti`, então o token sempre corresponde à sessão e à
identidade gravada; o corpo não escolhe o identificador.

Privacidade: o aluno recebe apenas `students`/`responses` cujo `studentId` é o
seu (vinculado ao token); outro aluno sem vínculo cai no próprio `jti` e não vê
o registro alheio. O vínculo só é criado pelo próprio token da requisição.

Risco residual (modo `warn`): o `studentId` ainda vem do corpo e não é
autenticado. Quem souber/adivinhar o UUID estável de outro aluno pode
reivindicá-lo no primeiro `POST progress`/`rename` do próprio token. O UUID é
gerado no navegador e não é devolvido pelo GET do aluno, e esse risco de
identidade vinda do corpo já existia para escrita; eliminá-lo exige a opção (b)
da §4.4 (claim estável emitido em `/api/auth`).

### 4.6 Rollout

1. Deploy com `ACTIVITY_AUTH=warn` (padrão). Observar
   `activity_auth_would_deny` por rota e por `reason`; nenhum token/dado é
   logado.
2. Quando a taxa de `missing_token`/`role_mismatch` das seis rotas cobertas for
   zero em produção, trocar para `enforce` e monitorar 401/403.
3. Só depois fechar `GET progress` de code, `session`,
   `open-response-image` e a imagem pública, resolvendo antes a identidade
   estável do aluno e a URL assinada.
4. Rollback imediato: `ACTIVITY_AUTH=off` (ou `warn`).

**Verificação em `enforce` (2026-11-30):** os cinco testes de navegador reais do frontend
(`atividade-integracao-real`, `codigo-atividades-real`, `codigo-integracao-real`,
`aluno-join-rename-real`, `reconexao-quiz-real`) passam com `ACTIVITY_AUTH=enforce`
(o helper `scripts/pilha-backend-real.mjs` repassa a variável; padrão `warn`).
Rodar: `npm run test:enforce` no frontend.

## 5. Identidade estável do aluno em `enforce` (resolvido)

`POST /api/auth` aceita `studentKey` opcional (8–64 caracteres `[A-Za-z0-9_-]`,
só para `role=student`) e o grava como claim no token. Em `enforce` a identidade
do aluno é `studentKey || jti` (`studentIdentityOf`, em `activityAuth.js`), no
HTTP (middleware, GET do aluno) e no socket (`student:answer`). Como o frontend
envia o `studentId` estável do navegador como `studentKey`, um token novo na
recarga mantém o mesmo aluno: sem duplicação e com o nome salvo casando com o
progresso. O corpo da requisição continua sem poder escolher a identidade.

Limite conhecido: o `studentKey` é afirmado pelo cliente na emissão (como já era
o `studentId` em `warn`). Quem souber o UUID de outro aluno pode usá-lo; o UUID é
aleatório e nunca é devolvido pelo servidor. Com isso, `enforce` pode ser o
padrão para as seis rotas cobertas; o GET de progresso e o `session` de code
foram fechados depois (§2.2, `requireSessionMember`/`requireTeacher`); `revoke-token` e imagem pública
(§3.6) seguem pendentes.
