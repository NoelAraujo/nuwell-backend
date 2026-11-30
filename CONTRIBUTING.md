# Como contribuir

Este projeto é licenciado sob **AGPL-3.0-or-later** ([LICENSE](LICENSE)). Antes do primeiro pull request, leia e aceite o [Acordo de Licença de Contribuição (CLA)](CLA.md): você continua dono do que escreveu e dá ao mantenedor permissão para também licenciar o código sob outros termos. O nome e o logotipo do Nuwell seguem a [política de marca](TRADEMARKS.md).

## Antes de começar

- Node ≥ 20 (`.nvmrc`); instale pelo lockfile: `npm ci`. Atividades ao vivo precisam de Redis (veja o README do frontend para subir a stack).
- Lint: `npm run lint`. Formatação: `npm run format:check`. Testes: `npx vitest run <arquivo>`.

## Fluxo

1. Abra uma issue antes de mudanças grandes.
2. Um PR, um objetivo. Comportamento, refatoração e formatação em massa vão em PRs separados.
3. Valide dados externos com schemas de runtime (zod); não confie só em tipos. Em uploads, limite tamanho/quantidade e teste ZIP traversal e arquivos malformados.
4. Bug corrigido ganha teste de regressão; fixtures pequenas, sintéticas e sem dados pessoais (`src/tests/fixtures/`).
5. Logs nunca incluem tokens, credenciais ou conteúdo privado.
6. Commits em português, `tipo(escopo): resumo` (commitlint).

## Contratos

Os schemas de atividade ao vivo são a fonte de verdade do frontend (`contracts:sync`); mudança incompatível exige versão e plano de migração.

## Segurança

Veja [SECURITY.md](SECURITY.md); não use issues públicas.
