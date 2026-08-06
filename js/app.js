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
  hasMainAdmin,
  bootstrapMainAdmin,
  completeAdminLogin,
  registerB2bDealer,
  registerB2cCustomer,
  registerStaffRequest,
  verifyOtpLogin,
  requestB2cOtp,
  peekB2cOtp,
  approveStaffLogin,
  approveB2bUser,
  rejectB2bUser,
  getAdminQueues,
  getPendingStaffLoginHint,
  completeStaffLoginIfApproved,
  approveStaffLoginByToken,
} from "./auth-rbac.js";
import {
  initBizUi,
  showOpsView,
  showPortalView,
  refreshDesignStudio,
} from "./biz-ui.js";
import { initConfigurator, refreshConfigurator } from "./configurator.js";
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
  viewConfigure: document.getElementById("view-configure"),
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
    configure: els.viewConfigure,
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
  if (name === "configure") refreshConfigurator();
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
  const secTab = document.getElementById("ops-security-tab");
  if (secTab) secTab.hidden = session.role !== "admin";
  const pricingTab = document.getElementById("ops-pricing-tab");
  if (pricingTab) pricingTab.hidden = session.role !== "admin";
  const b2bTab = document.getElementById("ops-b2b-tab");
  if (b2bTab) b2bTab.hidden = session.role !== "admin";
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

function setAuthMessage(msg) {
  const el = document.getElementById("auth-message");
  if (el) el.textContent = msg || "";
}

async function refreshAuthPanels() {
  const hasAdmin = await hasMainAdmin();
  const boot = document.getElementById("auth-bootstrap");
  const main = document.getElementById("auth-main");
  if (boot) boot.hidden = hasAdmin;
  if (main) main.hidden = !hasAdmin;
  updateFlowUi();
}

function updateFlowUi() {
  const hint = document.getElementById("auth-flow-hint");
  const showReg = document.getElementById("btn-show-register");
  const b2cOtp = document.getElementById("btn-b2c-otp");
  const masterField = document.getElementById("auth-master-field");
  const otpField = document.getElementById("auth-otp-field");
  const pwdField = document.getElementById("auth-password-field");

  if (hint) {
    hint.textContent =
      authFlow === "b2b"
        ? "Dealers may register here. Login stays blocked until Main Admin approval. No staff or B2C-only controls."
        : authFlow === "b2c"
          ? "Home customers: password or OTP. Access limited to offers and design tools."
          : "Staff need Main Admin OTP approval each login. Main Admin also enters Master Password.";
  }
  if (showReg) showReg.hidden = authFlow === "staff";
  if (b2cOtp) b2cOtp.hidden = authFlow !== "b2c";
  if (masterField) masterField.hidden = true;
  if (otpField) otpField.hidden = true;
  if (pwdField) pwdField.hidden = false;
  const pending = getPendingStaffLoginHint();
  if (pending?.pendingId && authFlow === "staff") {
    const form = document.getElementById("auth-form");
    if (form?.pendingId) form.pendingId.value = pending.pendingId;
    if (otpField) otpField.hidden = false;
    setAuthMessage("Enter the OTP from Main Admin to finish staff login.");
  }
}

function bindAuth() {
  document.querySelectorAll("[data-auth-flow]").forEach((btn) => {
    btn.addEventListener("click", () => {
      authFlow = /** @type {'staff'|'b2b'|'b2c'} */ (btn.dataset.authFlow);
      document.querySelectorAll("[data-auth-flow]").forEach((b) => {
        b.classList.toggle("active", b === btn);
      });
      document.getElementById("auth-register").hidden = true;
      document.getElementById("auth-main").hidden = false;
      updateFlowUi();
      setAuthMessage("");
    });
  });

  document.getElementById("bootstrap-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const session = await bootstrapMainAdmin({
        name: fd.get("name"),
        email: fd.get("email"),
        password: fd.get("password"),
        masterPassword: fd.get("masterPassword"),
      });
      toast("Main Admin created.");
      enterApp(session);
    } catch (err) {
      setAuthMessage(err.message || "Setup failed.");
    }
  });

  document.getElementById("btn-show-register")?.addEventListener("click", () => {
    document.getElementById("auth-main").hidden = true;
    document.getElementById("auth-register").hidden = false;
    document.getElementById("register-title").textContent =
      authFlow === "b2b" ? "B2B dealer registration" : "B2C customer registration";
    document.getElementById("reg-company-field").hidden = authFlow !== "b2b";
    document.getElementById("reg-gstin-field").hidden = authFlow !== "b2b";
    setAuthMessage("");
  });

  document.getElementById("btn-back-login")?.addEventListener("click", () => {
    document.getElementById("auth-register").hidden = true;
    document.getElementById("auth-main").hidden = false;
  });

  document.getElementById("register-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      if (authFlow === "b2b") {
        const r = await registerB2bDealer({
          name: fd.get("name"),
          email: fd.get("email"),
          password: fd.get("password"),
          company: fd.get("company"),
          phone: fd.get("phone"),
          gstin: fd.get("gstin"),
        });
        setAuthMessage(r.message);
      } else {
        await registerB2cCustomer({
          name: fd.get("name"),
          email: fd.get("email"),
          password: fd.get("password"),
          phone: fd.get("phone"),
        });
        setAuthMessage("Account created. You can sign in now.");
      }
      document.getElementById("auth-register").hidden = true;
      document.getElementById("auth-main").hidden = false;
      e.target.reset();
    } catch (err) {
      setAuthMessage(err.message || "Registration failed.");
    }
  });

  document.getElementById("btn-b2c-otp")?.addEventListener("click", async () => {
    const form = document.getElementById("auth-form");
    const email = form?.email?.value;
    if (!email) {
      setAuthMessage("Enter your email first.");
      return;
    }
    try {
      const r = await requestB2cOtp(email);
      form.pendingId.value = r.pendingId;
      document.getElementById("auth-password-field").hidden = true;
      document.getElementById("auth-otp-field").hidden = false;
      const code = await peekB2cOtp(r.pendingId);
      setAuthMessage(`${r.message} (channel code for this device: ${code})`);
    } catch (err) {
      setAuthMessage(err.message || "OTP request failed.");
    }
  });

  document.getElementById("auth-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const email = String(fd.get("email") || "");
    const password = String(fd.get("password") || "");
    const masterPassword = String(fd.get("masterPassword") || "");
    const otp = String(fd.get("otp") || "");
    const pendingId = String(fd.get("pendingId") || "");

    try {
      // OTP completion path
      if (otp && pendingId) {
        const session = await verifyOtpLogin(pendingId, otp);
        toast(`Signed in as ${session.name}`);
        enterApp(session);
        return;
      }

      // Admin completing master password step
      const masterField = document.getElementById("auth-master-field");
      if (masterField && !masterField.hidden && masterPassword) {
        const session = await completeAdminLogin(email, password, masterPassword);
        toast(`Signed in as ${session.name}`);
        enterApp(session);
        return;
      }

      const result = await login(email, password, authFlow);

      if (result.needsMaster) {
        masterField.hidden = false;
        setAuthMessage("Enter Master Password to unlock Main Admin controls.");
        return;
      }

      if (result.needsOtp) {
        e.target.pendingId.value = result.pendingId;
        document.getElementById("auth-otp-field").hidden = true;
        document.getElementById("btn-staff-continue").hidden = false;
        setAuthMessage(result.message);
        return;
      }

      if (result.session) {
        toast(`Signed in as ${result.session.name}`);
        enterApp(result.session);
      }
    } catch (err) {
      setAuthMessage(err.message || "Login failed.");
      toast(err.message || "Login failed.");
    }
  });

  document.getElementById("btn-staff-continue")?.addEventListener("click", async () => {
    const form = document.getElementById("auth-form");
    const pendingId = form?.pendingId?.value || getPendingStaffLoginHint()?.pendingId;
    if (!pendingId) {
      setAuthMessage("No pending staff login.");
      return;
    }
    try {
      const session = await completeStaffLoginIfApproved(pendingId);
      toast(`Signed in as ${session.name}`);
      enterApp(session);
    } catch (err) {
      setAuthMessage(err.message || "Not approved yet.");
    }
  });

  document.getElementById("btn-logout")?.addEventListener("click", async () => {
    await logout();
    showAuth();
    await refreshAuthPanels();
    toast("Logged out — session cleared.");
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

  initConfigurator({ onToast: toast });

  initAuth().then(async (session) => {
    await refreshAuthPanels();
    // Email approval deep link: ?staffApprove=ID&token=TOKEN
    const params = new URLSearchParams(window.location.search);
    const approveId = params.get("staffApprove");
    const token = params.get("token");
    if (approveId && token) {
      try {
        const r = await approveStaffLoginByToken(approveId, token);
        setAuthMessage(`Approved staff login for ${r.email}. They can click Continue on their device.`);
        toast("Staff login approved via email link.");
        history.replaceState({}, "", window.location.pathname);
      } catch (err) {
        setAuthMessage(err.message || "Approval link failed.");
      }
    }
    if (session) enterApp(session);
    else showAuth();
  });
}

bind();
