// Pure XML tree utilities — no external dependencies.

function asArray(value) {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

function localName(name) {
  if (!name) return "";
  const text = String(name);
  const idx = text.indexOf(":");
  return idx >= 0 ? text.slice(idx + 1) : text;
}

function getChildren(node, childLocalName) {
  if (!node || typeof node !== "object") return [];
  const out = [];
  Object.entries(node).forEach(([key, value]) => {
    if (localName(key) === childLocalName) {
      out.push(...asArray(value));
    }
  });
  return out;
}

function getFirstChild(node, childLocalName) {
  const children = getChildren(node, childLocalName);
  return children.length ? children[0] : null;
}

function getDescendantsByLocalName(node, wantedLocalName) {
  if (!node || typeof node !== "object") return [];
  const wanted = String(wantedLocalName || "").trim();
  if (!wanted) return [];

  const out = [];
  const walk = (current) => {
    if (!current || typeof current !== "object") return;
    Object.entries(current).forEach(([key, value]) => {
      if (String(key).startsWith("@_") || key === "__key") return;
      const entries = asArray(value);
      entries.forEach((entry) => {
        if (!entry || typeof entry !== "object") return;
        if (localName(key) === wanted) {
          out.push(entry);
        }
        walk(entry);
      });
    });
  };

  walk(node);
  return out;
}

function findNodeByLocalName(node, wantedLocalName) {
  if (!node || typeof node !== "object") return null;
  for (const [key, value] of Object.entries(node)) {
    if (localName(key) === wantedLocalName) {
      return value;
    }
  }
  return null;
}

function flattenText(node) {
  if (node === undefined || node === null) return "";
  if (typeof node === "string") return node;
  if (typeof node !== "object") return "";

  let out = "";
  for (const [key, value] of Object.entries(node)) {
    const lk = localName(key);
    if (lk === "t") {
      asArray(value).forEach((part) => {
        if (typeof part === "string") out += part;
        else out += flattenText(part);
      });
      continue;
    }

    if (lk === "br") {
      out += "\n";
      continue;
    }

    if (typeof value === "object") {
      out += flattenText(value);
    }
  }

  return out;
}

function getNodeAttribute(node, attributeLocalName) {
  if (!node || typeof node !== "object") return "";
  const wanted = String(attributeLocalName || "").trim();
  if (!wanted) return "";

  for (const [key, value] of Object.entries(node)) {
    if (!String(key).startsWith("@_")) continue;
    const rawAttrName = String(key).slice(2);
    if (localName(rawAttrName) !== wanted) continue;
    return String(value || "");
  }

  return "";
}

function getAttributeLocal(node, attributeLocalName) {
  if (!node || typeof node !== "object") return "";
  const wanted = String(attributeLocalName || "").trim();
  if (!wanted) return "";

  for (const [key, value] of Object.entries(node)) {
    if (!String(key).startsWith("@_")) continue;
    const rawAttr = String(key).slice(2);
    if (localName(rawAttr) !== wanted) continue;
    return String(value || "").trim();
  }

  return "";
}

export {
  asArray,
  localName,
  getChildren,
  getFirstChild,
  getDescendantsByLocalName,
  findNodeByLocalName,
  flattenText,
  getNodeAttribute,
  getAttributeLocal,
};
