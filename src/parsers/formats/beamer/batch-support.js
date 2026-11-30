import path from "node:path";

function normalizeBatchFileName(value) {
  return String(value || "")
    .replace(/\\/g, "/")
    .trim();
}

function ensureExtension(value, extension) {
  const normalized = normalizeBatchFileName(value);
  if (!normalized) return "";

  const expectedExtension = String(extension || "").startsWith(".")
    ? String(extension || "")
    : `.${String(extension || "").replace(/^\.+/, "")}`;

  return path.posix.extname(normalized)
    ? normalized
    : `${normalized}${expectedExtension}`;
}

function buildBeamerBatchFileLookup(batchFiles = []) {
  const byId = new Map();
  const byExact = new Map();
  const byBasename = new Map();

  for (const file of Array.isArray(batchFiles) ? batchFiles : []) {
    if (!file?.fileId) continue;

    const normalizedName = normalizeBatchFileName(file.originalName);
    if (!normalizedName) continue;

    byId.set(file.fileId, file);

    const exactKey = normalizedName.toLowerCase();
    const basenameKey = path.posix.basename(normalizedName).toLowerCase();

    if (!byExact.has(exactKey)) byExact.set(exactKey, file);
    if (!byBasename.has(basenameKey)) byBasename.set(basenameKey, file);
  }

  return { byId, byExact, byBasename };
}

function findBeamerBatchFile(lookup, requestedName, extension) {
  const normalizedName = ensureExtension(requestedName, extension);
  if (!normalizedName) return null;

  const exactKey = normalizedName.toLowerCase();
  const basenameKey = path.posix.basename(normalizedName).toLowerCase();

  return (
    lookup?.byExact?.get(exactKey) ||
    lookup?.byBasename?.get(basenameKey) ||
    null
  );
}

function extractBeamerInputTargets(sourceText) {
  const refs = new Set();
  const source = String(sourceText || "");
  const inputRegex = /\\(?:input|include)\{([^}]+)\}/g;
  let match;

  while ((match = inputRegex.exec(source)) !== null) {
    const target = String(match[1] || "").trim();
    if (target) refs.add(target);
  }

  return Array.from(refs);
}

function extractBeamerBibliographyTargets(sourceText) {
  const refs = new Set();
  const source = String(sourceText || "");
  const bibliographyRegex = /\\bibliography\{([^}]+)\}/g;
  const addBibResourceRegex = /\\addbibresource(?:\[[^\]]*\])?\{([^}]+)\}/g;
  let match;

  while ((match = bibliographyRegex.exec(source)) !== null) {
    String(match[1] || "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean)
      .forEach((value) => refs.add(value));
  }

  while ((match = addBibResourceRegex.exec(source)) !== null) {
    const target = String(match[1] || "").trim();
    if (target) refs.add(target);
  }

  return Array.from(refs);
}

async function collectBeamerSupportFiles({
  sourceText,
  lookup,
  readTextByFileId,
  textCache = new Map(),
}) {
  const inputFiles = new Map();
  const bibliographyFiles = new Map();
  const visitedInputFiles = new Set();

  async function loadText(fileId) {
    if (textCache.has(fileId)) {
      return textCache.get(fileId);
    }

    const rawText = await readTextByFileId(fileId);
    const normalizedText = String(rawText || "")
      .replace(/\r\n/g, "\n")
      .replace(/^\uFEFF/, "");

    textCache.set(fileId, normalizedText);
    return normalizedText;
  }

  async function visit(text) {
    for (const target of extractBeamerInputTargets(text)) {
      const file = findBeamerBatchFile(lookup, target, ".tex");
      if (!file?.fileId) continue;

      inputFiles.set(file.fileId, file);
      if (visitedInputFiles.has(file.fileId)) continue;

      visitedInputFiles.add(file.fileId);
      const childText = await loadText(file.fileId);
      if (childText) {
        await visit(childText);
      }
    }

    for (const target of extractBeamerBibliographyTargets(text)) {
      const file = findBeamerBatchFile(lookup, target, ".bib");
      if (!file?.fileId) continue;
      bibliographyFiles.set(file.fileId, file);
    }
  }

  await visit(String(sourceText || ""));

  return {
    inputFiles: Array.from(inputFiles.values()),
    bibliographyFiles: Array.from(bibliographyFiles.values()),
    textCache,
  };
}

export {
  buildBeamerBatchFileLookup,
  collectBeamerSupportFiles,
  extractBeamerBibliographyTargets,
  extractBeamerInputTargets,
  findBeamerBatchFile,
  normalizeBatchFileName,
};
