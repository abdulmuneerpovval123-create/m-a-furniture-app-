/**
 * 2D cabinet drawing tool → isometric 3D preview + production order payload.
 */

/**
 * @typedef {{
 *   width: number, height: number, depth: number, unit: string,
 *   handleType: string, finish: string, shelves: number, doors: number
 * }} DesignSpec
 */

const HANDLE_TYPES = [
  { id: "profile", label: "Profile G" },
  { id: "knob", label: "Knob" },
  { id: "bar", label: "Bar handle" },
  { id: "push", label: "Push-to-open" },
  { id: "recessed", label: "Recessed" },
];

export function handleTypes() {
  return HANDLE_TYPES;
}

/**
 * Build panel BOM from outer dimensions (simple carcass).
 * @param {DesignSpec} spec
 */
export function generatePanels(spec) {
  const W = Number(spec.width);
  const H = Number(spec.height);
  const D = Number(spec.depth);
  const shelves = Math.max(0, Number(spec.shelves) || 0);
  const doors = Math.max(0, Number(spec.doors) || 0);
  const panels = [
    { name: "Left side", w: D, h: H, qty: 1 },
    { name: "Right side", w: D, h: H, qty: 1 },
    { name: "Top", w: Math.max(10, W - 36), h: D, qty: 1 },
    { name: "Bottom", w: Math.max(10, W - 36), h: D, qty: 1 },
    { name: "Back", w: Math.max(10, W - 10), h: Math.max(10, H - 10), qty: 1 },
  ];
  if (shelves > 0) {
    panels.push({
      name: "Shelf",
      w: Math.max(10, W - 36),
      h: Math.max(10, D - 20),
      qty: shelves,
    });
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

/**
 * Draw 2D elevation on canvas.
 * @param {HTMLCanvasElement} canvas
 * @param {DesignSpec} spec
 */
export function drawElevation2d(canvas, spec) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const dpr = window.devicePixelRatio || 1;
  const cssW = canvas.clientWidth || 480;
  const cssH = canvas.clientHeight || 360;
  canvas.width = Math.floor(cssW * dpr);
  canvas.height = Math.floor(cssH * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);

  ctx.fillStyle = "#232a31";
  ctx.fillRect(0, 0, cssW, cssH);

  const W = Number(spec.width) || 600;
  const H = Number(spec.height) || 720;
  const pad = 40;
  const scale = Math.min((cssW - pad * 2) / W, (cssH - pad * 2) / H);
  const rw = W * scale;
  const rh = H * scale;
  const x = (cssW - rw) / 2;
  const y = (cssH - rh) / 2;

  // Carcass
  ctx.fillStyle = "#d6c4a8";
  ctx.strokeStyle = "#a8926e";
  ctx.lineWidth = 2;
  ctx.fillRect(x, y, rw, rh);
  ctx.strokeRect(x, y, rw, rh);

  // Doors
  const doors = Math.max(1, Number(spec.doors) || 1);
  const dw = rw / doors;
  ctx.strokeStyle = "#3d4854";
  ctx.lineWidth = 1.5;
  for (let i = 1; i < doors; i++) {
    ctx.beginPath();
    ctx.moveTo(x + dw * i, y);
    ctx.lineTo(x + dw * i, y + rh);
    ctx.stroke();
  }

  // Shelves
  const shelves = Math.max(0, Number(spec.shelves) || 0);
  if (shelves > 0) {
    ctx.strokeStyle = "rgba(61,72,84,0.8)";
    for (let i = 1; i <= shelves; i++) {
      const sy = y + (rh * i) / (shelves + 1);
      ctx.beginPath();
      ctx.moveTo(x + 4, sy);
      ctx.lineTo(x + rw - 4, sy);
      ctx.stroke();
    }
  }

  // Handles
  ctx.fillStyle = "#c4783a";
  for (let i = 0; i < doors; i++) {
    const hx = x + dw * i + dw * 0.72;
    const hy = y + rh * 0.45;
    drawHandle(ctx, spec.handleType || "profile", hx, hy, scale);
  }

  // Dimension labels
  ctx.fillStyle = "#9aa5b1";
  ctx.font = "12px IBM Plex Mono, monospace";
  ctx.textAlign = "center";
  ctx.fillText(`${W} ${spec.unit || "mm"}`, x + rw / 2, y + rh + 22);
  ctx.save();
  ctx.translate(x - 18, y + rh / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText(`${H} ${spec.unit || "mm"}`, 0, 0);
  ctx.restore();
}

function drawHandle(ctx, type, x, y, scale) {
  const s = Math.max(0.6, scale);
  if (type === "knob") {
    ctx.beginPath();
    ctx.arc(x, y, 5 * s, 0, Math.PI * 2);
    ctx.fill();
  } else if (type === "bar") {
    ctx.fillRect(x - 2 * s, y - 18 * s, 4 * s, 36 * s);
  } else if (type === "push") {
    ctx.strokeStyle = "#c4783a";
    ctx.strokeRect(x - 8 * s, y - 8 * s, 16 * s, 16 * s);
  } else if (type === "recessed") {
    ctx.fillRect(x - 14 * s, y - 4 * s, 28 * s, 8 * s);
  } else {
    // profile G
    ctx.fillRect(x - 3 * s, y - 22 * s, 6 * s, 44 * s);
  }
}

/**
 * Isometric 3D-ish cabinet preview.
 * @param {HTMLCanvasElement} canvas
 * @param {DesignSpec} spec
 */
export function drawCabinet3d(canvas, spec) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const dpr = window.devicePixelRatio || 1;
  const cssW = canvas.clientWidth || 480;
  const cssH = canvas.clientHeight || 360;
  canvas.width = Math.floor(cssW * dpr);
  canvas.height = Math.floor(cssH * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);
  ctx.fillStyle = "#1a1f24";
  ctx.fillRect(0, 0, cssW, cssH);

  const W = Number(spec.width) || 600;
  const H = Number(spec.height) || 720;
  const D = Number(spec.depth) || 450;
  const maxDim = Math.max(W, H, D);
  const scale = Math.min(cssW, cssH) / (maxDim * 2.2);
  const ox = cssW * 0.42;
  const oy = cssH * 0.72;

  const iso = (x, y, z) => ({
    x: ox + (x - y) * scale * 0.86,
    y: oy - (z + (x + y) * 0.5) * scale,
  });

  const shade = (hex, n) => {
    const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    if (!m) return hex;
    const ch = (c) => Math.max(0, Math.min(255, parseInt(c, 16) + n));
    return `#${[m[1], m[2], m[3]].map((c) => ch(c).toString(16).padStart(2, "0")).join("")}`;
  };

  const finish = (spec.finish || "").toLowerCase().includes("walnut") ? "#8b5a2b" : "#c4a574";

  function face(pts, color) {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,0.25)";
    ctx.stroke();
  }

  // Box faces
  face(
    [iso(0, 0, 0), iso(W, 0, 0), iso(W, 0, H), iso(0, 0, H)],
    shade(finish, 20)
  );
  face(
    [iso(W, 0, 0), iso(W, D, 0), iso(W, D, H), iso(W, 0, H)],
    shade(finish, -15)
  );
  face(
    [iso(0, 0, H), iso(W, 0, H), iso(W, D, H), iso(0, D, H)],
    shade(finish, 35)
  );

  // Door split
  const doors = Math.max(1, Number(spec.doors) || 1);
  ctx.strokeStyle = "rgba(0,0,0,0.35)";
  for (let i = 1; i < doors; i++) {
    const t = (W * i) / doors;
    const a = iso(t, 0, 0);
    const b = iso(t, 0, H);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  // Handle markers on front
  ctx.fillStyle = "#c4783a";
  for (let i = 0; i < doors; i++) {
    const hx = (W * (i + 0.75)) / doors;
    const hy = H * 0.5;
    const p = iso(hx, 2, hy);
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = "#9aa5b1";
  ctx.font = "12px Archivo, sans-serif";
  ctx.textAlign = "left";
  ctx.fillText(
    `${W}×${H}×${D} ${spec.unit || "mm"} · ${spec.handleType || "profile"} handle`,
    14,
    22
  );
}

/** Export canvas as data URL for production order picture */
export function canvasToDataUrl(canvas) {
  try {
    return canvas.toDataURL("image/png");
  } catch {
    return "";
  }
}
