# Política de segurança

## Como relatar uma vulnerabilidade

**Não abra uma issue pública.** Use o relato privado do GitHub: aba **Security → Report a vulnerability** deste repositório. Inclua passos para reproduzir, commit afetado e impacto.

Resposta inicial em até 7 dias. Corrigimos por ordem de gravidade e creditamos quem relatou, se desejar.

## Escopo

- Autenticação do professor e tokens de capacidade; atividades ao vivo (REST e WebSocket); limites e contenção de abuso.
- Upload e importação de arquivos (PPTX, ODP, Beamer, HTML, Markdown, notebooks): ZIP traversal, arquivos malformados, referências remotas, SSRF.
- Segredos: nunca versionar `.env*`; configure `TOKEN_SECRET` e credenciais por variáveis de ambiente.

Só a versão mais recente da branch principal recebe correções.
