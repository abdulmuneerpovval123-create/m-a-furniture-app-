/**
 * SVG (2D) and Canvas (3D isometric stack) renderers for cutting layouts.
 */

/**
 * @param {object} sheet
 * @param {{ unit: string, showFree?: boolean, title?: string }} opts
 * @returns {string} SVG markup
 */
export function renderSheetSvg(sheet, opts = {}) {
  const unit = opts.unit || "in";
  const showFree = opts.showFree !== false;
  const pad = 36;
  const labelH = opts.title ? 28 : 0;
  const sw = sheet.width;
  const sh = sheet.height;
  const maxDisplay = 860;
  const scale = Math.min(maxDisplay / sw, 480 / sh);
  const W = sw * scale + pad * 2;
  const H = sh * scale + pad * 2 + labelH;

  const parts = sheet.parts
    .map((p) => {
      const x = pad + p.x * scale;
      const y = pad + labelH + p.y * scale;
      const w = (p.packW ?? p.w) * scale;
      const h = (p.packH ?? p.h) * scale;
      const dim = `${fmt(p.w)}${unit} × ${fmt(p.h)}${unit}${p.rotated ? " ↺" : ""}`;
      const fontSize = Math.max(9, Math.min(13, Math.min(w, h) / 6));
      const nameSize = Math.max(8, fontSize - 1);
      const showText = w > 40 && h > 28;
      return `
      <g class="placed-part">
        <rect x="${x}" y="${y}" width="${w}" height="${h}"
          fill="${p.color}" fill-opacity="0.82"
          stroke="#1a1f24" stroke-width="1.5" />
        <rect x="${x + 1}" y="${y + 1}" width="${Math.max(0, w - 2)}" height="${Math.max(0, h - 2)}"
          fill="none" stroke="rgba(255,255,255,0.25)" stroke-width="1" />
        ${
          showText
            ? `<text x="${x + w / 2}" y="${y + h / 2 - fontSize * 0.35}" text-anchor="middle"
            fill="#fff" font-family="IBM Plex Mono, monospace" font-size="${nameSize}" font-weight="600">${escapeXml(truncate(p.name, 18))}</text>
          <text x="${x + w / 2}" y="${y + h / 2 + fontSize * 0.85}" text-anchor="middle"
            fill="rgba(255,255,255,0.9)" font-family="IBM Plex Mono, monospace" font-size="${fontSize * 0.85}">${escapeXml(dim)}</text>`
            : ""
        }
      </g>`;
    })
    .join("");

  const frees = showFree
    ? (sheet.freeRects || [])
        .filter((f) => f.w > 0.5 && f.h > 0.5)
        .map((f) => {
          const x = pad + f.x * scale;
          const y = pad + labelH + f.y * scale;
          const w = f.w * scale;
          const h = f.h * scale;
          const label = w > 50 && h > 24
            ? `<text x="${x + w / 2}" y="${y + h / 2}" text-anchor="middle" dominant-baseline="middle"
                fill="#5b9a6f" font-family="IBM Plex Mono, monospace" font-size="10">
                leftover ${fmt(f.w)}×${fmt(f.h)}</text>`
            : "";
          return `<rect x="${x}" y="${y}" width="${w}" height="${h}"
            fill="rgba(91,154,111,0.12)" stroke="#5b9a6f" stroke-width="1" stroke-dasharray="4 3" />${label}`;
        })
        .join("")
    : "";

  // Dimension rulers
  const topRuler = `
    <line x1="${pad}" y1="${pad + labelH - 8}" x2="${pad + sw * scale}" y2="${pad + labelH - 8}" stroke="#9aa5b1" stroke-width="1"/>
    <text x="${pad + (sw * scale) / 2}" y="${pad + labelH - 14}" text-anchor="middle" fill="#9aa5b1"
      font-family="IBM Plex Mono, monospace" font-size="11">${fmt(sw)} ${unit}</text>`;
  const sideRuler = `
    <line x1="${pad - 8}" y1="${pad + labelH}" x2="${pad - 8}" y2="${pad + labelH + sh * scale}" stroke="#9aa5b1" stroke-width="1"/>
    <text x="${pad - 14}" y="${pad + labelH + (sh * scale) / 2}" text-anchor="middle" fill="#9aa5b1"
      font-family="IBM Plex Mono, monospace" font-size="11"
      transform="rotate(-90 ${pad - 14} ${pad + labelH + (sh * scale) / 2})">${fmt(sh)} ${unit}</text>`;

  const title = opts.title
    ? `<text x="${pad}" y="18" fill="#e8ecef" font-family="Archivo, sans-serif" font-size="14" font-weight="600">${escapeXml(opts.title)}</text>`
    : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Cutting layout sheet ${sheet.index + 1}">
    <rect width="${W}" height="${H}" fill="#1e242b"/>
    ${title}
    ${topRuler}
    ${sideRuler}
    <rect x="${pad}" y="${pad + labelH}" width="${sw * scale}" height="${sh * scale}"
      fill="#d6c4a8" stroke="#a8926e" stroke-width="2"/>
    <!-- grain hint -->
    <defs>
      <pattern id="grain-${sheet.index}" patternUnits="userSpaceOnUse" width="12" height="12">
        <path d="M0 6 H12" stroke="rgba(120,90,50,0.12)" stroke-width="1"/>
      </pattern>
    </defs>
    <rect x="${pad}" y="${pad + labelH}" width="${sw * scale}" height="${sh * scale}" fill="url(#grain-${sheet.index})"/>
    ${frees}
    ${parts}
  </svg>`;
}

/**
 * Draw isometric 3D stack of sheets on a canvas.
 * @param {HTMLCanvasElement} canvas
 * @param {object[]} sheets
 * @param {{ thickness: number, unit: string, activeIndex?: number }} opts
 */
export function render3DStack(canvas, sheets, opts = {}) {
  const ctx = canvas.getContext("2d");
  const dpr = window.devicePixelRatio || 1;
  const cssW = canvas.clientWidth || 900;
  const cssH = canvas.clientHeight || 520;
  canvas.width = Math.floor(cssW * dpr);
  canvas.height = Math.floor(cssH * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  ctx.clearRect(0, 0, cssW, cssH);
  ctx.fillStyle = "#1e242b";
  ctx.fillRect(0, 0, cssW, cssH);

  if (!sheets.length) return;

  const sheet = sheets[opts.activeIndex ?? 0] || sheets[0];
  const thickness = Math.max(0.1, Number(opts.thickness) || 0.75);
  const unit = opts.unit || "in";

  // Isometric projection helpers
  const isoScale = Math.min(cssW / (sheet.width + sheet.height), cssH / (sheet.width * 0.5 + sheet.height * 0.5 + 120)) * 0.85;
  const originX = cssW * 0.5;
  const originY = cssH * 0.62;

  function iso(x, y, z) {
    return {
      x: originX + (x - y) * isoScale * 0.866,
      y: originY - z * isoScale * 1.2 - (x + y) * isoScale * 0.5,
    };
  }

  function drawQuad(pts, fill, stroke) {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  // Draw sheet body (thickness extrusion)
  const W = sheet.width;
  const H = sheet.height;
  const T = thickness * 4; // visual exaggeration for readability

  // Bottom face (sheet underside – drawn for depth)
  const topFace = [iso(0, 0, T), iso(W, 0, T), iso(W, H, T), iso(0, H, T)];
  const rightFace = [iso(W, 0, 0), iso(W, H, 0), iso(W, H, T), iso(W, 0, T)];
  const frontFace = [iso(0, H, 0), iso(W, H, 0), iso(W, H, T), iso(0, H, T)];

  drawQuad(
    [iso(0, 0, 0), iso(W, 0, 0), iso(W, H, 0), iso(0, H, 0)],
    "#8a7658",
    "#5c4e38"
  );
  drawQuad(rightFace, "#9a8460", "#6a5840");
  drawQuad(frontFace, "#b89a72", "#7a6548");
  drawQuad(topFace, "#d6c4a8", "#a8926e");

  // Parts on top face
  for (const p of sheet.parts) {
    const pw = p.packW ?? p.w;
    const ph = p.packH ?? p.h;
    const z = T + 0.5;
    const pts = [
      iso(p.x, p.y, z),
      iso(p.x + pw, p.y, z),
      iso(p.x + pw, p.y + ph, z),
      iso(p.x, p.y + ph, z),
    ];
    drawQuad(pts, p.color, "#1a1f24");

    // Side extrusion of part for slight 3D thickness
    const pt = thickness * 0.8;
    drawQuad(
      [
        iso(p.x + pw, p.y, z - pt),
        iso(p.x + pw, p.y + ph, z - pt),
        iso(p.x + pw, p.y + ph, z),
        iso(p.x + pw, p.y, z),
      ],
      shade(p.color, -25),
      null
    );
    drawQuad(
      [
        iso(p.x, p.y + ph, z - pt),
        iso(p.x + pw, p.y + ph, z - pt),
        iso(p.x + pw, p.y + ph, z),
        iso(p.x, p.y + ph, z),
      ],
      shade(p.color, -40),
      null
    );

    const cx = (pts[0].x + pts[2].x) / 2;
    const cy = (pts[0].y + pts[2].y) / 2;
    const minSpan = Math.min(pw, ph) * isoScale;
    if (minSpan > 28) {
      ctx.fillStyle = "#fff";
      ctx.font = "600 11px IBM Plex Mono, monospace";
      ctx.textAlign = "center";
      ctx.fillText(truncate(p.name, 14), cx, cy - 4);
      ctx.font = "10px IBM Plex Mono, monospace";
      ctx.fillStyle = "rgba(255,255,255,0.9)";
      ctx.fillText(`${fmt(p.w)}×${fmt(p.h)}`, cx, cy + 10);
    }
  }

  // Caption
  ctx.fillStyle = "#9aa5b1";
  ctx.font = "12px Archivo, sans-serif";
  ctx.textAlign = "left";
  ctx.fillText(
    `Sheet ${(opts.activeIndex ?? 0) + 1} · thickness ${fmt(opts.thickness ?? thickness)} ${unit} · isometric view`,
    16,
    24
  );
}

function fmt(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return String(n);
  return Number.isInteger(x) ? String(x) : x.toFixed(2).replace(/\.?0+$/, "");
}

function truncate(s, n) {
  const t = String(s || "");
  return t.length > n ? t.slice(0, n - 1) + "…" : t;
}

function escapeXml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function shade(hex, amount) {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  if (!m) return hex;
  const ch = (c) => Math.max(0, Math.min(255, parseInt(c, 16) + amount));
  return `#${[m[1], m[2], m[3]].map((c) => ch(c).toString(16).padStart(2, "0")).join("")}`;
}

export { fmt };
