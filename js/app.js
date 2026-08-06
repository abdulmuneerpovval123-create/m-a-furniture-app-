import { packParts, PART_COLORS } from "./optimizer.js";
import { saveLayout, searchLayouts, getLayout, deleteLayout } from "./db.js";
import { renderSheetSvg, render3DStack, fmt } from "./render.js";
import { initMaster, showMasterView } from "./master.js";
import {
  initAuth,
  getSession,
  login,
  logout,
  canAccessView,
  roleMeta,
  isStaffRole,
} from "./auth-rbac.js";
import {
  initBizUi,
  showOpsView,
  showPortalView,
  refreshDesignStudio,
} from "./biz-ui.js";
import { recordCutWaste } from "./biz-db.js";

/** @type {import('./db.js').SavedLayout | null} */
let currentResult = null;
/** @type {object | null} */
let packResult = null;
let activeSheetIndex = 0;
let viewMode = "2d";
/** @type {string | null} */
let editingId = null;
/** @type {string | null} */
let selectedLibraryId = null;
/** @type {'staff'|'b2b'|'b2c'} */
let authFlow = "staff";

const els = {
  viewPlanner: document.getElementById("view-planner"),
  viewLibrary: document.getElementById("view-library"),
  viewMaster: document.getElementById("view-master"),
  viewOps: document.getElementById("view-ops"),
  viewDesign: document.getElementById("view-design"),
  viewPortal: document.getElementById("view-portal"),
  authScreen: document.getElementById("auth-screen"),
  appShell: document.getElementById("app-shell"),
  partsList: document.getElementById("parts-list"),
  sheetW: document.getElementById("sheet-w"),
  sheetH: document.getElementById("sheet-h"),
  unit: document.getElementById("unit"),
  kerf: document.getElementById("kerf"),
  thickness: document.getElementById("thickness"),
  allowRotate: document.getElementById("allow-rotate"),
  jobName: document.getElementById("job-name"),
  jobNotes: document.getElementById("job-notes"),
  btnOptimize: document.getElementById("btn-optimize"),
  btnAddPart: document.getElementById("btn-add-part"),
  btnSave: document.getElementById("btn-save"),
  btnPrint: document.getElementById("btn-print"),
  statsPanel: document.getElementById("stats-panel"),
  statsGrid: document.getElementById("stats-grid"),
  emptyState: document.getElementById("empty-state"),
  layoutSvg: document.getElementById("layout-svg"),
  layout3d: document.getElementById("layout-3d"),
  sheetTabs: document.getElementById("sheet-tabs"),
  legend: document.getElementById("legend"),
  leftovers: document.getElementById("leftovers"),
  leftoverList: document.getElementById("leftover-list"),
  saveDialog: document.getElementById("save-dialog"),
  saveForm: document.getElementById("save-form"),
  saveName: document.getElementById("save-name"),
  saveTags: document.getElementById("save-tags"),
  librarySearch: document.getElementById("library-search"),
  libraryList: document.getElementById("library-list"),
  libraryDetail: document.getElementById("library-detail"),
  toast: document.getElementById("toast"),
};

function uid() {
  return crypto.randomUUID().slice(0, 8);
}

function toast(msg) {
  els.toast.hidden = false;
  els.toast.textContent = msg;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => {
    els.toast.hidden = true;
  }, 2600);
}

function unitLabel() {
  return els.unit.value;
}

function presetForUnit(unit) {
  if (unit === "mm") return { w: 2440, h: 1220, kerf: 3.2, thickness: 18 };
  if (unit === "cm") return { w: 244, h: 122, kerf: 0.32, thickness: 1.8 };
  return { w: 96, h: 48, kerf: 0.125, thickness: 0.75 };
}

/* ---------- Parts UI ---------- */

function addPartRow(data = {}) {
  const id = data.id || uid();
  const color = data.color || PART_COLORS[els.partsList.children.length % PART_COLORS.length];
  const card = document.createElement("div");
  card.className = "part-card";
  card.dataset.id = id;
  card.innerHTML = `
    <div class="part-swatch" style="background:${color}"></div>
    <div class="part-fields">
      <label class="field">
        <span>Name</span>
        <input type="text" data-f="name" value="${escapeAttr(data.name || "")}" placeholder="Side panel" />
      </label>
      <label class="field">
        <span>Width</span>
        <input type="number" data-f="w" value="${data.w ?? ""}" min="0.01" step="0.01" placeholder="24" />
      </label>
      <label class="field">
        <span>Height</span>
        <input type="number" data-f="h" value="${data.h ?? ""}" min="0.01" step="0.01" placeholder="18" />
      </label>
      <label class="field">
        <span>Qty</span>
        <input type="number" data-f="qty" value="${data.qty ?? 1}" min="1" step="1" />
      </label>
    </div>
    <button type="button" class="part-remove" title="Remove part" aria-label="Remove part">×</button>
  `;
  card.querySelector(".part-remove").addEventListener("click", () => {
    card.remove();
    if (!els.partsList.children.length) addPartRow();
  });
  card.dataset.color = color;
  els.partsList.appendChild(card);
}

function readParts() {
  return [...els.partsList.querySelectorAll(".part-card")].map((card, i) => {
    const get = (f) => card.querySelector(`[data-f="${f}"]`).value;
    return {
      id: card.dataset.id,
      name: get("name") || `Part ${i + 1}`,
      w: Number(get("w")),
      h: Number(get("h")),
      qty: Number(get("qty")) || 1,
      color: card.dataset.color || PART_COLORS[i % PART_COLORS.length],
    };
  });
}

function setParts(parts) {
  els.partsList.innerHTML = "";
  if (!parts?.length) {
    addPartRow();
    return;
  }
  parts.forEach((p) => addPartRow(p));
}

function escapeAttr(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;");
}

/* ---------- Optimize & render ---------- */

function runOptimize() {
  const parts = readParts().filter((p) => p.w > 0 && p.h > 0 && p.qty > 0);
  if (!parts.length) {
    toast("Add at least one part with dimensions.");
    return;
  }

  try {
    packResult = packParts(parts, {
      sheetW: Number(els.sheetW.value),
      sheetH: Number(els.sheetH.value),
      kerf: Number(els.kerf.value),
      allowRotate: els.allowRotate.checked,
    });
  } catch (err) {
    toast(err.message || "Could not pack parts.");
    return;
  }

  activeSheetIndex = 0;
  currentResult = {
    name: els.jobName.value.trim() || "Untitled layout",
    notes: els.jobNotes.value,
    unit: unitLabel(),
    sheetW: Number(els.sheetW.value),
    sheetH: Number(els.sheetH.value),
    kerf: Number(els.kerf.value),
    thickness: Number(els.thickness.value),
    allowRotate: els.allowRotate.checked,
    parts,
    result: packResult,
  };

  renderCurrent();
  if (packResult.unplaced.length) {
    toast(`${packResult.unplaced.length} part(s) too large for the sheet.`);
  } else {
    toast(`Packed onto ${packResult.sheets.length} sheet(s).`);
  }
}

function renderCurrent() {
  if (!packResult?.sheets?.length) {
    els.emptyState.hidden = false;
    els.layoutSvg.hidden = true;
    els.layout3d.hidden = true;
    els.leftovers.hidden = true;
    els.statsPanel.hidden = true;
    els.sheetTabs.innerHTML = "";
    els.legend.innerHTML = "";
    return;
  }

  els.emptyState.hidden = true;
  els.statsPanel.hidden = false;

  const util = packResult.utilization * 100;
  const utilClass = util >= 80 ? "good" : util >= 60 ? "mid" : "bad";
  const unit = unitLabel();
  els.statsGrid.innerHTML = `
    <div class="stat"><div class="stat-label">Sheets</div><div class="stat-value">${packResult.sheets.length}</div></div>
    <div class="stat"><div class="stat-label">Utilization</div><div class="stat-value ${utilClass}">${util.toFixed(1)}%</div></div>
    <div class="stat"><div class="stat-label">Used area</div><div class="stat-value">${fmt(packResult.usedArea)} ${unit}²</div></div>
    <div class="stat"><div class="stat-label">Leftovers</div><div class="stat-value">${packResult.leftovers.length}</div></div>
  `;

  // Tabs
  els.sheetTabs.innerHTML = packResult.sheets
    .map(
      (s, i) =>
        `<button type="button" class="sheet-tab ${i === activeSheetIndex ? "active" : ""}" data-sheet="${i}">Sheet ${i + 1}</button>`
    )
    .join("");

  // Legend from unique part names
  const seen = new Map();
  for (const s of packResult.sheets) {
    for (const p of s.parts) {
      if (!seen.has(p.name)) seen.set(p.name, p.color);
    }
  }
  els.legend.innerHTML = [...seen.entries()]
    .slice(0, 8)
    .map(
      ([name, color]) =>
        `<span class="legend-item"><span class="legend-swatch" style="background:${color}"></span>${escapeAttr(name)}</span>`
    )
    .join("");

  // Leftovers first so a canvas render error cannot skip this panel
  const leftovers = packResult.leftovers || [];
  const leftoverPanel = document.getElementById("leftovers");
  const leftoverList = document.getElementById("leftover-list");
  if (leftovers.length) {
    leftoverPanel.hidden = false;
    leftoverList.innerHTML = leftovers
      .map((L) => {
        const active = L.sheetIndex === activeSheetIndex ? ' style="border-color:var(--accent)"' : "";
        return `<div class="leftover-card"${active}>
          <div class="dims">${fmt(L.w)} × ${fmt(L.h)} ${unit}</div>
          <div class="meta">Sheet ${L.sheetIndex + 1} · area ${fmt(L.area)} ${unit}²</div>
        </div>`;
      })
      .join("");
  } else {
    leftoverPanel.hidden = true;
    leftoverList.innerHTML = "";
  }

  const sheet = packResult.sheets[activeSheetIndex];
  if (viewMode === "2d") {
    els.layout3d.hidden = true;
    const markup = renderSheetSvg(sheet, {
      unit,
      title: `${els.jobName.value.trim() || "Cutting plan"} — Sheet ${activeSheetIndex + 1}`,
    });
    const host = document.getElementById("canvas-wrap");
    let svg = document.getElementById("layout-svg");
    if (!svg) {
      svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.id = "layout-svg";
      host.appendChild(svg);
    }
    const tmp = document.createElement("div");
    tmp.innerHTML = markup;
    const next = tmp.firstElementChild;
    next.id = "layout-svg";
    next.className = "layout-svg";
    next.hidden = false;
    svg.replaceWith(next);
    els.layoutSvg = next;
  } else {
    const svg = document.getElementById("layout-svg");
    if (svg) svg.hidden = true;
    els.layout3d.hidden = false;
    render3DStack(els.layout3d, packResult.sheets, {
      thickness: Number(els.thickness.value),
      unit,
      activeIndex: activeSheetIndex,
    });
  }
}

/* ---------- Save / Library ---------- */

function openSaveDialog() {
  if (!packResult?.sheets?.length) {
    toast("Generate a layout before saving.");
    return;
  }
  els.saveName.value = els.jobName.value.trim() || "Untitled layout";
  els.saveTags.value = "";
  els.saveDialog.showModal();
}

async function handleSave(ev) {
  ev.preventDefault();
  if (!els.saveName.value.trim()) return;
  if (!packResult?.sheets?.length) {
    toast("Generate a layout before saving.");
    return;
  }

  const tags = els.saveTags.value
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);

  try {
    const parts = readParts().filter((p) => p.w > 0 && p.h > 0);
    const record = await saveLayout({
      id: editingId || undefined,
      name: els.saveName.value.trim(),
      notes: els.jobNotes.value,
      tags,
      unit: unitLabel(),
      sheetW: Number(els.sheetW.value),
      sheetH: Number(els.sheetH.value),
      kerf: Number(els.kerf.value),
      thickness: Number(els.thickness.value),
      allowRotate: els.allowRotate.checked,
      parts,
      result: packResult,
    });

    editingId = record.id;
    els.jobName.value = record.name;
    els.saveDialog.close();
    toast("Layout saved to library.");
    await refreshLibrary();
  } catch (err) {
    console.error(err);
    toast(err?.message || "Could not save layout.");
  }
}

async function refreshLibrary() {
  const q = els.librarySearch.value;
  const items = await searchLayouts(q);
  if (!items.length) {
    els.libraryList.innerHTML = `<p class="hint">${q ? "No matches." : "No saved layouts yet."}</p>`;
    return;
  }
  els.libraryList.innerHTML = items
    .map((item) => {
      const date = new Date(item.updatedAt).toLocaleDateString();
      const tags = (item.tags || [])
        .map((t) => `<span class="tag">${escapeAttr(t)}</span>`)
        .join("");
      return `<button type="button" class="library-item ${item.id === selectedLibraryId ? "active" : ""}" data-id="${item.id}">
        <div class="library-item-name">${escapeAttr(item.name)}</div>
        <div class="library-item-meta">${item.parts.reduce((n, p) => n + (p.qty || 0), 0)} parts · ${item.result?.sheets?.length || "?"} sheets · ${date}</div>
        ${tags ? `<div class="library-tags">${tags}</div>` : ""}
      </button>`;
    })
    .join("");
}

async function showLibraryDetail(id) {
  const item = await getLayout(id);
  if (!item) return;
  selectedLibraryId = id;
  await refreshLibrary();

  const unit = item.unit || "in";
  const util = item.result?.utilization != null ? (item.result.utilization * 100).toFixed(1) + "%" : "—";
  const partsRows = item.parts
    .map(
      (p) =>
        `<tr><td>${escapeAttr(p.name)}</td><td>${fmt(p.w)}</td><td>${fmt(p.h)}</td><td>${p.qty}</td></tr>`
    )
    .join("");

  let preview = "";
  if (item.result?.sheets?.[0]) {
    preview = renderSheetSvg(item.result.sheets[0], {
      unit,
      title: `${item.name} — Sheet 1`,
    });
  }

  const leftoverRows = (item.result?.leftovers || [])
    .slice(0, 12)
    .map(
      (L) =>
        `<div class="leftover-card"><div class="dims">${fmt(L.w)} × ${fmt(L.h)} ${unit}</div><div class="meta">Sheet ${L.sheetIndex + 1}</div></div>`
    )
    .join("");

  els.libraryDetail.innerHTML = `
    <div class="detail-header">
      <div>
        <h2 class="print-only-title">${escapeAttr(item.name)}</h2>
        <h2>${escapeAttr(item.name)}</h2>
        <p class="hint">${item.notes ? escapeAttr(item.notes) : "No notes"} · Updated ${new Date(item.updatedAt).toLocaleString()}</p>
      </div>
      <div class="detail-actions">
        <button type="button" class="btn btn-primary" id="btn-load-layout">Open in planner</button>
        <button type="button" class="btn" id="btn-print-detail">Print</button>
        <button type="button" class="btn btn-danger" id="btn-delete-layout">Delete</button>
      </div>
    </div>
    <div class="detail-body">
      <div class="detail-meta">
        <div class="stat"><div class="stat-label">Sheet</div><div class="stat-value">${fmt(item.sheetW)}×${fmt(item.sheetH)} ${unit}</div></div>
        <div class="stat"><div class="stat-label">Utilization</div><div class="stat-value">${util}</div></div>
        <div class="stat"><div class="stat-label">Sheets used</div><div class="stat-value">${item.result?.sheets?.length ?? "—"}</div></div>
        <div class="stat"><div class="stat-label">Kerf</div><div class="stat-value">${fmt(item.kerf)} ${unit}</div></div>
      </div>
      <div>
        <h3 class="section-title">Parts</h3>
        <table class="parts-table">
          <thead><tr><th>Name</th><th>W</th><th>H</th><th>Qty</th></tr></thead>
          <tbody>${partsRows}</tbody>
        </table>
      </div>
      ${
        preview
          ? `<div class="detail-preview" id="detail-preview">${preview}</div>`
          : ""
      }
      ${
        leftoverRows
          ? `<div><h3 class="section-title">Reusable leftovers</h3><div class="leftover-list">${leftoverRows}</div></div>`
          : ""
      }
    </div>
  `;

  document.getElementById("btn-load-layout").addEventListener("click", () => loadIntoPlanner(item));
  document.getElementById("btn-print-detail").addEventListener("click", () => window.print());
  document.getElementById("btn-delete-layout").addEventListener("click", async () => {
    if (!confirm(`Delete “${item.name}”?`)) return;
    await deleteLayout(item.id);
    selectedLibraryId = null;
    els.libraryDetail.innerHTML = `<div class="empty-state"><p class="empty-title">Select a saved layout</p><p class="empty-body">Search and open a previous order to recall dimensions, view the cutting plan, or print it.</p></div>`;
    toast("Layout deleted.");
    await refreshLibrary();
  });
}

function loadIntoPlanner(item) {
  editingId = item.id;
  els.unit.value = item.unit || "in";
  els.sheetW.value = item.sheetW;
  els.sheetH.value = item.sheetH;
  els.kerf.value = item.kerf;
  els.thickness.value = item.thickness;
  els.allowRotate.checked = item.allowRotate !== false;
  els.jobName.value = item.name;
  els.jobNotes.value = item.notes || "";
  setParts(item.parts);
  packResult = item.result;
  activeSheetIndex = 0;
  currentResult = item;
  switchView("planner");
  renderCurrent();
  toast("Layout loaded into planner.");
}

function switchView(name) {
  const session = getSession();
  if (session && !canAccessView(session, name)) {
    toast("This area is not available for your role.");
    return;
  }

  document.querySelectorAll(".nav-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.view === name);
  });

  const map = {
    planner: els.viewPlanner,
    library: els.viewLibrary,
    master: els.viewMaster,
    ops: els.viewOps,
    design: els.viewDesign,
    portal: els.viewPortal,
  };
  Object.entries(map).forEach(([key, el]) => {
    if (el) el.classList.toggle("active", key === name);
  });

  const staffTools = name === "planner" || name === "library";
  if (els.btnSave) els.btnSave.hidden = !staffTools;
  if (els.btnPrint) els.btnPrint.hidden = !staffTools;

  if (name === "library") refreshLibrary();
  if (name === "master") showMasterView("products");
  if (name === "ops") showOpsView("crm");
  if (name === "design") refreshDesignStudio();
  if (name === "portal") {
    const start = session?.role === "b2b" ? "quotes" : "offers";
    showPortalView(session && isStaffRole(session.role) ? "offers" : start);
  }
}

function applyRoleChrome(session) {
  document.querySelectorAll("#top-nav .nav-btn").forEach((btn) => {
    const roles = (btn.dataset.roles || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    btn.hidden = roles.length > 0 && !roles.includes(session.role);
  });
  const meta = roleMeta(session.role);
  const chip = document.getElementById("user-chip");
  if (chip) chip.textContent = `${session.name} · ${meta.label}`;
  const tag = document.getElementById("brand-tag");
  if (tag) {
    tag.textContent =
      session.role === "b2b"
        ? "B2B dealer portal"
        : session.role === "b2c"
          ? "Home design portal"
          : "Ops · Design · Cut optimizer";
  }
  const quotesTab = document.getElementById("portal-quotes-tab");
  if (quotesTab) quotesTab.hidden = session.role !== "b2b" && !isStaffRole(session.role);
}

function enterApp(session) {
  if (els.authScreen) els.authScreen.hidden = true;
  if (els.appShell) els.appShell.hidden = false;
  applyRoleChrome(session);
  const home = roleMeta(session.role).portal === "ops" ? "ops" : "portal";
  // Staff land on ops; still can open planner
  const start = isStaffRole(session.role) ? "ops" : home;
  switchView(start);
}

function showAuth() {
  if (els.authScreen) els.authScreen.hidden = false;
  if (els.appShell) els.appShell.hidden = true;
}

function bindAuth() {
  document.querySelectorAll("[data-auth-flow]").forEach((btn) => {
    btn.addEventListener("click", () => {
      authFlow = /** @type {'staff'|'b2b'|'b2c'} */ (btn.dataset.authFlow);
      document.querySelectorAll("[data-auth-flow]").forEach((b) => {
        b.classList.toggle("active", b === btn);
      });
      const hint = document.getElementById("auth-flow-hint");
      if (hint) {
        hint.textContent =
          authFlow === "b2b"
            ? "Wholesale dealers — quotes, offers, custom requests, AR preview."
            : authFlow === "b2c"
              ? "Home customers — offers, custom design requests, in-home AR preview."
              : "Shop floor & office — CRM, quotes, inventory, waste, production.";
      }
    });
  });

  document.getElementById("auth-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const session = await login(String(fd.get("email")), String(fd.get("password")), authFlow);
      toast(`Signed in as ${session.name}`);
      enterApp(session);
    } catch (err) {
      toast(err.message || "Login failed.");
    }
  });

  document.getElementById("btn-logout")?.addEventListener("click", async () => {
    await logout();
    showAuth();
    toast("Logged out.");
  });
}

/**
 * Load panel parts from a product BOM into the cut planner.
 * @param {Array<{name:string,w:number,h:number,qty:number}>} parts
 * @param {{jobName?:string,jobNotes?:string,thickness?:number}} [meta]
 */
function receivePartsFromMaster(parts, meta = {}) {
  editingId = null;
  packResult = null;
  currentResult = null;
  setParts(parts);
  if (meta.jobName) els.jobName.value = meta.jobName;
  if (meta.jobNotes) els.jobNotes.value = meta.jobNotes;
  if (meta.thickness != null && Number(meta.thickness) > 0) {
    els.thickness.value = meta.thickness;
  }
  switchView("planner");
  renderCurrent();
}

/* ---------- Events ---------- */

function bind() {
  bindAuth();

  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchView(btn.dataset.view));
  });

  els.btnAddPart.addEventListener("click", () => addPartRow());
  els.btnOptimize.addEventListener("click", runOptimize);
  els.btnSave.addEventListener("click", openSaveDialog);
  els.btnPrint.addEventListener("click", () => {
    if (!packResult?.sheets?.length) {
      toast("Generate a layout before printing.");
      return;
    }
    window.print();
  });

  document.getElementById("btn-save-offcuts")?.addEventListener("click", async () => {
    if (!packResult?.leftovers?.length) {
      toast("No leftovers to save.");
      return;
    }
    const sheetW = Number(els.sheetW.value);
    const sheetH = Number(els.sheetH.value);
    const sheets = packResult.sheets?.length || 1;
    const sheetArea = Number(packResult.totalSheetArea) || sheetW * sheetH * sheets;
    const usedArea = Number(packResult.usedArea) || 0;
    try {
      const { log, offcuts } = await recordCutWaste({
        jobName: els.jobName.value || "Cut job",
        sheetArea,
        usedArea,
        leftovers: packResult.leftovers,
        unit: els.unit.value,
        color: "",
        thicknessMm: Number(els.thickness.value) || 18,
        layoutId: currentResult?.id || null,
        rack: "R-OFF",
        shelf: "S1",
      });
      toast(
        `Logged ${log.wastePct.toFixed(1)}% waste (target ${log.targetPct}%). Saved ${offcuts.length} offcuts to R-OFF/S1.`
      );
    } catch (err) {
      toast(err.message || "Could not save offcuts.");
    }
  });

  document.getElementById("crm-type-filter")?.addEventListener("change", () => showOpsView("crm"));

  els.saveForm.addEventListener("submit", handleSave);
  document.getElementById("save-cancel").addEventListener("click", () => {
    els.saveDialog.close();
  });

  els.unit.addEventListener("change", () => {
    const p = presetForUnit(els.unit.value);
    els.sheetW.value = p.w;
    els.sheetH.value = p.h;
    els.kerf.value = p.kerf;
    els.thickness.value = p.thickness;
  });

  els.sheetTabs.addEventListener("click", (e) => {
    const tab = e.target.closest("[data-sheet]");
    if (!tab) return;
    activeSheetIndex = Number(tab.dataset.sheet);
    renderCurrent();
  });

  document.querySelectorAll(".mode-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".mode-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      viewMode = btn.dataset.mode;
      renderCurrent();
    });
  });

  els.librarySearch.addEventListener("input", () => {
    clearTimeout(els.librarySearch._t);
    els.librarySearch._t = setTimeout(refreshLibrary, 180);
  });

  els.libraryList.addEventListener("click", (e) => {
    const item = e.target.closest("[data-id]");
    if (item) showLibraryDetail(item.dataset.id);
  });

  window.addEventListener("resize", () => {
    if (viewMode === "3d" && packResult?.sheets?.length) renderCurrent();
  });

  setParts([
    { name: "Side panel", w: 24, h: 30, qty: 2 },
    { name: "Shelf", w: 22, h: 12, qty: 3 },
    { name: "Door", w: 15, h: 28, qty: 2 },
    { name: "Back rail", w: 36, h: 4, qty: 2 },
  ]);

  initMaster({
    onToast: toast,
    onSendToPlanner: receivePartsFromMaster,
  });

  initBizUi({
    onToast: toast,
    onSendToPlanner: receivePartsFromMaster,
  });

  initAuth().then((session) => {
    if (session) enterApp(session);
    else showAuth();
  });
}

bind();
