/**
 * Interactive Customer Configurator — step wizard, unit sync,
 * real-time pricing, shelf canvas, PDF/print receipt.
 */

import {
  getPricingRules,
  calculateFurniturePrice,
  formatInr,
  getBaseModel,
  modelDefaultsInUnit,
} from "./pricing-engine.js";
import { UNITS, convertDimensions, convertComponents, roundForUnit } from "./units.js";
import {
  drawElevation2d,
  bindDesign2dDrag,
  newComponent,
  applyShelfBayAndSnap,
} from "./designer.js";
import { printQuote, downloadQuotePdf } from "./quote-pdf.js";
import { getSession } from "./auth-rbac.js";

/** @type {(msg: string) => void} */
let toast = (m) => console.log(m);

const state = {
  step: 1,
  unit: "in",
  baseModelId: "wardrobe_3",
  width: 54,
  height: 84,
  depth: 18,
  materialId: "ply18",
  finishId: "matte",
  hardwareBrandId: "ebco",
  softClose: true,
  components: [],
};

/** @type {ReturnType<typeof drawElevation2d>} */
let cfgLayout = null;
let disposeCfgDrag = null;
/** @type {object | null} */
let lastPrice = null;
/** @type {object | null} */
let cachedRules = null;

export function initConfigurator(opts = {}) {
  toast = opts.onToast || toast;
  bindConfiguratorUi();
  refreshConfigurator().catch((e) => console.warn(e));
}

export async function refreshConfigurator() {
  cachedRules = await getPricingRules();
  fillSelects(cachedRules);
  syncFormFromState();
  updateStepUi();
  await recalcAndRender();
}

function $(id) {
  return document.getElementById(id);
}

function bindConfiguratorUi() {
  document.querySelectorAll("[data-cfg-step-btn]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.step = Number(btn.dataset.cfgStepBtn) || 1;
      updateStepUi();
      recalcAndRender();
    });
  });

  $("cfg-next")?.addEventListener("click", () => {
    state.step = Math.min(7, state.step + 1);
    updateStepUi();
    recalcAndRender();
  });
  $("cfg-prev")?.addEventListener("click", () => {
    state.step = Math.max(1, state.step - 1);
    updateStepUi();
  });

  $("cfg-model")?.addEventListener("change", (e) => {
    state.baseModelId = e.target.value;
    const model = getBaseModel(cachedRules, state.baseModelId);
    const defs = modelDefaultsInUnit(model, state.unit);
    if (defs) {
      state.width = roundForUnit(defs.width, state.unit);
      state.height = roundForUnit(defs.height, state.unit);
      state.depth = roundForUnit(defs.depth, state.unit);
      syncFormFromState();
    }
    // Seed shelves if empty
    if (!state.components.length && defs) {
      const spec = readSpec();
      const shelf = newComponent("shelf", spec);
      applyShelfBayAndSnap(shelf, spec, []);
      state.components = [shelf];
    }
    recalcAndRender();
  });

  $("cfg-unit")?.addEventListener("change", (e) => {
    const to = e.target.value;
    const converted = convertDimensions(
      { width: state.width, height: state.height, depth: state.depth, unit: state.unit },
      to
    );
    state.components = convertComponents(state.components, state.unit, to);
    state.unit = converted.unit;
    state.width = converted.width;
    state.height = converted.height;
    state.depth = converted.depth;
    syncFormFromState();
    recalcAndRender();
    toast(`Units switched to ${UNITS.find((u) => u.id === to)?.label || to}`);
  });

  ["cfg-w", "cfg-h", "cfg-d"].forEach((id) => {
    $(id)?.addEventListener("input", () => {
      state.width = Number($("cfg-w")?.value) || state.width;
      state.height = Number($("cfg-h")?.value) || state.height;
      state.depth = Number($("cfg-d")?.value) || state.depth;
      clearTimeout(bindConfiguratorUi._t);
      bindConfiguratorUi._t = setTimeout(() => recalcAndRender(), 120);
    });
  });

  $("cfg-material")?.addEventListener("change", (e) => {
    state.materialId = e.target.value;
    recalcAndRender();
  });
  $("cfg-finish")?.addEventListener("change", (e) => {
    state.finishId = e.target.value;
    recalcAndRender();
  });
  $("cfg-brand")?.addEventListener("change", (e) => {
    state.hardwareBrandId = e.target.value;
    recalcAndRender();
  });
  $("cfg-softclose")?.addEventListener("change", (e) => {
    state.softClose = e.target.checked;
    recalcAndRender();
  });

  $("cfg-add-shelf")?.addEventListener("click", () => {
    const spec = readSpec();
    const shelf = newComponent("shelf", spec);
    applyShelfBayAndSnap(shelf, spec, state.components);
    state.components.push(shelf);
    recalcAndRender();
  });
  $("cfg-add-partition")?.addEventListener("click", () => {
    const spec = readSpec();
    state.components.push(newComponent("partition", spec));
    state.components
      .filter((c) => c.type === "shelf")
      .forEach((s) => applyShelfBayAndSnap(s, spec, state.components));
    recalcAndRender();
  });
  $("cfg-add-drawer")?.addEventListener("click", () => {
    state.components.push(newComponent("drawer", readSpec()));
    recalcAndRender();
  });

  $("cfg-print")?.addEventListener("click", () => {
    try {
      printQuote(buildQuotePayload());
    } catch (err) {
      toast(err.message || "Print failed");
    }
  });
  $("cfg-pdf")?.addEventListener("click", async () => {
    try {
      await downloadQuotePdf(buildQuotePayload());
      toast("PDF downloaded.");
    } catch (err) {
      toast(err.message || "PDF download failed");
    }
  });

  window.addEventListener("resize", () => {
    const canvas = $("cfg-canvas");
    if (canvas && state.step >= 4) {
      cfgLayout = drawElevation2d(canvas, readSpec(), state.components);
    }
  });
}

function fillSelects(rules) {
  fillOptions("cfg-model", rules.baseModels, state.baseModelId);
  fillOptions("cfg-material", rules.materials, state.materialId);
  fillOptions("cfg-finish", rules.finishes, state.finishId);
  fillOptions("cfg-brand", rules.hardwareBrands, state.hardwareBrandId);

  const unitSel = $("cfg-unit");
  if (unitSel && !unitSel.options.length) {
    UNITS.forEach((u) => {
      const opt = document.createElement("option");
      opt.value = u.id;
      opt.textContent = u.label;
      unitSel.appendChild(opt);
    });
  }
  if (unitSel) unitSel.value = state.unit;
}

function fillOptions(id, rows, selected) {
  const sel = $(id);
  if (!sel || !rows) return;
  sel.innerHTML = rows
    .map((r) => `<option value="${r.id}">${escapeHtml(r.label)}${r.basePrice != null ? ` — ${formatInr(r.basePrice)}` : ""}</option>`)
    .join("");
  if (selected && [...sel.options].some((o) => o.value === selected)) sel.value = selected;
}

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function syncFormFromState() {
  if ($("cfg-model")) $("cfg-model").value = state.baseModelId;
  if ($("cfg-unit")) $("cfg-unit").value = state.unit;
  if ($("cfg-w")) $("cfg-w").value = String(state.width);
  if ($("cfg-h")) $("cfg-h").value = String(state.height);
  if ($("cfg-d")) $("cfg-d").value = String(state.depth);
  if ($("cfg-material")) $("cfg-material").value = state.materialId;
  if ($("cfg-finish")) $("cfg-finish").value = state.finishId;
  if ($("cfg-brand")) $("cfg-brand").value = state.hardwareBrandId;
  if ($("cfg-softclose")) $("cfg-softclose").checked = !!state.softClose;
  const unitLabel = UNITS.find((u) => u.id === state.unit)?.short || state.unit;
  document.querySelectorAll("[data-cfg-unit-label]").forEach((el) => {
    el.textContent = unitLabel;
  });
}

function updateStepUi() {
  document.querySelectorAll("[data-cfg-step]").forEach((pane) => {
    pane.hidden = Number(pane.dataset.cfgStep) !== state.step;
  });
  document.querySelectorAll("[data-cfg-step-btn]").forEach((btn) => {
    btn.classList.toggle("active", Number(btn.dataset.cfgStepBtn) === state.step);
  });
  const prev = $("cfg-prev");
  const next = $("cfg-next");
  if (prev) prev.disabled = state.step <= 1;
  if (next) next.textContent = state.step >= 7 ? "Review" : "Next";
  if (next) next.hidden = state.step >= 7;
}

function readSpec() {
  const model = getBaseModel(cachedRules, state.baseModelId);
  return {
    width: state.width,
    height: state.height,
    depth: state.depth,
    unit: state.unit,
    doors: model?.doors || 2,
    finishId: state.finishId,
    components: state.components,
  };
}

function buildPriceInput() {
  const model = getBaseModel(cachedRules, state.baseModelId);
  const session = getSession();
  let discountPct = 0;
  if (session?.role === "b2b" && session.b2bProfile) {
    discountPct = Number(session.b2bProfile.discountPct) || 0;
  }
  return {
    baseModelId: state.baseModelId,
    width: state.width,
    height: state.height,
    depth: state.depth,
    unit: state.unit,
    doors: model?.doors || 2,
    materialId: state.materialId,
    finishId: state.finishId,
    hardwareBrandId: state.hardwareBrandId,
    softClose: state.softClose,
    drawerCount: state.components.filter((c) => c.type === "drawer").length,
    discountPct,
  };
}

async function recalcAndRender() {
  if (!cachedRules) cachedRules = await getPricingRules();
  updatePriceUi();
  renderCfgCanvas(true);
}

function updatePriceUi() {
  const price = calculateFurniturePrice(buildPriceInput(), cachedRules);
  lastPrice = price;

  const totalEl = $("cfg-price-total");
  if (totalEl) totalEl.textContent = formatInr(price.total);

  const br = $("cfg-price-breakdown");
  if (br) {
    br.innerHTML = price.breakdown
      .map(
        (b) =>
          `<div class="biz-row cfg-price-row"><span>${escapeHtml(b.label)}</span><strong>${formatInr(b.amount)}</strong></div>`
      )
      .join("");
  }

  const summary = $("cfg-summary");
  if (summary) {
    const model = getBaseModel(cachedRules, state.baseModelId);
    const mat = cachedRules.materials?.find((m) => m.id === state.materialId);
    const fin = cachedRules.finishes?.find((f) => f.id === state.finishId);
    const brand = cachedRules.hardwareBrands?.find((h) => h.id === state.hardwareBrandId);
    summary.innerHTML = `
      <div class="biz-card">
        <p><strong>${escapeHtml(model?.label || "—")}</strong></p>
        <p class="muted">${state.width} × ${state.height} × ${state.depth} ${state.unit}</p>
        <p>${escapeHtml(mat?.label || "")} · ${escapeHtml(fin?.label || "")}</p>
        <p>${escapeHtml(brand?.label || "")}${state.softClose ? " · Soft-close" : ""}</p>
        <p>${state.components.filter((c) => c.type === "shelf").length} shelves ·
           ${state.components.filter((c) => c.type === "partition").length} partitions ·
           ${state.components.filter((c) => c.type === "drawer").length} drawers</p>
      </div>`;
  }
}

function renderCfgCanvas(rebind = false) {
  const canvas = $("cfg-canvas");
  if (!canvas) return;
  const spec = readSpec();
  cfgLayout = drawElevation2d(canvas, spec, state.components);
  if (!rebind && disposeCfgDrag) return;
  disposeCfgDrag?.();
  disposeCfgDrag = bindDesign2dDrag(
    canvas,
    () => ({ layout: cfgLayout, components: state.components, spec: readSpec() }),
    (comps) => {
      state.components = comps;
      cfgLayout = drawElevation2d(canvas, readSpec(), state.components);
      updatePriceUi();
    }
  );
}

function buildQuotePayload() {
  const rules = cachedRules || defaultEmptyRules();
  const model = getBaseModel(rules, state.baseModelId);
  const mat = rules.materials?.find((m) => m.id === state.materialId);
  const fin = rules.finishes?.find((f) => f.id === state.finishId);
  const brand = rules.hardwareBrands?.find((h) => h.id === state.hardwareBrandId);
  const session = getSession();
  const price = lastPrice || calculateFurniturePrice(buildPriceInput(), rules);
  const now = new Date();
  return {
    number: `Q-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}-${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}`,
    date: now.toLocaleString("en-IN"),
    customerName: session?.name || "Customer",
    modelLabel: model?.label,
    width: state.width,
    height: state.height,
    depth: state.depth,
    unit: state.unit,
    materialLabel: mat?.label,
    finishLabel: fin?.label,
    brandLabel: brand?.label,
    softClose: state.softClose,
    shelves: state.components.filter((c) => c.type === "shelf").length,
    breakdown: price.breakdown,
    total: price.total,
    notes: "",
  };
}

function defaultEmptyRules() {
  return { baseModels: [], materials: [], finishes: [], hardwareBrands: [] };
}
