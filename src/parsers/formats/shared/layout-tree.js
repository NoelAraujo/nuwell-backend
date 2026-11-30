// Construção da árvore de layout: masking, `segment` e `normalizeLayout`.
//
// Extraído de `layout-engine.js` verbatim; usa os splits de `layout-segmentation.js`.

import {
  frameBottom,
  frameRight,
  nodeFrames,
  medianHeight,
} from "./frame-utils.js";
import {
  LAYOUT_TOL_CM,
  chooseAxis,
  colsToGrid,
  mergeGrids,
  nodeSpan,
  splitX,
  splitXRelaxed,
  splitY,
} from "./layout-segmentation.js";

function coveredRowGroups(frame, frames, rowTol) {
  const covered = frames.filter(
    (other) =>
      other !== frame &&
      Math.min(frameBottom(frame), frameBottom(other)) -
        Math.max(frame.y, other.y) >
        0.5 * Math.min(frame.h, other.h),
  );
  const bottoms = [];
  let groups = 0;
  for (const other of covered.sort((a, b) => a.y - b.y)) {
    if (!groups || other.y > bottoms[bottoms.length - 1] + rowTol) {
      groups += 1;
      bottoms.push(frameBottom(other));
    } else {
      bottoms[bottoms.length - 1] = Math.max(
        bottoms[bottoms.length - 1],
        frameBottom(other),
      );
    }
  }
  return groups;
}

/** Frames que atravessam >= 2 faixas de outros (foto alta, banner). */
export function crossLayoutFrames(frames, tol) {
  const medianH = medianHeight(frames);
  if (medianH <= 0) return [];
  const rowTol = Math.max(tol, Math.min(0.6, 0.5 * medianH));
  return frames.filter(
    (frame) =>
      frame.h >= 1.6 * medianH && coveredRowGroups(frame, frames, rowTol) >= 2,
  );
}

function regrid(node, tol) {
  const frames = nodeFrames(node);
  if (!frames.length) return [[]];
  const rows = splitY(frames, tol) || [frames];
  return rows.map((row) => {
    const cols = splitX(row, tol) || [row];
    return cols
      .map((group) => [...group])
      .sort(
        (a, b) =>
          Math.min(...a.map((f) => f.x)) - Math.min(...b.map((f) => f.x)),
      );
  });
}

function addSideColumn(node, sideFrames, side, tol) {
  let bands;
  if (node.kind === "grid") bands = node.bands;
  else if (
    (node.kind === "rows" || node.kind === "cols") &&
    node.children.length === 1
  ) {
    return addSideColumn(node.children[0], sideFrames, side, tol);
  } else {
    bands = regrid(node, tol);
  }

  const ncols = bands.reduce((max, band) => Math.max(max, band.length), 0);
  // Garante que todas as faixas tenham ncols células antes de adicionar a coluna lateral
  const normalized = bands.map((band) => {
    const row = [...band];
    while (row.length < ncols) row.push([]);
    return row;
  });

  const flatSideFrames = Array.isArray(sideFrames)
    ? sideFrames.flat(Infinity)
    : [sideFrames];

  const newBands = normalized.map((row, index) => {
    const cell = index === 0 ? flatSideFrames : [];
    return side === "left" ? [cell, ...row] : [...row, cell];
  });

  return { kind: "grid", bands: newBands, children: [], frames: [] };
}

function insertMasked(node, masked, tol) {
  if (!masked.length) return node;
  const [left0, right0] = nodeSpan(node);
  const left = masked.filter((f) => frameRight(f) <= left0 + tol);
  const right = masked.filter((f) => f.x >= right0 - tol);
  const rest = masked.filter((f) => !left.includes(f) && !right.includes(f));
  const minY = Math.min(...nodeFrames(node).map((f) => f.y));
  const above = rest.filter((f) => frameBottom(f) <= minY + tol * 4);
  const below = rest.filter((f) => !above.includes(f));

  let result = node;
  if (left.length) result = addSideColumn(result, left, "left", tol);
  if (right.length) result = addSideColumn(result, right, "right", tol);
  if (above.length) {
    result = {
      kind: "rows",
      axisReason: "mask acima",
      children: [{ kind: "leaf", frames: above, children: [] }, result],
      frames: [],
    };
  }
  if (below.length) {
    result = {
      kind: "rows",
      axisReason: "mask abaixo",
      children: [result, { kind: "leaf", frames: below, children: [] }],
      frames: [],
    };
  }
  return result;
}

export function segment(
  frames,
  tol = LAYOUT_TOL_CM,
  depth = 0,
  maskCross = true,
) {
  if (frames.length <= 1) {
    return { kind: "leaf", frames: [...frames], children: [] };
  }
  if (maskCross && depth === 0 && frames.length > 2) {
    const masked = crossLayoutFrames(frames, tol);
    if (masked.length) {
      const rest = frames.filter((f) => !masked.includes(f));
      if (rest.length >= 2) {
        return insertMasked(segment(rest, tol, depth, maskCross), masked, tol);
      }
    }
  }

  const { axis, reason } = chooseAxis(frames, tol);
  if (depth > 12) {
    return {
      kind: "leaf",
      frames: [...frames].sort((a, b) => a.y - b.y || a.x - b.x),
      children: [],
    };
  }

  if (axis === "x") {
    const groups = splitX(frames, tol) || splitXRelaxed(frames, tol);
    if (groups) {
      return {
        kind: "cols",
        axisReason: reason,
        children: groups.map((group) =>
          segment(group, tol, depth + 1, maskCross),
        ),
        frames: [],
      };
    }
  }
  if (axis === "y") {
    const groups = splitY(frames, tol);
    if (groups) {
      return mergeGrids(
        {
          kind: "rows",
          axisReason: reason,
          children: groups.map((group) =>
            segment(group, tol, depth + 1, maskCross),
          ),
          frames: [],
        },
        tol,
      );
    }
  }

  const other = axis === "x" ? "y" : "x";
  const otherGroups =
    other === "y"
      ? splitY(frames, tol)
      : splitX(frames, tol) || splitXRelaxed(frames, tol);
  if (otherGroups) {
    const node = {
      kind: other === "y" ? "rows" : "cols",
      axisReason: `fallback ${other}`,
      children: otherGroups.map((group) =>
        segment(group, tol, depth + 1, maskCross),
      ),
      frames: [],
    };
    return other === "y" ? mergeGrids(node) : node;
  }

  return {
    kind: "leaf",
    frames: [...frames].sort((a, b) => a.y - b.y || a.x - b.x),
    children: [],
  };
}

export function normalizeLayout(node, tol = LAYOUT_TOL_CM) {
  if (node.kind === "leaf" || node.kind === "grid") return node;
  node.children = node.children.map((child) => normalizeLayout(child, tol));
  if (node.kind === "rows") node = mergeGrids(node, tol);
  node = colsToGrid(node, tol);
  if (node.kind === "cols") {
    node.children = node.children.map((child) => colsToGrid(child, tol));
  }
  return node;
}
