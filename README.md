# Nuwell backend

API do [Nuwell](https://nuwell.studio), o editor de slides para professores de exatas. Ela é pequena de propósito, porque o editor, a importação de arquivos e os projetos vivem no navegador, no repositório `nuwell-frontend`. O que passa por aqui são as **atividades ao vivo** (quiz, enquete, resposta aberta e atividade de código) e a autenticação por token de quem participa delas.

Node ≥ 20, Express, Socket.IO e Redis. Licença **AGPL-3.0-or-later**; o nome e o logotipo seguem a [política de marca](TRADEMARKS.md). Quer ajudar? Veja o [`CONTRIBUTING.md`](CONTRIBUTING.md).

## O que o servidor guarda

Só dados temporários de sessão, no Redis. Os das atividades ao vivo expiram em até quatro horas e os das salas de edição em grupo em até 48 horas: o código da sessão, os participantes, os nomes (o aluno entra só com o código e recebe um nome de animal), as respostas e as fotos de respostas abertas. Métricas de uso são contadores anônimos e agregados. O servidor não tem contas, não guarda projetos e não registra o conteúdo das atividades nos logs. A política completa está na documentação do frontend, em `docs/POLITICA-DE-PRIVACIDADE.md`.

## Rodar localmente

```bash
npm ci
cp .env.example .env     # defina TOKEN_SECRET (mínimo 10 caracteres)
npm run dev              # precisa de um Redis em REDIS_URL
```

| Comando                | O que faz                             |
| ---------------------- | ------------------------------------- |
| `npm test`             | suíte completa (Vitest) com cobertura |
| `npm run lint`         | ESLint                                |
| `npm run format:check` | Prettier                              |

## Configuração (variáveis de ambiente)

| Variável        | Para quê                                                                                                                      |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `TOKEN_SECRET`  | segredo que assina os tokens (obrigatório; nunca vai para o repositório)                                                      |
| `REDIS_URL`     | endereço do Redis                                                                                                             |
| `CORS_ORIGIN`   | origens do frontend permitidas, separadas por vírgula                                                                         |
| `ACTIVITY_AUTH` | `enforce` exige token válido nas rotas das atividades; `warn` (padrão) só avisa; `off` desliga. **Use `enforce` em produção** |
| `TRUST_PROXY`   | número de proxies à frente do servidor (na Railway, `1`), para o limite por IP funcionar                                      |
| `PORT`          | porta (padrão 3000)                                                                                                           |

O modelo de autorização está em [`docs/AUTORIZACAO-ATIVIDADES.md`](docs/AUTORIZACAO-ATIVIDADES.md) e o contrato das rotas em [`docs/API_CONTRACT.md`](docs/API_CONTRACT.md).

## Deploy

O repositório tem `Dockerfile` e `railway.json` (health check em `/health`). Na Railway, conecte o repositório, adicione um Redis ao projeto e defina as variáveis acima.

## O que é experimental

O diretório `src/parsers/` guarda os conversores de PowerPoint, ODP, Beamer, Jupyter e Reveal para slides. O site oficial não os usa, porque a importação roda no navegador, e eles ficam aqui como biblioteca de referência. Eles cobrem os casos comuns, mas não prometem fidelidade visual total, e o suporte a layouts complexos é um trabalho em andamento. O exemplo de aula em `aula-exemplo/` é conteúdo sintético sobre astronomia, com imagens de domínio público da NASA.

## Segurança

Relate vulnerabilidades como descrito no [`SECURITY.md`](SECURITY.md), sem abrir uma issue pública com detalhes exploráveis.
