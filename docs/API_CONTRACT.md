# Contrato de API (REST vs WebSocket)

Este documento estabelece o fluxo de dados acordado entre o Frontend e o Backend do sistema Nuwell.

## 1. REST (HTTP) - Infraestrutura e Acesso

Usado para configurações iniciais, atividades e autenticação.

- `/api/auth`: Fornece e invalida tokens JWT e capability tokens.
- `/api/code-activity`: Atividades de código (start, progresso, submissão e end).
- `/api/live-activity`: Atividades ao vivo (quiz, enquete, resposta aberta e presença).
- `/api/stats`: Métricas públicas agregadas.
- `/api/assets/model/*`: Fallback de modelos ONNX/WASM do extrator de curvas do frontend novo.
- `/health`: Healthcheck do processo.
- Rotas do frontend legado (`/api/upload`, `/api/file/:id`, `/api/lesson/*`,
  `/api/presentation-builder/*`, `/api/mock/*` e o registry de `/api/assets/*`)
  foram removidas; ver `docs/REMOCAO-ROTAS-LEGADO.md`.

## 2. WebSocket (Socket.IO) - Interação em Tempo Real

Usado estritamente para o engajamento de baixa latência e broadcast.

- **Trafega Respostas de Quizzes:** Submissões de alunos, atualizações de métricas dos quizzes ao vivo.
- **Enquetes e Q&A:** Perguntas vindas dos alunos, votos em perguntas.
- **Eventos de Sincronia:** `slide_changed`, `session_started`, `session_ended`.

## Resumo das Responsabilidades:

- O painel do frontend novo carrega o deck localmente (Vite) e usa o backend para atividades, auth e stats.
- Obtenções de tokens de acesso rápido usam REST `/api/auth/...`.
- Todo evento que exija que o professor veja um gráfico se movendo ou que todos os alunos recebam uma notificação usa `socket.io` (via Pub/Sub redis).
