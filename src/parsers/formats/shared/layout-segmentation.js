// Segmentação geométrica compartilhada (splits por eixo e clustering de colunas).
//
// Extraído de `layout-engine.js` verbatim; consumido por `layout-tree.js`.

import { frameBottom, frameRight, nodeFrames } from "./frame-utils.js";

export const LAYOUT_TOL_CM = 0.25;
const MIN_BANDS_FOR_GRID = 3;
const MIN_SPLITTABLE = 2;

// ────────────────────────────────────────────────────────────── segmentação

function splitGroups(frames, lead, trail, tol) {
  if (frames.length < 2) return null;
  const ordered = [...frames].sort((a, b) => lead(a) - lead(b));
  const groups = [];
  let current = [ordered[0]];
  let edge = trail(ordered[0]);
  for (const frame of ordered.slice(1)) {
    if (lead(frame) >= edge - tol) {
      groups.push(current);
      current = [frame];
      edge = trail(frame);
    } else {
      current.push(frame);
      edge = Math.max(edge, trail(frame));
    }
  }
  groups.push(current);
  return groups.length > 1 ? groups : null;
}

const splitX = (frames, tol) =>
  splitGroups(frames, (f) => f.x, frameRight, tol);
const splitY = (frames, tol) =>
  splitGroups(frames, (f) => f.y, frameBottom, tol);

function splittableVertically(group, tol) {
  return splitX(group, tol) !== null;
}
function verticallyCoherent(group, tol) {
  return splitY(group, tol) === null;
}

function splitXRelaxed(frames, tol = LAYOUT_TOL_CM, maxOverlapRatio = 0.35) {
  if (frames.length < 2) return null;
  // Ordena por centro X
  const ordered = [...frames].sort((a, b) => a.x + a.w / 2 - (b.x + b.w / 2));
  const groups = [];
  let current = [ordered[0]];

  for (let i = 1; i < ordered.length; i++) {
    const frame = ordered[i];
    const groupRight = Math.max(...current.map(frameRight));
    const groupMinW = Math.min(...current.map((f) => f.w));
    const avgCenter =
      current.reduce((sum, f) => sum + f.x + f.w / 2, 0) / current.length;
    const frameCenter = frame.x + frame.w / 2;
    const overlap = groupRight - frame.x;
    const minW = Math.min(groupMinW, frame.w);

    // Se não há sobreposição, ou a sobreposição é pequena (< 35% da largura)
    // e os centros estão suficientemente separados (> 40% da largura)
    if (
      overlap <= tol ||
      (overlap / minW <= maxOverlapRatio &&
        frameCenter - avgCenter >= 0.4 * minW)
    ) {
      groups.push(current);
      current = [frame];
    } else {
      current.push(frame);
    }
  }
  groups.push(current);
  return groups.length > 1 ? groups : null;
}

function chooseAxis(frames, tol) {
  const hgroups = splitY(frames, tol);
  const vgroups = splitX(frames, tol);

  if (hgroups) {
    const bands = hgroups.length;
    const splittable = hgroups.filter((g) =>
      splittableVertically(g, tol),
    ).length;
    if (bands >= MIN_BANDS_FOR_GRID && splittable >= MIN_SPLITTABLE) {
      return { axis: "y", reason: `grid-de-linhas (${bands} faixas)` };
    }
    if (!vgroups) {
      const relaxedCols = splitXRelaxed(frames, tol);
      if (relaxedCols && relaxedCols.length > bands) {
        return {
          axis: "x",
          reason: `colunas-relaxadas (${relaxedCols.length})`,
        };
      }
      return { axis: "y", reason: "só horizontal disponível" };
    }
    const incoherent = vgroups.filter((g) => !verticallyCoherent(g, tol));
    if (incoherent.length) {
      return {
        axis: "y",
        reason: `banner bloqueia colunas (${incoherent.length})`,
      };
    }
  }
  if (vgroups) return { axis: "x", reason: `colunas (${vgroups.length})` };
  const relaxedCols = splitXRelaxed(frames, tol);
  if (relaxedCols) {
    return { axis: "x", reason: `colunas-relaxadas (${relaxedCols.length})` };
  }
  if (hgroups)
    return { axis: "y", reason: `fallback horizontal (${hgroups.length})` };
  return { axis: "none", reason: "sobrepostos" };
}

function nodeSpan(node) {
  const frames = nodeFrames(node);
  if (!frames.length) return [0, 0];
  return [
    Math.min(...frames.map((f) => f.x)),
    Math.max(...frames.map(frameRight)),
  ];
}

function clusterColumns(nodes) {
  // Encontra os nós ordenados pela quantidade de colunas (para que faixas com 3 ou 4
  // colunas estabeleçam os limites das colunas antes de cabeçalhos que cobrem múltiplas colunas)
  const sorted = [...nodes].sort((a, b) => {
    const aLen = (a.kind === "leaf" ? [a] : a.children || []).length;
    const bLen = (b.kind === "leaf" ? [b] : b.children || []).length;
    return bLen - aLen;
  });

  const clusters = [];
  for (const node of sorted) {
    const children = node.kind === "leaf" ? [node] : node.children || [];
    for (const child of children) {
      const frames = nodeFrames(child);
      if (!frames.length) continue;
      const x1 = Math.min(...frames.map((f) => f.x));
      const x2 = Math.max(...frames.map(frameRight));
      let found = false;
      for (let i = 0; i < clusters.length; i += 1) {
        const [cx1, cx2] = clusters[i];
        const inter = Math.min(x2, cx2) - Math.max(x1, cx1);
        const minW = Math.min(x2 - x1, cx2 - cx1);
        if (inter > 0 && inter / Math.max(1e-9, minW) > 0.6) {
          found = true;
          clusters[i][0] = Math.min(cx1, x1);
          clusters[i][1] = Math.max(cx2, x2);
          break;
        }
      }
      if (!found) {
        clusters.push([x1, x2]);
      }
    }
  }

  // Ordena clusters da esquerda para a direita
  clusters.sort((a, b) => a[0] - b[0]);

  const perBand = [];
  for (const node of nodes) {
    const children = node.kind === "leaf" ? [node] : node.children || [];
    const cells = new Map();
    for (const child of children) {
      const frames = nodeFrames(child);
      if (!frames.length) continue;
      const x1 = Math.min(...frames.map((f) => f.x));
      const x2 = Math.max(...frames.map(frameRight));
      let bestIndex = -1;
      let maxInter = 0;
      for (let i = 0; i < clusters.length; i += 1) {
        if (cells.has(i)) continue; // Uma mesma faixa não coloca 2 colunas no mesmo cluster
        const [cx1, cx2] = clusters[i];
        const inter = Math.min(x2, cx2) - Math.max(x1, cx1);
        if (inter > maxInter) {
          maxInter = inter;
          bestIndex = i;
        }
      }
      if (bestIndex < 0) {
        bestIndex = clusters.length;
        clusters.push([x1, x2]);
      }
      cells.set(bestIndex, [...(cells.get(bestIndex) || []), ...frames]);
    }
    perBand.push(cells);
  }
  const order = clusters
    .map((cluster, index) => [cluster[0], index])
    .sort((a, b) => a[0] - b[0])
    .map(([, index]) => index);
  return { order, perBand };
}

function mergeGrids(node) {
  if (node.kind !== "rows") return node;
  const merged = [];
  let run = [];
  const flush = () => {
    if (run.length >= 2) {
      const { order, perBand } = clusterColumns(run);
      const bands = perBand.map((cells) =>
        order.map((old) => cells.get(old) || []),
      );
      merged.push({ kind: "grid", bands, children: [], frames: [] });
    } else {
      merged.push(...run);
    }
    run = [];
  };
  for (const child of node.children) {
    if (child.kind === "cols") run.push(child);
    else {
      flush();
      merged.push(child);
    }
  }
  flush();
  node.children = merged;
  return node;
}

function colsToGrid(node, tol) {
  if (node.kind !== "cols" || node.children.length < 2) return node;

  const perColumn = node.children.map((child) => {
    const frames = nodeFrames(child);
    if (frames.length <= 1) return [frames];
    return splitY(frames, tol) || [frames];
  });
  if (perColumn.filter((bands) => bands.length >= 2).length < 2) return node;

  const heights = perColumn
    .flatMap((bands) => bands)
    .map(
      (band) =>
        Math.max(...band.map(frameBottom)) - Math.min(...band.map((f) => f.y)),
    );
  const medianH = heights.length
    ? [...heights].sort((a, b) => a - b)[Math.floor(heights.length / 2)]
    : 0;

  const spanning = [];
  const entries = [];
  perColumn.forEach((bands, col) => {
    for (const band of bands) {
      const height =
        Math.max(...band.map(frameBottom)) - Math.min(...band.map((f) => f.y));
      if (medianH > 0 && height > 2 * medianH) spanning.push({ col, band });
      else entries.push({ col, band });
    }
  });
  entries.sort(
    (a, b) =>
      Math.min(...a.band.map((f) => f.y)) - Math.min(...b.band.map((f) => f.y)),
  );

  const rows = [];
  const bounds = [];
  for (const { col, band } of entries) {
    const y1 = Math.min(...band.map((f) => f.y));
    const y2 = Math.max(...band.map(frameBottom));
    let placed = false;
    for (let i = 0; i < bounds.length; i += 1) {
      const [ry1, ry2] = bounds[i];
      if (y1 <= ry2 + tol && y2 >= ry1 - tol) {
        rows[i].set(col, [...(rows[i].get(col) || []), ...band]);
        bounds[i] = [Math.min(ry1, y1), Math.max(ry2, y2)];
        placed = true;
        break;
      }
    }
    if (!placed) {
      rows.push(new Map([[col, [...band]]]));
      bounds.push([y1, y2]);
    }
  }
  for (const { col, band } of [...spanning].sort(
    (a, b) =>
      Math.min(...a.band.map((f) => f.x)) - Math.min(...b.band.map((f) => f.x)),
  )) {
    rows.push(new Map([[col, [...band]]]));
  }

  const width = node.children.length;
  const bands = rows.map((row) =>
    Array.from({ length: width }, (_, col) => row.get(col) || []),
  );
  return { kind: "grid", bands, children: [], frames: [] };
}

export {
  splitX,
  splitY,
  splitXRelaxed,
  chooseAxis,
  nodeSpan,
  mergeGrids,
  colsToGrid,
};
