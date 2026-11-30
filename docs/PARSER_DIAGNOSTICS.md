# Parser Diagnostics Catalog

> **Status:** ativo (2026-09-09). Catálogo vivo de `ParseDiagnostic` codes
> emitidos pelos parsers em `src/parsers/`. Schema de origem em
> `src/parsers/shared/diagnostics.js`. Contrato canônico em
> `src/contracts/parser-output.contract.js` (`diagnostics` field).

## Schema

```typescript
type ParseDiagnostic = {
  code:        string  // ^E_[A-Z0-9_]+$ — never rename silently
  severity:    "info" | "warning" | "error"   // espelha o contrato canônico
  message:     string  // human-readable, 1+ chars
  hint?:       string  // one-line actionable
  line?:       number  // 1-indexed source line
  col?:        number  // 1-indexed source column
  sourceStart?: number // 0-indexed byte offset
  sourceEnd?:   number // 0-indexed byte offset
}
```

Validação: `ParseDiagnosticSchema.parse(...)` em `src/parsers/shared/diagnostics.js`.
Factory sancionada: `emit(ctx, partial)` — única porta de entrada para
adicionar diagnostics ao contexto.

## Catálogo atual

| Code | Severidade | Onde emite | Mensagem / Hint | Status |
|---|---|---|---|---|
| `E_LATEX_BRACE_UNBALANCED` | error | `latex-math.js::findMatchingBrace` | `closing '}' expected before end of fragment` | **ativo** — encadeado via `cleanupBeamerText` / `parseBeamerToSlides` |
| `E_LATEX_MATH_TOKEN_LOST` | error | `latex-math.js::restoreLatexMath` | `math region was not restored; check parser pipeline order` | **ativo** — detecta resíduos `@@MATH_n@@` no output |
| `E_LATEX_UNKNOWN_ENV` | warning | `apply-rules.js::applyBeamerCleanupRules` | `Ignored environment: {name}` | **ativo** — emite para ambientes LaTeX sem conversor |
| `E_OMML_UNSUPPORTED_TAG` | warning | `omml-parser.js::parseOmmlOrdered` | `Element '{tag}' rendered as plain text` | **ativo** — emite no fallback ordenado e compatibility parser |
| `E_CITE_UNRESOLVED` | info | `cite-resolver.js::buildRefEntryHtml` | `Cite '{key}' has no bibliography entry` | **ativo** — emite para citações ausentes no `.bib` |

Todos os 5 códigos são cobertos por testes unitários e de integração em `src/tests/diagnostics.spec.js`.

## Como adicionar um code novo

1. Adicionar entrada na tabela acima com o `code`, severidade e mensagem.
2. Atualizar o catálogo inline em `src/parsers/shared/diagnostics.js`
   (manter sincronizado com este arquivo).
3. Emitir via `emit(ctx, { code, severity, message, ... })`.
4. Se o code é exposto pelo `NormalizedParserOutputSchema`, nenhum
   schema change é necessário (campos novos são opcionais).
5. Adicionar teste em `src/tests/<file>.spec.js` que prova a emissão.

## Onde os diagnostics são consumidos

- `parser-output.contract.js::NormalizedParserOutputSchema.diagnostics`
  propaga via `parseBeamerToSlides` (com `returnDiagnostics: true`) → consumers no frontend
  (`presentation-build-service`, `parser-adapter`).
- O frontend renderiza `diagnostics` em painel de erro do slide
  com `code` + `message` + `line`/`col` quando disponíveis.

## Histórico

- **2026-09-09**: Etapa 5 do plano `parser-v2` implementa emissão padronizada
  dos 5 códigos críticos (`E_LATEX_BRACE_UNBALANCED`, `E_LATEX_MATH_TOKEN_LOST`,
  `E_LATEX_UNKNOWN_ENV`, `E_OMML_UNSUPPORTED_TAG`, `E_CITE_UNRESOLVED`) com suite
  de 26 testes em `src/tests/diagnostics.spec.js`.
