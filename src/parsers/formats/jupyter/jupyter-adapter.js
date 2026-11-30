import path from "node:path";

import { defineParserAdapter } from "../../parser-adapter.js";
import { markdownAdapter } from "../markdown/markdown-adapter.js";
import { isLocalMediaRef } from "../shared/media-manifest.js";
import { collectNotebookOutputBlocks } from "./notebook-outputs.js";

const NOTEBOOK_MIME_TYPES = new Set([
  "application/x-ipynb+json",
  "application/vnd.jupyter",
]);

/**
 * Converts raw Jupyter cell source into a normalized UTF-8 string.
 * @param {string|string[]|unknown} source Raw `cell.source` payload from notebook JSON.
 * @returns {string} Joined source text with CRLF collapsed to LF.
 */
function parseNotebookSource(source) {
  if (Array.isArray(source)) {
    return source.join("").replace(/\r\n/g, "\n");
  }

  return String(source || "").replace(/\r\n/g, "\n");
}

/**
 * Flattens notebook output payloads that may arrive as arrays or scalars.
 * @param {string|string[]|unknown} raw Raw entry from `output.data[mimeType]`.
 * @returns {string} Joined payload string or empty string for nullish input.
 */
function normalizeNotebookOutputData(raw) {
  if (Array.isArray(raw)) return raw.join("");
  return String(raw || "");
}

/**
 * Normalizes image output payloads so downstream code can build `data:` URLs.
 * @param {string} mimeType Image MIME type from notebook output data.
 * @param {string|string[]|unknown} rawData Raw payload for that MIME type.
 * @returns {string} Base64-ready payload with whitespace removed, or empty string when payload is missing.
 */
function normalizeNotebookImageBase64(mimeType, rawData) {
  const payload = normalizeNotebookOutputData(rawData).trim();
  if (!payload) return "";

  // Output cujos bytes ficaram no navegador: o frontend trocou o base64 pela
  // referência local. Não é base64 e não pode ser mexido.
  if (isLocalMediaRef(payload)) return payload;

  if (mimeType === "image/svg+xml") {
    const looksLikeBase64 =
      /^[A-Za-z0-9+/=\s]+$/.test(payload) && !payload.includes("<svg");
    return looksLikeBase64
      ? payload.replace(/\s+/g, "")
      : Buffer.from(payload, "utf8").toString("base64");
  }

  return payload.replace(/\s+/g, "");
}

/**
 * Maps notebook image MIME types to file extensions used for generated asset names.
 * @param {string} mimeType Image MIME type.
 * @returns {string} Extension without leading dot. Unknown MIME types fall back to `img`.
 */
function extensionFromMimeType(mimeType) {
  if (mimeType === "image/png") return "png";
  if (mimeType === "image/jpeg") return "jpg";
  if (mimeType === "image/svg+xml") return "svg";
  return "img";
}

/**
 * Normalizes notebook language metadata into a code-fence language token.
 * @param {unknown} rawLanguage Notebook language metadata value.
 * @returns {string} Lowercase language token such as `python`, `javascript`, or empty string.
 */
function normalizeLanguageName(rawLanguage) {
  const raw = String(rawLanguage || "")
    .trim()
    .toLowerCase();
  if (!raw) return "";

  const compact = raw
    .replace(/^language-/, "")
    .replace(/^\./, "")
    .replace(/[^a-z0-9#+-]/g, "");

  if (!compact) return "";
  if (
    compact.includes("python") ||
    compact === "py" ||
    compact.startsWith("python")
  )
    return "python";
  if (
    compact.includes("javascript") ||
    compact === "js" ||
    compact.startsWith("node")
  )
    return "javascript";
  if (compact.includes("typescript") || compact === "ts") return "typescript";
  if (compact.includes("bash") || compact === "sh" || compact.includes("shell"))
    return "bash";
  return compact;
}

/**
 * Detects the notebook programming language from standard Jupyter metadata fields.
 * @param {{ metadata?: Record<string, unknown> }|undefined|null} notebook Parsed notebook JSON object.
 * @returns {string} Normalized language token, or empty string when no supported hint exists.
 */
function detectNotebookLanguage(notebook) {
  const candidates = [
    notebook?.metadata?.language_info?.name,
    notebook?.metadata?.kernelspec?.language,
    notebook?.metadata?.language_info?.pygments_lexer,
    notebook?.metadata?.language_info?.file_extension,
  ];

  for (const candidate of candidates) {
    const normalized = normalizeLanguageName(candidate);
    if (normalized) return normalized;
  }

  return "";
}

/**
 * Derives notebook title from uploaded filename.
 * @param {{ originalName?: string }|undefined|null} file Builder file descriptor.
 * @returns {string} Filename without extension, or `Notebook` fallback.
 */
function deriveNotebookTitle(file) {
  const originalName = String(file?.originalName || "Notebook").trim();
  return (
    path.basename(originalName, path.extname(originalName)).trim() || "Notebook"
  );
}

/**
 * Uses first markdown heading as presentation title when available.
 * @param {string|unknown} markdownContent Canonical markdown generated from notebook cells.
 * @param {string} fallbackTitle Title to use when no heading exists.
 * @returns {string} First heading text or provided fallback title.
 */
function deriveTitleFromMarkdown(markdownContent, fallbackTitle) {
  const lines = String(markdownContent || "").split("\n");
  const heading = lines.find((line) =>
    /^#{1,6}\s+/.test(String(line || "").trim()),
  );
  if (heading) {
    return heading.replace(/^#{1,6}\s+/, "").trim() || fallbackTitle;
  }

  return fallbackTitle;
}

/**
 * Converts notebook title into a filesystem-safe base name for generated assets.
 * @param {unknown} baseTitle Notebook title or filename stem.
 * @returns {string} ASCII-safe slug used as output filename prefix.
 */
function sanitizeNotebookOutputFilename(baseTitle) {
  return (
    String(baseTitle || "notebook")
      .trim()
      .replace(/\s+/g, "-")
      .replace(/[^a-zA-Z0-9._-]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-+|-+$/g, "") || "notebook"
  );
}

/**
 * Builds canonical markdown for one code cell, including optional inline outputs.
 *
 * Não gera título sintético: o título do slide vem do texto que o autor escreveu
 * (a célula markdown absorvida). Um `## Codigo N` inventado só poluía o roadmap.
 *
 * @param {{ language?: string, codeContent?: string, outputMarkdownBlocks?: string[] }} options Code-cell render inputs.
 * @returns {string} Markdown block containing the fenced code and any inline outputs.
 */
function buildCodeCellBlock({ language, codeContent, outputMarkdownBlocks }) {
  const sections = [];
  const code = String(codeContent || "").trim();

  if (code) {
    sections.push(["```" + (language || "text"), code, "```"].join("\n"));
  }

  sections.push(...(outputMarkdownBlocks || []));
  return sections.join("\n\n");
}

/**
 * Tira o H1 do primeiro bloco quando ele é o título do deck: a capa já mostra
 * esse título, então repeti-lo no primeiro slide era duplicação.
 *
 * @param {string} markdown Markdown canônico completo.
 * @param {string} title Título derivado do caderno (antes do corte).
 * @returns {string} Markdown sem o H1 da capa.
 */
function stripCoverHeading(markdown, title) {
  const separator = "\n\n---\n\n";
  const separatorIndex = markdown.indexOf(separator);
  const firstBlock =
    separatorIndex === -1 ? markdown : markdown.slice(0, separatorIndex);
  const rest = separatorIndex === -1 ? "" : markdown.slice(separatorIndex);

  const lines = firstBlock.split("\n");
  const headingIndex = lines.findIndex((line) => /^#\s+\S/.test(line.trim()));
  if (headingIndex === -1) return markdown;

  const headingText = lines[headingIndex].trim().replace(/^#\s+/, "").trim();
  if (!title || headingText !== title) return markdown;

  lines.splice(headingIndex, 1);
  while (lines.length > 0 && !lines[0].trim()) lines.shift();

  return `${lines.join("\n")}${rest}`;
}

/**
 * Finds asset references declared inside markdown directives such as `:::table`.
 * @param {string|unknown} markdown Canonical markdown source.
 * @returns {string[]} Unique referenced asset names found in directive headers or bodies.
 */
function collectDirectiveSourceRefs(markdown) {
  const refs = new Set();
  const source = String(markdown || "");
  const directivePattern = /:::(table|video)\b([\s\S]*?):::/gi;
  let match;

  while ((match = directivePattern.exec(source)) !== null) {
    const block = String(match[0] || "");
    const headerLine = block.split("\n")[0] || "";
    const headerSource = headerLine.match(
      /\b(?:source|src|arquivo|file|csv)\s*=\s*([^\s]+)/i,
    )?.[1];
    if (headerSource) {
      refs.add(
        String(headerSource)
          .trim()
          .replace(/^['"]+|['"]+$/g, ""),
      );
    }

    for (const sourceMatch of block.matchAll(
      /(?:^|\n)\s*(?:source|src|arquivo|file|csv)\s*:\s*([^\n]+)/gi,
    )) {
      const ref = String(sourceMatch[1] || "")
        .trim()
        .replace(/^['"]+|['"]+$/g, "");
      if (ref) refs.add(ref);
    }
  }

  return Array.from(refs);
}

/**
 * Removes duplicate asset descriptors while preserving first occurrence order.
 * @param {Array<{ name?: string, resolvedUrl?: string }>} [assets=[]] Asset descriptors from generated, directive, and markdown sources.
 * @returns {Array<{ name?: string, resolvedUrl?: string }>} Deduplicated asset list.
 */
function dedupeAssets(assets = []) {
  const seen = new Set();
  const deduped = [];

  for (const asset of Array.isArray(assets) ? assets : []) {
    const key = `${String(asset?.name || "").trim()}::${String(asset?.resolvedUrl || "").trim()}`;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    deduped.push(asset);
  }

  return deduped;
}

/**
 * Converts notebook JSON into canonical markdown plus generated embedded assets.
 * @param {string|unknown} rawContent Raw notebook JSON string.
 * @param {{ originalName?: string }} file Builder file descriptor.
 * @param {{ inlineNotebookOutputs?: boolean }|undefined} parseSettings Parse settings received by builder.
 * @returns {{ markdownContent: string, generatedAssets: Array<{ name: string, origin: string, status: string, resolvedUrl: string, mimeType: string }> }} Canonical markdown and generated image assets.
 */
function parseNotebookToMarkdown(rawContent, file, parseSettings) {
  const notebook = JSON.parse(String(rawContent || "{}"));
  const cells = Array.isArray(notebook?.cells) ? notebook.cells : [];
  const baseTitle = deriveNotebookTitle(file);
  const safeOutputBase = sanitizeNotebookOutputFilename(baseTitle);
  const notebookLanguage = detectNotebookLanguage(notebook);
  const inlineNotebookOutputs = parseSettings?.inlineNotebookOutputs !== false;
  // Uma aula costuma alternar texto e código: sem isto cada passo gera DOIS
  // slides (um só de texto e outro só de código). Com a aglutinação, a última
  // célula de texto antes de um código vira o título/corpo do slide do código.
  const mergeTextWithCode = parseSettings?.mergeNotebookTextWithCode !== false;
  const markdownBlocks = [];
  const generatedAssets = [];
  let pendingMarkdown = null;

  const flushPendingMarkdown = () => {
    if (pendingMarkdown) markdownBlocks.push(pendingMarkdown);
    pendingMarkdown = null;
  };

  cells.forEach((cell, cellIndex) => {
    const cellType = String(cell?.cell_type || "").toLowerCase();
    const cellContent = parseNotebookSource(cell?.source).trim();

    if (cellType === "markdown") {
      // Célula vazia não quebra a aglutinação (`texto`, vazia, `codigo` segue
      // junto); célula de texto anterior à última fecha o próprio slide.
      if (!cellContent) return;
      if (!mergeTextWithCode) {
        markdownBlocks.push(cellContent);
        return;
      }
      flushPendingMarkdown();
      pendingMarkdown = cellContent;
      return;
    }

    if (cellType !== "code") return;

    const outputMarkdownBlocks = [];
    if (inlineNotebookOutputs) {
      collectNotebookOutputBlocks(cell).forEach((block) => {
        if (block.kind !== "image") {
          if (block.markdown) outputMarkdownBlocks.push(block.markdown);
          return;
        }

        const mimeType = block.mimeType;
        const payload = normalizeNotebookImageBase64(mimeType, block.payload);
        if (!payload) return;

        const localOnly = isLocalMediaRef(payload) || undefined;
        const filename = `${safeOutputBase}-cell-${cellIndex + 1}-output-${block.outputIndex + 1}.${extensionFromMimeType(mimeType)}`;

        generatedAssets.push({
          name: filename,
          origin: "embedded",
          // Sem bytes no servidor: a referência local já está pronta e não pode
          // virar `/api/assets/…` na resolução.
          status: localOnly ? "resolved" : "generated",
          resolvedUrl: localOnly
            ? payload
            : `data:${mimeType};base64,${payload}`,
          localOnly: localOnly || undefined,
          mimeType,
        });

        outputMarkdownBlocks.push(
          `![Saida de imagem da celula ${cellIndex + 1}](${filename})`,
        );
      });
    }

    const mergedMarkdown = mergeTextWithCode ? pendingMarkdown || "" : "";
    pendingMarkdown = null;

    if (!cellContent && outputMarkdownBlocks.length === 0 && !mergedMarkdown) {
      return;
    }

    const codeBlock = buildCodeCellBlock({
      language: notebookLanguage,
      codeContent: cellContent,
      outputMarkdownBlocks,
    });

    markdownBlocks.push(
      mergedMarkdown ? `${mergedMarkdown}\n\n${codeBlock}` : codeBlock,
    );
  });

  // Texto no fim do notebook, sem código depois, continua sendo o próprio slide.
  flushPendingMarkdown();

  const fullMarkdown = markdownBlocks.join("\n\n---\n\n").trim();
  const notebookTitle = deriveTitleFromMarkdown(fullMarkdown, baseTitle);

  return {
    markdownContent: stripCoverHeading(fullMarkdown, notebookTitle),
    generatedAssets,
    notebookTitle,
  };
}

export const jupyterAdapterTestUtils = Object.freeze({
  parseNotebookSource,
  normalizeNotebookOutputData,
  normalizeNotebookImageBase64,
  extensionFromMimeType,
  normalizeLanguageName,
  detectNotebookLanguage,
  deriveNotebookTitle,
  deriveTitleFromMarkdown,
  sanitizeNotebookOutputFilename,
  buildCodeCellBlock,
  collectDirectiveSourceRefs,
  dedupeAssets,
  parseNotebookToMarkdown,
});

export const jupyterAdapter = defineParserAdapter({
  parserType: "jupyter",

  /**
   * Detects whether uploaded file should be handled by Jupyter adapter.
   * @param {{ file: { extension?: string, mimeType?: string } }} params Adapter probe input.
   * @returns {Promise<boolean>} `true` for `.ipynb` files or supported notebook MIME types.
   */
  async probe({ file }) {
    return (
      file.extension === "ipynb" ||
      NOTEBOOK_MIME_TYPES.has(
        String(file.mimeType || "")
          .split(";")[0]
          .trim()
          .toLowerCase(),
      )
    );
  },

  /**
   * Decodes uploaded notebook bytes into raw JSON text.
   * @param {{ buffer?: Buffer }} params Adapter ingestion input.
   * @returns {Promise<{ rawContent: string }>} UTF-8 notebook JSON string without BOM.
   */
  async ingest({ buffer }) {
    return {
      rawContent: Buffer.from(buffer || Buffer.alloc(0))
        .toString("utf8")
        .replace(/^\uFEFF/, ""),
    };
  },

  /**
   * Converts notebook JSON into canonical markdown and delegates parsing to markdown adapter.
   * @param {{ ingestion: { rawContent: string }, file: { originalName?: string }, parseSettings?: { inlineNotebookOutputs?: boolean } }} params Adapter parse input.
   * @returns {Promise<{ markdownContent: string, markdownParsed: unknown, generatedAssets: Array<object> }>} Markdown intermediate form, delegated markdown parse result, and generated image assets.
   */
  async parse({ ingestion, file, parseSettings }) {
    const parsedNotebook = parseNotebookToMarkdown(
      ingestion.rawContent,
      file,
      parseSettings,
    );
    const markdownParsed = await markdownAdapter.parse({
      ingestion: {
        rawContent: parsedNotebook.markdownContent,
      },
    });

    return {
      markdownContent: parsedNotebook.markdownContent,
      markdownParsed,
      generatedAssets: parsedNotebook.generatedAssets,
      // Título calculado ANTES de o H1 da capa sair do markdown.
      notebookTitle: parsedNotebook.notebookTitle,
    };
  },

  /**
   * Normalizes delegated markdown output while preserving notebook-derived title.
   * @param {{ parsed: { markdownContent: string, markdownParsed: unknown, notebookTitle?: string }, file: object, tikzRenderer?: object, parseSettings?: object }} params Adapter normalize input.
   * @returns {Promise<object>} Normalized markdown builder result with notebook title override.
   */
  async normalize({ parsed, file, tikzRenderer, parseSettings }) {
    const notebookTitle =
      parsed.notebookTitle ||
      deriveTitleFromMarkdown(
        parsed.markdownContent,
        deriveNotebookTitle(file),
      );
    const delegatedFile = {
      ...file,
      originalName: `${notebookTitle}.md`,
      extension: "md",
      mimeType: "text/markdown",
    };

    const normalized = await markdownAdapter.normalize({
      parsed: parsed.markdownParsed,
      file: delegatedFile,
      tikzRenderer,
      parseSettings,
    });

    return {
      ...normalized,
      title: notebookTitle,
    };
  },

  /**
   * Merges generated image assets, directive references, and markdown-linked assets.
   * @param {{ parsed: { markdownContent: string, markdownParsed: unknown, generatedAssets?: Array<object> }, file?: { fileId?: string } }} params Adapter asset collection input.
   * @returns {Promise<Array<object>>} Deduplicated asset descriptors with source file IDs applied to generated assets.
   */
  async collectAssets({ parsed, file }) {
    const markdownAssets = await markdownAdapter.collectAssets({
      parsed: parsed.markdownParsed,
    });
    const directiveAssets = collectDirectiveSourceRefs(
      parsed.markdownContent,
    ).map((name) => ({ name }));
    const generatedAssets = (
      Array.isArray(parsed.generatedAssets) ? parsed.generatedAssets : []
    ).map((asset) => ({
      ...asset,
      sourceFileId: asset.sourceFileId || file?.fileId,
    }));

    // O markdown só cita o NOME do arquivo gerado (`![…](aula-cell-1-output-1.png)`).
    // Sem este filtro o resolvedor tentava abrir esse nome como asset do lote e
    // criava um segundo descritor `missing` com o mesmo nome do asset gerado —
    // ruído no deck e risco de o `missing` vencer a resolução.
    const generatedNames = new Set(
      generatedAssets.map((asset) => String(asset.name || "").trim()),
    );
    const linkedMarkdownAssets = markdownAssets.filter(
      (asset) => !generatedNames.has(String(asset?.name || "").trim()),
    );

    return dedupeAssets([
      ...generatedAssets,
      ...directiveAssets,
      ...linkedMarkdownAssets,
    ]);
  },

  /**
   * Emits warning when notebook contains no supported markdown or code content.
   * @param {{ parsed: { markdownContent?: string }, file: { originalName: string, fileId?: string } }} params Adapter diagnostics input.
   * @returns {Promise<Array<{ severity: string, code: string, message: string, fileId?: string }>>} Empty list for non-empty markdown, otherwise one warning diagnostic.
   */
  async emitDiagnostics({ parsed, file }) {
    if (String(parsed.markdownContent || "").trim()) {
      return [];
    }

    return [
      {
        severity: "warning",
        code: "W_EMPTY_JUPYTER",
        message: `Notebook ${file.originalName} has no supported markdown or code cells.`,
        fileId: file.fileId,
      },
    ];
  },
});
