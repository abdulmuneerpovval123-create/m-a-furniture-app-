/**
 * Interactive 2D cabinet designer — shelves, drawers, partitions with exact dims.
 */

const HANDLE_TYPES = [
  { id: "profile", label: "Profile G" },
  { id: "knob", label: "Knob" },
  { id: "bar", label: "Bar handle" },
  { id: "push", label: "Push-to-open" },
  { id: "recessed", label: "Recessed" },
];

const HINGE_TYPES = [
  { id: "overlay", label: "Overlay hinge" },
  { id: "inset", label: "Inset hinge" },
  { id: "softclose", label: "Soft-close" },
];

const FINISH_PRESETS = [
  { id: "walnut", label: "Walnut wood", color: "#8b5a2b" },
  { id: "oak", label: "Oak", color: "#c4a574" },
  { id: "white", label: "White laminate", color: "#e8e4dc" },
  { id: "grey", label: "Grey laminate", color: "#9aa0a6" },
  { id: "teak", label: "Teak", color: "#b0793a" },
];

export function handleTypes() {
  return HANDLE_TYPES;
}

export function hingeTypes() {
  return HINGE_TYPES;
}

export function finishPresets() {
  return FINISH_PRESETS;
}

export function newComponent(type, spec) {
  const H = Number(spec.height) || 720;
  const W = Number(spec.width) || 900;
  const id = `cmp_${crypto.randomUUID().slice(0, 6)}`;
  if (type === "shelf") {
    return { id, type: "shelf", label: "Shelf", yFromBottom: Math.round(H * 0.4), thickness: 18, depth: Number(spec.depth) - 20 };
  }
  if (type === "drawer") {
    return {
      id,
      type: "drawer",
      label: "Drawer",
      yFromBottom: Math.round(H * 0.15),
      height: 150,
      width: Math.round(W - 36),
      depth: Number(spec.depth) - 40,
    };
  }
  // partition
  return { id, type: "partition", label: "Partition", xFromLeft: Math.round(W / 2), thickness: 18, height: H - 36 };
}

/**
 * Interior measurements derived from carcass + components.
 */
export function computeInteriorMeasurements(spec, components = []) {
  const W = Number(spec.width);
  const H = Number(spec.height);
  const D = Number(spec.depth);
  const unit = spec.unit || "mm";
  const rows = [
    { name: "Internal width", value: Math.max(0, W - 36), unit },
    { name: "Internal height", value: Math.max(0, H - 36), unit },
    { name: "Internal depth", value: Math.max(0, D - 18), unit },
  ];
  for (const c of components) {
    if (c.type === "shelf") {
      rows.push({
        name: `${c.label} height from bottom`,
        value: Number(c.yFromBottom),
        unit,
        componentId: c.id,
      });
      rows.push({
        name: `${c.label} thickness`,
        value: Number(c.thickness),
        unit,
        componentId: c.id,
      });
    }
    if (c.type === "drawer") {
      rows.push({
        name: `${c.label} opening (W×H×D)`,
        value: `${c.width}×${c.height}×${c.depth}`,
        unit,
        componentId: c.id,
      });
      rows.push({
        name: `${c.label} bottom from floor`,
        value: Number(c.yFromBottom),
        unit,
        componentId: c.id,
      });
    }
    if (c.type === "partition") {
      rows.push({
        name: `${c.label} from left`,
        value: Number(c.xFromLeft),
        unit,
        componentId: c.id,
      });
    }
  }
  return rows;
}

export function generatePanels(spec, components = []) {
  const W = Number(spec.width);
  const H = Number(spec.height);
  const D = Number(spec.depth);
  const doors = Math.max(0, Number(spec.doors) || 0);
  const panels = [
    { name: "Left side", w: D, h: H, qty: 1 },
    { name: "Right side", w: D, h: H, qty: 1 },
    { name: "Top", w: Math.max(10, W - 36), h: D, qty: 1 },
    { name: "Bottom", w: Math.max(10, W - 36), h: D, qty: 1 },
    { name: "Back", w: Math.max(10, W - 10), h: Math.max(10, H - 10), qty: 1 },
  ];
  for (const c of components) {
    if (c.type === "shelf") {
      panels.push({
        name: c.label || "Shelf",
        w: Math.max(10, W - 36),
        h: Math.max(10, Number(c.depth) || D - 20),
        qty: 1,
        thickness: c.thickness,
      });
    }
    if (c.type === "drawer") {
      panels.push({
        name: `${c.label} front`,
        w: Number(c.width) || W - 36,
        h: Number(c.height) || 150,
        qty: 1,
      });
      panels.push({
        name: `${c.label} box`,
        w: Math.max(10, (Number(c.width) || W) - 40),
        h: Number(c.depth) || D - 40,
        qty: 1,
      });
    }
    if (c.type === "partition") {
      panels.push({
        name: c.label || "Partition",
        w: D - 18,
        h: Number(c.height) || H - 36,
        qty: 1,
        thickness: c.thickness,
      });
    }
  }
  if (doors > 0) {
    panels.push({
      name: "Door",
      w: Math.max(10, (W - 4) / doors),
      h: Math.max(10, H - 4),
      qty: doors,
    });
  }
  return panels;
}

export function hardwareSpec(spec) {
  const doors = Math.max(0, Number(spec.doors) || 0);
  const drawers = (spec.components || []).filter((c) => c.type === "drawer").length;
  return {
    handleType: spec.handleType || "profile",
    hingeType: spec.hingeType || "overlay",
    hingeQty: doors * 2,
    handleQty: doors + drawers,
    runnerQty: drawers * 2,
    materialSpec: spec.materialSpec || `${spec.finish || "Oak"} carcass`,
    finish: spec.finish || "Oak",
  };
}

/**
 * Bay ranges between vertical partitions (plus carcass sides).
 * Returns sorted segments [{left, right, width}] in carcass coords.
 */
export function computeBays(spec, components = []) {
  const W = Number(spec.width) || 900;
  const partitions = (components || [])
    .filter((c) => c.type === "partition")
    .map((c) => Number(c.xFromLeft))
    .filter((x) => Number.isFinite(x))
    .sort((a, b) => a - b);
  const edges = [18, ...partitions, W - 18];
  const bays = [];
  for (let i = 0; i < edges.length - 1; i++) {
    const left = edges[i];
    const right = edges[i + 1];
    const width = Math.max(0, right - left);
    if (width > 20) bays.push({ left, right, width, index: i });
  }
  return bays;
}

/**
 * Assign shelf to nearest bay; auto-width to span that bay.
 * Sets snapped + locked flags when within threshold of equal-space snap lines.
 */
export function applyShelfBayAndSnap(shelf, spec, components, opts = {}) {
  const snapPx = opts.snapThreshold ?? 12;
  const H = Number(spec.height) || 720;
  const bays = computeBays(spec, components);
  if (!bays.length) return shelf;

  const midX = Number(shelf.bayCenterX);
  let bay = bays[0];
  if (Number.isFinite(midX)) {
    bay = bays.reduce((best, b) => {
      const mid = (b.left + b.right) / 2;
      const bestMid = (best.left + best.right) / 2;
      return Math.abs(midX - mid) < Math.abs(midX - bestMid) ? b : best;
    }, bays[0]);
  } else if (shelf.bayIndex != null && bays[shelf.bayIndex]) {
    bay = bays[shelf.bayIndex];
  }

  shelf.bayIndex = bay.index;
  shelf.width = Math.round(bay.width - 4);
  shelf.xFromLeft = Math.round(bay.left + 2);

  // Equal spacing snap within bay height
  const siblings = (components || []).filter((c) => c.type === "shelf" && c.id !== shelf.id && c.bayIndex === bay.index);
  const targets = [40, H / 2, H - 40];
  // Also snap to midpoints between siblings
  const ys = [20, ...siblings.map((s) => Number(s.yFromBottom)), H - 20].sort((a, b) => a - b);
  for (let i = 0; i < ys.length - 1; i++) {
    targets.push((ys[i] + ys[i + 1]) / 2);
  }

  let locked = false;
  let y = Number(shelf.yFromBottom);
  for (const t of targets) {
    if (Math.abs(y - t) <= snapPx) {
      y = Math.round(t);
      locked = true;
      break;
    }
  }
  shelf.yFromBottom = Math.max(20, Math.min(H - 40, Math.round(y)));
  shelf.locked = locked;
  shelf.snapped = locked;
  return shelf;
}

/**
 * Draw interactive 2D elevation with components + dimension labels.
 * Returns layout metrics + hit targets for drag-and-drop.
 */
export function drawElevation2d(canvas, spec, components = []) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const dpr = window.devicePixelRatio || 1;
  const cssW = canvas.clientWidth || 480;
  const cssH = canvas.clientHeight || 420;
  canvas.width = Math.floor(cssW * dpr);
  canvas.height = Math.floor(cssH * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);

  ctx.fillStyle = "#232a31";
  ctx.fillRect(0, 0, cssW, cssH);

  const W = Number(spec.width) || 600;
  const H = Number(spec.height) || 720;
  const pad = 48;
  const scale = Math.min((cssW - pad * 2) / W, (cssH - pad * 2) / H);
  const rw = W * scale;
  const rh = H * scale;
  const x0 = (cssW - rw) / 2;
  const y0 = (cssH - rh) / 2;

  const finish = FINISH_PRESETS.find((f) => f.id === spec.finishId) || FINISH_PRESETS[1];
  /** @type {Array<{id:string,type:string,x:number,y:number,w:number,h:number}>} */
  const hits = [];

  ctx.fillStyle = finish.color;
  ctx.strokeStyle = "#6a5638";
  ctx.lineWidth = 2;
  ctx.fillRect(x0, y0, rw, rh);
  ctx.strokeRect(x0, y0, rw, rh);

  const inset = 8 * scale;
  ctx.fillStyle = "rgba(26,31,36,0.35)";
  ctx.fillRect(x0 + inset, y0 + inset, rw - inset * 2, rh - inset * 2);

  // Bay guides (between partitions)
  const bays = computeBays(spec, components);
  ctx.strokeStyle = "rgba(142,182,214,0.25)";
  ctx.setLineDash([4, 4]);
  for (const b of bays) {
    const bx = x0 + b.left * scale;
    ctx.beginPath();
    ctx.moveTo(bx, y0 + inset);
    ctx.lineTo(bx, y0 + rh - inset);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  for (const c of components) {
    if (c.type === "shelf") {
      const y = y0 + rh - Number(c.yFromBottom) * scale;
      const th = Math.max(4, Number(c.thickness) * scale);
      const shelfW = (Number(c.width) || W - 36) * scale;
      const shelfX = c.xFromLeft != null ? x0 + Number(c.xFromLeft) * scale : x0 + inset;
      const drawW = c.xFromLeft != null ? shelfW : rw - inset * 2;
      ctx.fillStyle = c._dragging ? "#d4894a" : finish.color;
      ctx.fillRect(shelfX, y - th / 2, drawW, th);
      // Lock indicator when snapped
      if (c.locked || c.snapped) {
        ctx.strokeStyle = "#6ecf8e";
        ctx.lineWidth = 2;
        ctx.strokeRect(shelfX - 1, y - th / 2 - 1, drawW + 2, th + 2);
        ctx.fillStyle = "#6ecf8e";
        ctx.beginPath();
        ctx.arc(shelfX + drawW - 8, y, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = "#e8ecef";
      ctx.font = "10px IBM Plex Mono, monospace";
      ctx.fillText(`${c.yFromBottom}${c.locked ? " · lock" : ""}`, x0 + rw + 6, y + 3);
      hits.push({
        id: c.id,
        type: "shelf",
        x: shelfX,
        y: y - th / 2 - 6,
        w: drawW,
        h: th + 12,
      });
    }
    if (c.type === "drawer") {
      const y = y0 + rh - (Number(c.yFromBottom) + Number(c.height)) * scale;
      const h = Number(c.height) * scale;
      const w = Number(c.width) * scale;
      const x = x0 + (rw - w) / 2;
      ctx.strokeStyle = "#3d4854";
      ctx.strokeRect(x, y, w, h);
      ctx.fillStyle = c._dragging ? "rgba(212,137,74,0.45)" : "rgba(196,120,58,0.25)";
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = "#9aa5b1";
      ctx.font = "10px IBM Plex Mono, monospace";
      ctx.fillText(`${c.width}×${c.height}`, x + 4, y + 12);
      hits.push({ id: c.id, type: "drawer", x, y, w, h });
    }
    if (c.type === "partition") {
      const x = x0 + Number(c.xFromLeft) * scale;
      const th = Math.max(4, Number(c.thickness) * scale);
      ctx.fillStyle = c._dragging ? "#d4894a" : finish.color;
      ctx.fillRect(x - th / 2, y0 + inset, th, rh - inset * 2);
      ctx.fillStyle = "#e8ecef";
      ctx.font = "10px IBM Plex Mono, monospace";
      ctx.fillText(`${c.xFromLeft}`, x - 8, y0 - 8);
      hits.push({
        id: c.id,
        type: "partition",
        x: x - th / 2 - 6,
        y: y0 + inset,
        w: th + 12,
        h: rh - inset * 2,
      });
    }
  }

  const doors = Math.max(1, Number(spec.doors) || 1);
  const dw = rw / doors;
  ctx.strokeStyle = "rgba(61,72,84,0.9)";
  for (let i = 1; i < doors; i++) {
    ctx.beginPath();
    ctx.moveTo(x0 + dw * i, y0);
    ctx.lineTo(x0 + dw * i, y0 + rh);
    ctx.stroke();
  }

  ctx.fillStyle = "#c4783a";
  for (let i = 0; i < doors; i++) {
    const hx = x0 + dw * i + dw * 0.75;
    const hy = y0 + rh * 0.45;
    ctx.beginPath();
    ctx.arc(hx, hy, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = "#9aa5b1";
  ctx.font = "12px IBM Plex Mono, monospace";
  ctx.textAlign = "center";
  ctx.fillText(`${W} ${spec.unit || "mm"} · drag shelves · green = snapped`, x0 + rw / 2, y0 + rh + 22);
  ctx.save();
  ctx.translate(x0 - 20, y0 + rh / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText(`${H} ${spec.unit || "mm"}`, 0, 0);
  ctx.restore();
  ctx.textAlign = "left";

  return { x0, y0, scale, rw, rh, W, H, hits, bays };
}

/**
 * Attach pointer drag handlers to move shelves (vertical), drawers (vertical), partitions (horizontal).
 * @returns {() => void} dispose
 */
export function bindDesign2dDrag(canvas, getState, onChange) {
  if (!canvas) return () => {};
  let drag = null;

  const pos = (e) => {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const onDown = (e) => {
    const { layout, components } = getState();
    if (!layout?.hits) return;
    const p = pos(e);
    const hit = [...layout.hits].reverse().find(
      (h) => p.x >= h.x && p.x <= h.x + h.w && p.y >= h.y && p.y <= h.y + h.h
    );
    if (!hit) return;
    const comp = components.find((c) => c.id === hit.id);
    if (!comp) return;
    drag = { id: hit.id, type: hit.type, startY: p.y, startX: p.x, origin: { ...comp } };
    comp._dragging = true;
    canvas.setPointerCapture?.(e.pointerId);
    onChange(components, false);
    e.preventDefault();
  };

  const onMove = (e) => {
    if (!drag) return;
    const { layout, components, spec } = getState();
    if (!layout) return;
    const p = pos(e);
    const comp = components.find((c) => c.id === drag.id);
    if (!comp) return;
    if (drag.type === "shelf" || drag.type === "drawer") {
      const dy = (drag.startY - p.y) / layout.scale;
      let yFromBottom = Number(drag.origin.yFromBottom) + dy;
      yFromBottom = Math.max(20, Math.min(layout.H - 40, yFromBottom));
      comp.yFromBottom = Math.round(yFromBottom);
      if (drag.type === "shelf" && spec) {
        // Horizontal position → bay assignment + snap/lock
        const carcassX = (p.x - layout.x0) / layout.scale;
        comp.bayCenterX = carcassX;
        applyShelfBayAndSnap(comp, spec, components, { snapThreshold: 14 / layout.scale });
      }
    }
    if (drag.type === "partition") {
      const dx = (p.x - drag.startX) / layout.scale;
      let xFromLeft = Number(drag.origin.xFromLeft) + dx;
      xFromLeft = Math.max(40, Math.min(layout.W - 40, xFromLeft));
      comp.xFromLeft = Math.round(xFromLeft);
      // Re-fit shelves in bays after partition move
      if (spec) {
        components
          .filter((c) => c.type === "shelf")
          .forEach((s) => applyShelfBayAndSnap(s, spec, components));
      }
    }
    onChange(components, false);
  };

  const onUp = (e) => {
    if (!drag) return;
    const { components } = getState();
    const comp = components.find((c) => c.id === drag.id);
    if (comp) delete comp._dragging;
    drag = null;
    onChange(components, true);
    try {
      canvas.releasePointerCapture?.(e.pointerId);
    } catch {
      /* ignore */
    }
  };

  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onUp);
  canvas.style.touchAction = "none";
  canvas.style.cursor = "grab";

  return () => {
    canvas.removeEventListener("pointerdown", onDown);
    canvas.removeEventListener("pointermove", onMove);
    canvas.removeEventListener("pointerup", onUp);
    canvas.removeEventListener("pointercancel", onUp);
  };
}

export function canvasToDataUrl(canvas) {
  try {
    return canvas.toDataURL("image/png");
  } catch {
    return "";
  }
}

/** @deprecated kept for AR fallback */
export function drawCabinet3d(canvas, spec) {
  drawElevation2d(canvas, spec, spec.components || []);
}
