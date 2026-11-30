// Reconhece URLs de sites que servem vídeo incorporável (YouTube, Vimeo,
// Dailymotion, ...) e converte a URL "de página" que o professor cola numa URL
// de player + thumbnail.
//
// Por que isso existe separado do download de imagem: um link do YouTube isolado
// num textbox/markdown caía exatamente na mesma promoção "URL standalone => é
// imagem" dos GIFs. O AssetResolver tentava baixá-lo, recebia `text/html`,
// falhava com `remote-not-image` e o slide fechava com o placeholder "Imagem não
// encontrada". Vídeo remoto não se baixa — ele se incorpora, e só depois de o
// usuário pedir (ver `SlideVideoEmbed` no frontend).

/**
 * Tabela de hosts incorporáveis.
 *
 * `match(url)` extrai o id; `toPlayerUrl(id, url)` devolve o src do iframe;
 * `toThumbnailUrl(id)` devolve uma imagem pública estática (sem request ao
 * backend) para o cartão-poster.
 */
const EMBED_PROVIDERS = [
  {
    id: "youtube",
    label: "YouTube",
    // youtu.be/<id>, /watch?v=<id>, /embed/<id>, /shorts/<id>, /live/<id>,
    // e os subdomínios music./m. Aceita http ou https, query antes/da hora.
    match(url) {
      const host = url.hostname.replace(/^www\./i, "").toLowerCase();
      if (
        !/^(youtu\.be|youtube\.com|m\.youtube\.com|music\.youtube\.com)$/.test(
          host,
        )
      ) {
        return null;
      }

      if (host === "youtu.be") {
        const videoId = firstPathSegment(url);
        return isYoutubeVideoId(videoId) ? { videoId } : null;
      }

      const vParam = url.searchParams.get("v");
      if (vParam && isYoutubeVideoId(vParam)) return { videoId: vParam };

      const [, segment, candidate] =
        /^\/([a-z]+)\/([^/?#]+)/i.exec(url.pathname) || [];
      if (candidate && /^(embed|shorts|live|v)$/i.test(segment || "")) {
        return isYoutubeVideoId(candidate) ? { videoId: candidate } : null;
      }

      return null;
    },
    // youtube-nocookie: o player é idêntico, mas não planta cookies de
    // perfilamento do Google ao carregar — importa num slide exibido para turma
    // (LGPD/consentimento fica mais limpo).
    toPlayerUrl({ videoId }) {
      return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?rel=0`;
    },
    toThumbnailUrl({ videoId }) {
      return `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`;
    },
  },
  {
    id: "vimeo",
    label: "Vimeo",
    match(url) {
      const host = url.hostname.replace(/^www\./i, "").toLowerCase();
      if (!/^(vimeo\.com|player\.vimeo\.com)$/.test(host)) return null;
      // vimeo.com/<id>, /video/<id>, player.vimeo.com/video/<id> — qualquer
      // segmento final puramente numérico de 6+ dígitos é um id do Vimeo.
      const numericId = [...url.pathname.split("/").filter(Boolean)]
        .reverse()
        .find((segment) => /^\d{6,}$/.test(segment));
      return numericId ? { videoId: numericId } : null;
    },
    toPlayerUrl({ videoId }) {
      return `https://player.vimeo.com/video/${encodeURIComponent(videoId)}`;
    },
    // Vimeo não expõe thumbnail por convenção de URL estável: sem poster, o
    // cartão cai no fallback textual com o link (mesma regra dos GIFs hoje).
    toThumbnailUrl() {
      return "";
    },
  },
  {
    id: "dailymotion",
    label: "Dailymotion",
    match(url) {
      const host = url.hostname.replace(/^www\./i, "").toLowerCase();
      if (!/^(dailymotion\.com|dai\.ly)$/.test(host)) return null;
      const pathname = url.pathname;
      const fromWatch = /^\/video\/([A-Za-z0-9]+)/i.exec(pathname);
      if (fromWatch) return { videoId: fromWatch[1] };
      const short = /^\/([A-Za-z0-9]{6,})$/i.exec(pathname);
      if (host === "dai.ly" && short) return { videoId: short[1] };
      return null;
    },
    toPlayerUrl({ videoId }) {
      return `https://www.dailymotion.com/embed/video/${encodeURIComponent(videoId)}`;
    },
    toThumbnailUrl({ videoId }) {
      return `https://www.dailymotion.com/thumbnail/video/${encodeURIComponent(videoId)}`;
    },
  },
];

function firstPathSegment(url) {
  return String(url.pathname || "")
    .split("/")
    .filter(Boolean)[0];
}

function isYoutubeVideoId(value) {
  return /^[A-Za-z0-9_-]{11}$/.test(String(value || ""));
}

/**
 * Normaliza a entrada para um `URL` parseado.
 *
 * Aceita a forma sem scheme (`youtube.com/watch?v=x`) pela mesma porta das
 * outras deteccoes de URL standalone — o parser PPTX/ODP recebe o texto cru do
 * textbox, e colar do browser as vezes chega sem `https://`.
 *
 * @param {string} source
 * @returns {URL | null}
 */
function parseLooseUrl(source) {
  if (/^https?:\/\//i.test(source)) {
    try {
      return new URL(source);
    } catch {
      return null;
    }
  }
  // Sem scheme so' tem sentido se parecer "dominio(/caminho)".
  if (/^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+([/?#]|$)/.test(source)) {
    try {
      return new URL(`https://${source}`);
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Resolve uma URL qualquer ao descritor de embed do provedor, se houver.
 *
 * @param {string} rawUrl
 * @returns {{ provider: string, label: string, videoId: string, sourceUrl: string, playerUrl: string, thumbnailUrl: string } | null}
 */
export function resolveVideoEmbed(rawUrl) {
  const source = String(rawUrl || "").trim();
  if (!source) return null;

  const parsed = parseLooseUrl(source);
  if (!parsed) return null;

  for (const provider of EMBED_PROVIDERS) {
    const ids = provider.match(parsed);
    if (!ids) continue;
    return {
      provider: provider.id,
      label: provider.label,
      videoId: ids.videoId,
      sourceUrl: source,
      playerUrl: provider.toPlayerUrl(ids),
      thumbnailUrl: provider.toThumbnailUrl(ids) || "",
    };
  }

  return null;
}

/**
 * True quando a URL aponta para um vídeo incorporável conhecido. Usado pelo
 * asset resolver para NÃO tentar baixar o HTML da página como imagem.
 *
 * @param {string} rawUrl
 * @returns {boolean}
 */
export function isEmbeddableVideoUrl(rawUrl) {
  return resolveVideoEmbed(rawUrl) !== null;
}

function escapeHtml(text) {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/\s+/g, " ");
}

/**
 * HTML do cartão-poster que chega ao slide.
 *
 * Não contém `<iframe>`: quem decide carregar o player é o viewer
 * (`SlideVideoEmbed`), no clique. Manter o iframe fora do HTML salvo tem dois
 * efeitos práticos — nada é pedido ao YouTube durante a renderização do slide, e
 * decks exportados/offline continuam mostrando só o link (o embed é por
 * definição conteúdo externo, não dá para embutir bytes dele no pacote).
 *
 * Os `data-*` carregam o que o componente precisa; `sanitizeCompiledHtml` mantém
 * `data-*` em `div` graças a allow-list de atributos em `markdown-compiler.js`.
 *
 * @param {NonNullable<ReturnType<typeof resolveVideoEmbed>>} embed
 * @param {{ caption?: string }} [options]
 * @returns {string}
 */
export function buildVideoEmbedHtml(embed, options = {}) {
  if (!embed?.playerUrl) return "";
  const caption = String(options.caption || "").trim();
  const captionHtml = caption
    ? `\n<p class="md-video-caption">${escapeHtml(caption)}</p>`
    : "";

  return (
    '<div class="md-video md-video-embed"' +
    ' data-embed-provider="' +
    escapeHtml(embed.provider) +
    '"' +
    ' data-embed-label="' +
    escapeHtml(embed.label) +
    '"' +
    ' data-embed-id="' +
    escapeHtml(embed.videoId) +
    '"' +
    ' data-embed-src="' +
    escapeHtml(embed.playerUrl) +
    '"' +
    ' data-embed-thumbnail="' +
    escapeHtml(embed.thumbnailUrl) +
    '"' +
    ' data-embed-url="' +
    escapeHtml(embed.sourceUrl) +
    '"' +
    ">" +
    captionHtml +
    "</div>"
  );
}

export { EMBED_PROVIDERS };
