/**
 * MaxRects BSSF bin packing for rectangular cutting layouts.
 * Tracks free rectangles so leftover usable offcuts can be reported.
 */

const PART_COLORS = [
  "#c4783a",
  "#4a7c9b",
  "#6b8f71",
  "#9b6b8a",
  "#b08948",
  "#5c7a8a",
  "#8a6b4a",
  "#6a7a9b",
  "#7a8a5c",
  "#a06b5c",
];

/**
 * @typedef {{ id: string, name: string, w: number, h: number, qty: number, color?: string }} PartInput
 * @typedef {{ id: string, name: string, w: number, h: number, x: number, y: number, rotated: boolean, color: string, sheetIndex: number }} PlacedPart
 * @typedef {{ x: number, y: number, w: number, h: number }} FreeRect
 * @typedef {{ index: number, width: number, height: number, parts: PlacedPart[], freeRects: FreeRect[] }} Sheet
 * @typedef {{ sheets: Sheet[], unplaced: PartInput[], utilization: number, usedArea: number, totalSheetArea: number, leftovers: Array<{sheetIndex: number, w: number, h: number, area: number, x: number, y: number}> }} PackResult
 */

/**
 * Expand qty into individual rectangles, largest-first.
 * @param {PartInput[]} parts
 * @param {boolean} allowRotate
 */
function expandParts(parts, allowRotate) {
  /** @type {Array<{id: string, name: string, w: number, h: number, color: string, instance: number}>} */
  const list = [];
  parts.forEach((p, pi) => {
    const color = p.color || PART_COLORS[pi % PART_COLORS.length];
    const qty = Math.max(0, Math.floor(Number(p.qty) || 0));
    for (let i = 0; i < qty; i++) {
      let w = Number(p.w);
      let h = Number(p.h);
      if (!(w > 0 && h > 0)) continue;
      // Normalize so w >= h when rotation allowed (helps sorting); actual orientation chosen at place time
      list.push({
        id: `${p.id || `p${pi}`}-${i}`,
        name: p.name || `Part ${pi + 1}`,
        w,
        h,
        color,
        instance: i + 1,
        allowRotate,
      });
    }
  });
  list.sort((a, b) => b.w * b.h - a.w * a.h || Math.max(b.w, b.h) - Math.max(a.w, a.h));
  return list;
}

/**
 * @param {number} sheetW
 * @param {number} sheetH
 * @returns {FreeRect[]}
 */
function initialFree(sheetW, sheetH) {
  return [{ x: 0, y: 0, w: sheetW, h: sheetH }];
}

/**
 * Find best free rect for a piece (Best Short Side Fit).
 * @param {FreeRect[]} freeRects
 * @param {number} w
 * @param {number} h
 * @param {boolean} allowRotate
 */
function findPosition(freeRects, w, h, allowRotate) {
  let best = null;
  let bestShort = Infinity;
  let bestLong = Infinity;

  for (const fr of freeRects) {
    const orientations = allowRotate && w !== h ? [[w, h, false], [h, w, true]] : [[w, h, false]];
    for (const [pw, ph, rotated] of orientations) {
      if (pw <= fr.w + 1e-9 && ph <= fr.h + 1e-9) {
        const leftoverW = fr.w - pw;
        const leftoverH = fr.h - ph;
        const shortSide = Math.min(leftoverW, leftoverH);
        const longSide = Math.max(leftoverW, leftoverH);
        if (
          shortSide < bestShort - 1e-9 ||
          (Math.abs(shortSide - bestShort) < 1e-9 && longSide < bestLong)
        ) {
          bestShort = shortSide;
          bestLong = longSide;
          best = { x: fr.x, y: fr.y, w: pw, h: ph, rotated };
        }
      }
    }
  }
  return best;
}

/**
 * Split free rectangles after placing a used rect (MaxRects).
 * @param {FreeRect[]} freeRects
 * @param {{x:number,y:number,w:number,h:number}} used
 */
function splitFreeRects(freeRects, used) {
  /** @type {FreeRect[]} */
  const next = [];
  for (const fr of freeRects) {
    if (!rectsOverlap(fr, used)) {
      next.push(fr);
      continue;
    }
    // Left
    if (used.x > fr.x + 1e-9) {
      next.push({ x: fr.x, y: fr.y, w: used.x - fr.x, h: fr.h });
    }
    // Right
    if (used.x + used.w < fr.x + fr.w - 1e-9) {
      next.push({
        x: used.x + used.w,
        y: fr.y,
        w: fr.x + fr.w - (used.x + used.w),
        h: fr.h,
      });
    }
    // Bottom
    if (used.y > fr.y + 1e-9) {
      next.push({ x: fr.x, y: fr.y, w: fr.w, h: used.y - fr.y });
    }
    // Top
    if (used.y + used.h < fr.y + fr.h - 1e-9) {
      next.push({
        x: fr.x,
        y: used.y + used.h,
        w: fr.w,
        h: fr.y + fr.h - (used.y + used.h),
      });
    }
  }
  return pruneFreeRects(next);
}

function rectsOverlap(a, b) {
  return !(
    a.x >= b.x + b.w - 1e-9 ||
    a.x + a.w <= b.x + 1e-9 ||
    a.y >= b.y + b.h - 1e-9 ||
    a.y + a.h <= b.y + 1e-9
  );
}

function rectContains(a, b) {
  return (
    a.x <= b.x + 1e-9 &&
    a.y <= b.y + 1e-9 &&
    a.x + a.w >= b.x + b.w - 1e-9 &&
    a.y + a.h >= b.y + b.h - 1e-9
  );
}

/**
 * Remove free rects fully contained in another.
 * @param {FreeRect[]} rects
 */
function pruneFreeRects(rects) {
  const filtered = [];
  for (let i = 0; i < rects.length; i++) {
    const a = rects[i];
    if (a.w < 1e-6 || a.h < 1e-6) continue;
    let contained = false;
    for (let j = 0; j < rects.length; j++) {
      if (i === j) continue;
      if (rectContains(rects[j], a)) {
        contained = true;
        break;
      }
    }
    if (!contained) filtered.push(a);
  }
  return filtered;
}

/**
 * Inflate part size by kerf on the two cut edges that meet neighboring stock.
 * Practical approach: add kerf to both dimensions so packed footprint includes blade loss.
 * @param {number} size
 * @param {number} kerf
 */
function withKerf(size, kerf) {
  return size + Math.max(0, kerf);
}

/**
 * Pack parts onto sheets of fixed size.
 * @param {PartInput[]} parts
 * @param {{ sheetW: number, sheetH: number, kerf?: number, allowRotate?: boolean, minLeftover?: number }} options
 * @returns {PackResult}
 */
export function packParts(parts, options) {
  const sheetW = Number(options.sheetW);
  const sheetH = Number(options.sheetH);
  const kerf = Number(options.kerf) || 0;
  const allowRotate = options.allowRotate !== false;
  const minLeftover = options.minLeftover ?? Math.max(2, Math.min(sheetW, sheetH) * 0.02);

  if (!(sheetW > 0 && sheetH > 0)) {
    throw new Error("Sheet dimensions must be positive.");
  }

  const items = expandParts(parts, allowRotate);
  /** @type {Sheet[]} */
  const sheets = [];
  /** @type {typeof items} */
  const unplaced = [];

  for (const item of items) {
    const packW = withKerf(item.w, kerf);
    const packH = withKerf(item.h, kerf);

    // Reject if part cannot fit any orientation on a blank sheet
    const fitsSheet =
      (packW <= sheetW + 1e-9 && packH <= sheetH + 1e-9) ||
      (allowRotate && packH <= sheetW + 1e-9 && packW <= sheetH + 1e-9);
    if (!fitsSheet) {
      unplaced.push({
        id: item.id,
        name: item.name,
        w: item.w,
        h: item.h,
        qty: 1,
      });
      continue;
    }

    let placed = false;
    for (const sheet of sheets) {
      const pos = findPosition(sheet.freeRects, packW, packH, allowRotate);
      if (!pos) continue;

      const placedPart = {
        id: item.id,
        name: item.name,
        w: pos.rotated ? item.h : item.w,
        h: pos.rotated ? item.w : item.h,
        packW: pos.w,
        packH: pos.h,
        x: pos.x,
        y: pos.y,
        rotated: pos.rotated,
        color: item.color,
        sheetIndex: sheet.index,
      };
      sheet.parts.push(placedPart);
      sheet.freeRects = splitFreeRects(sheet.freeRects, {
        x: pos.x,
        y: pos.y,
        w: pos.w,
        h: pos.h,
      });
      placed = true;
      break;
    }

    if (!placed) {
      const sheet = {
        index: sheets.length,
        width: sheetW,
        height: sheetH,
        parts: [],
        freeRects: initialFree(sheetW, sheetH),
      };
      const pos = findPosition(sheet.freeRects, packW, packH, allowRotate);
      if (!pos) {
        unplaced.push({
          id: item.id,
          name: item.name,
          w: item.w,
          h: item.h,
          qty: 1,
        });
        continue;
      }
      sheet.parts.push({
        id: item.id,
        name: item.name,
        w: pos.rotated ? item.h : item.w,
        h: pos.rotated ? item.w : item.h,
        packW: pos.w,
        packH: pos.h,
        x: pos.x,
        y: pos.y,
        rotated: pos.rotated,
        color: item.color,
        sheetIndex: sheet.index,
      });
      sheet.freeRects = splitFreeRects(sheet.freeRects, {
        x: pos.x,
        y: pos.y,
        w: pos.w,
        h: pos.h,
      });
      sheets.push(sheet);
    }
  }

  const usedArea = sheets.reduce(
    (sum, s) => sum + s.parts.reduce((a, p) => a + p.w * p.h, 0),
    0
  );
  const totalSheetArea = sheets.length * sheetW * sheetH;
  const utilization = totalSheetArea > 0 ? usedArea / totalSheetArea : 0;

  /** @type {PackResult['leftovers']} */
  const leftovers = [];
  for (const sheet of sheets) {
    for (const fr of sheet.freeRects) {
      if (fr.w >= minLeftover && fr.h >= minLeftover) {
        leftovers.push({
          sheetIndex: sheet.index,
          w: roundDim(fr.w),
          h: roundDim(fr.h),
          area: fr.w * fr.h,
          x: fr.x,
          y: fr.y,
        });
      }
    }
  }
  leftovers.sort((a, b) => b.area - a.area);

  return {
    sheets,
    unplaced,
    utilization,
    usedArea,
    totalSheetArea,
    leftovers,
  };
}

function roundDim(n) {
  return Math.round(n * 1000) / 1000;
}

export { PART_COLORS };
