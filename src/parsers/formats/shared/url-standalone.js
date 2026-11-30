// Helpers compartilhados entre parsers (PPTX shape text, markdown line) para
// detectar se um texto curto representa "apenas um URL" e deve ser promovido
// a imagem no pipeline.
//
// Fonte unica de verdade. A logica em duas camadas:
//   1. `isStandaloneUrlLine` / `isStandaloneUrlText`: deteccao. Decide se a
//      string representa APENAS um URL, rejeitando texto ao redor, formatacao
//      markdown e pontuacao de frase.
//   2. `extractStandaloneUrlFromLine`: extracao. Retorna o URL puro.

// Caracteres que marcam "termino de frase" - se o URL termina em um deles,
// provavelmente ha pontuacao trailing (ex.: "https://x.com.") e nao devemos
// tratar como URL standalone.
const URL_TRAILING_PUNCTUATION = /[.,;:!?)\]}>'"`]+$/;

// Caracteres que NAO podem aparecer em uma URL http(s) valida e portanto
// indicam que ha texto misturado com a URL.
const URL_FORBIDDEN_INNER_CHARS = /[\s<>"'`{}|\\^]/;

/**
 * Detecta se uma string inteira (apos trim) e' EXATAMENTE um URL http(s).
 *
 * Implementacao deliberadamente conservadora: usamos `URL` do Node para
 * validar e comparamos a igualdade com a string original. Isso captura os
 * casos problematicos (pontuacao trailing, formatacao markdown) sem depender
 * de regexes frageis.
 *
 * @param {string} trimmedLine
 * @returns {boolean}
 */
export function isStandaloneHttpUrl(trimmedLine) {
  if (!trimmedLine) return false;
  if (URL_TRAILING_PUNCTUATION.test(trimmedLine)) return false;
  if (URL_FORBIDDEN_INNER_CHARS.test(trimmedLine)) return false;
  let parsed;
  try {
    parsed = new URL(trimmedLine);
  } catch {
    return false;
  }
  if (!/^https?:$/.test(parsed.protocol)) return false;
  // Igualdade apos parse: garante que o input NAO tem prefixos/sufixos.
  // `parsed.href` normaliza (ex.: adiciona `/` final em "https://x.com").
  // Aceitamos a igualdade se o input casa com o origin+path canonico.
  const origin = parsed.origin;
  const tail = parsed.pathname + parsed.search + parsed.hash;
  const candidate = origin + (parsed.pathname === "/" && !tail ? "" : tail);
  return (
    trimmedLine === origin ||
    trimmedLine === candidate ||
    trimmedLine === parsed.href
  );
}

/**
 * Detecta se uma linha contem APENAS um URL http(s) escrito SEM scheme
 * (`youtube.com/watch?v=x`).
 *
 * Separado do `isStandaloneHttpUrl` porque la a igualdade com `parsed.href` e'
 * justamente o que rejeita a forma sem scheme; aqui ela e' desejada: professor
 * copia o link do browser sem o `https://` e espera a mesma promocao. Continua
 * valendo apenas para linha inteira — URL dentro de frase nao e' standalone.
 *
 * @param {string} trimmedLine
 * @returns {boolean}
 */
export function isSchemelessStandaloneHttpUrl(trimmedLine) {
  if (!trimmedLine) return false;
  if (URL_TRAILING_PUNCTUATION.test(trimmedLine)) return false;
  if (URL_FORBIDDEN_INNER_CHARS.test(trimmedLine)) return false;
  // Sem ponto no primeiro segmento nao ha dominio ("1.2", "foo/bar.baz").
  const firstSegment = String(trimmedLine).split("/")[0];
  if (!firstSegment.includes(".")) return false;

  let parsed;
  try {
    parsed = new URL(`https://${trimmedLine}`);
  } catch {
    return false;
  }
  if (!/^https?:$/.test(parsed.protocol)) return false;
  return /^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(parsed.hostname);
}

/**
 * Detecta se a string e' EXATAMENTE um caminho COM extensao de imagem,
 * permitindo caminhos relativos (./ ../) ou absolutos.
 *
 * @param {string} trimmedLine
 * @returns {boolean}
 */
export function isStandaloneImagePath(trimmedLine) {
  if (!trimmedLine) return false;
  if (URL_TRAILING_PUNCTUATION.test(trimmedLine)) return false;
  return /^(?:\.{0,2}\/)?[^\s/\\?#]+\.(?:png|jpe?g|gif|webp|svg)(?:\?[^\s]*)?(?:#[^\s]*)?$/i.test(
    trimmedLine,
  );
}

/**
 * Detecta se a string representa uma "linha standalone" contendo apenas um
 * URL http(s) ou caminho com extensao de imagem.
 *
 * @param {string} line
 * @returns {boolean}
 */
export function isStandaloneUrlLine(line) {
  if (!line) return false;
  const trimmed = String(line).trim();
  if (!trimmed) return false;
  return isStandaloneHttpUrl(trimmed) || isStandaloneImagePath(trimmed);
}

/**
 * Extrai o URL/caminho efetivo (sem espacos) de uma linha standalone.
 *
 * Pre-condition: `isStandaloneUrlLine(line)` deve ser `true`. Em outros
 * casos o retorno e' string vazia (fail-safe).
 *
 * @param {string} line
 * @returns {string}
 */
export function extractStandaloneUrlFromLine(line) {
  const trimmed = String(line || "").trim();
  if (!trimmed) return "";
  if (isStandaloneHttpUrl(trimmed)) return trimmed;
  if (isStandaloneImagePath(trimmed)) return trimmed;
  return "";
}

/**
 * Variante aplicada a um texto curto (shape/linha unica): trata o caso
 * multi-linha onde cada linha nao-vazia e' o mesmo URL (slide comeco com
 * URL duplicado por formatacao, por exemplo).
 *
 * @param {string} text
 * @returns {boolean}
 */
export function isStandaloneUrlText(text) {
  const trimmed = String(text || "").trim();
  if (!trimmed) return false;
  if (!/\n/.test(trimmed)) return isStandaloneUrlLine(trimmed);
  const nonEmpty = trimmed
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (nonEmpty.length === 0) return false;
  const first = nonEmpty[0];
  if (!isStandaloneUrlLine(first)) return false;
  return nonEmpty.every((line) => line.trim() === first);
}
