import path from "path";
import { findNodeByLocalName, getChildren } from "./xml-utils.js";

function normalizeZipPath(inputPath) {
  return String(inputPath || "")
    .replace(/\\/g, "/")
    .replace(/^\//, "");
}

function joinRelTarget(baseFilePath, relTarget) {
  const baseDir = path.posix.dirname(normalizeZipPath(baseFilePath));
  return normalizeZipPath(
    path.posix.normalize(path.posix.join(baseDir, String(relTarget || ""))),
  );
}

function contentTypeFromExtension(assetPath) {
  const ext = path.extname(String(assetPath || "")).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".gif") return "image/gif";
  if (ext === ".webp") return "image/webp";
  if (ext === ".svg") return "image/svg+xml";
  return "application/octet-stream";
}

async function parseXmlFromZip(zip, filePath, parser) {
  const file = zip.file(normalizeZipPath(filePath));
  if (!file) return null;
  const xmlText = await file.async("string");
  return parser.parse(xmlText);
}

async function parseRelationships(zip, relsPath, parser) {
  const relsDoc = await parseXmlFromZip(zip, relsPath, parser);
  if (!relsDoc) return new Map();

  const relationshipsRoot = findNodeByLocalName(relsDoc, "Relationships");
  const relationshipNodes = relationshipsRoot
    ? getChildren(relationshipsRoot, "Relationship")
    : [];

  const relMap = new Map();
  relationshipNodes.forEach((relNode) => {
    const id = String(relNode?.["@_Id"] || "").trim();
    const target = String(relNode?.["@_Target"] || "").trim();
    const type = String(relNode?.["@_Type"] || "").trim();
    if (!id || !target) return;
    relMap.set(id, { target, type });
  });
  return relMap;
}

export {
  normalizeZipPath,
  joinRelTarget,
  contentTypeFromExtension,
  parseXmlFromZip,
  parseRelationships,
};
