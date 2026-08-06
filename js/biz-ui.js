/**
 * Business ops UI — CRM, quotes, billing, rack inventory, waste,
 * customer portal (requests, offers, AR).
 */

import {
  listCustomers,
  saveCustomer,
  deleteCustomer,
  listQuotes,
  saveQuote,
  invoiceFromQuote,
  listInvoices,
  saveInvoice,
  listSheetStock,
  saveSheetStock,
  deleteSheetStock,
  listOffcuts,
  listWasteLogs,
  getWasteTargetPct,
  setWasteTargetPct,
  recommendOffcutsForParts,
  listDesignRequests,
  saveDesignRequest,
  listOffers,
  saveOffer,
  listProductionOrders,
  createProductionOrder,
  saveDesign,
  listDesigns,
} from "./biz-db.js";
import { getSession, isStaffRole } from "./auth-rbac.js";
import {
  handleTypes,
  generatePanels,
  drawElevation2d,
  drawCabinet3d,
  canvasToDataUrl,
} from "./designer.js";

/** @type {(msg: string) => void} */
let toast = (m) => console.log(m);
/** @type {(parts: object[], meta?: object) => void} */
let sendToPlanner = () => {};

let opsTab = "crm";
let portalTab = "offers";

export function initBizUi(opts = {}) {
  toast = opts.onToast || toast;
  sendToPlanner = opts.onSendToPlanner || sendToPlanner;
  bindOpsTabs();
  bindPortalTabs();
  bindDesigner();
  bindForms();
}

export async function showOpsView(tab = opsTab) {
  opsTab = tab;
  document.querySelectorAll("[data-ops-tab]").forEach((b) => {
    b.classList.toggle("active", b.dataset.opsTab === tab);
  });
  document.querySelectorAll("[data-ops-pane]").forEach((p) => {
    p.hidden = p.dataset.opsPane !== tab;
  });
  if (tab === "crm") await renderCrm();
  if (tab === "quotes") await renderQuotes();
  if (tab === "billing") await renderBilling();
  if (tab === "inventory") await renderInventory();
  if (tab === "waste") await renderWaste();
  if (tab === "orders") await renderOrders();
}

export async function showPortalView(tab = portalTab) {
  portalTab = tab;
  const session = getSession();
  document.querySelectorAll("[data-portal-tab]").forEach((b) => {
    b.classList.toggle("active", b.dataset.portalTab === tab);
  });
  document.querySelectorAll("[data-portal-pane]").forEach((p) => {
    p.hidden = p.dataset.portalPane !== tab;
  });
  const hello = document.getElementById("portal-hello");
  if (hello && session) {
    const kind = session.role === "b2b" ? "B2B dealer" : session.role === "b2c" ? "Home customer" : "Team";
    hello.textContent = `${session.name} · ${kind}`;
  }
  if (tab === "offers") await renderPortalOffers();
  if (tab === "requests") await renderPortalRequests();
  if (tab === "ar") renderArPane();
  if (tab === "quotes" && session?.role === "b2b") await renderPortalQuotes();
}

function bindOpsTabs() {
  document.querySelectorAll("[data-ops-tab]").forEach((btn) => {
    btn.addEventListener("click", () => showOpsView(btn.dataset.opsTab));
  });
}

function bindPortalTabs() {
  document.querySelectorAll("[data-portal-tab]").forEach((btn) => {
    btn.addEventListener("click", () => showPortalView(btn.dataset.portalTab));
  });
}

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function money(n) {
  return `₹${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

function bindForms() {
  document.getElementById("crm-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await saveCustomer({
        id: fd.get("id") || undefined,
        type: fd.get("type"),
        name: fd.get("name"),
        phone: fd.get("phone"),
        email: fd.get("email"),
        company: fd.get("company"),
        gstin: fd.get("gstin"),
        notes: fd.get("notes"),
      });
      e.target.reset();
      e.target.querySelector('[name="id"]').value = "";
      toast("Customer saved.");
      renderCrm();
    } catch (err) {
      toast(err.message || "Save failed.");
    }
  });

  document.getElementById("quote-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const customers = await listCustomers();
      const cust = customers.find((c) => c.id === fd.get("customerId"));
      const discountPct = cust?.type === "b2b" ? Number(fd.get("discountPct") || 12) : Number(fd.get("discountPct") || 0);
      await saveQuote({
        customerId: fd.get("customerId"),
        customerType: cust?.type || "b2c",
        status: "sent",
        discountPct,
        taxPct: Number(fd.get("taxPct") || 18),
        notes: fd.get("notes"),
        validUntil: fd.get("validUntil"),
        lines: [
          {
            desc: String(fd.get("lineDesc") || "Furniture supply"),
            qty: Number(fd.get("lineQty") || 1),
            rate: Number(fd.get("lineRate") || 0),
          },
        ],
      });
      e.target.reset();
      toast("Quotation created.");
      renderQuotes();
    } catch (err) {
      toast(err.message || "Quote failed.");
    }
  });

  document.getElementById("sheet-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await saveSheetStock(Object.fromEntries(fd.entries()));
      e.target.reset();
      toast("Sheet stock saved.");
      renderInventory();
    } catch (err) {
      toast(err.message || "Inventory save failed.");
    }
  });

  document.getElementById("waste-target-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    await setWasteTargetPct(fd.get("targetPct"));
    toast("Waste target updated.");
    renderWaste();
  });

  document.getElementById("request-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const session = getSession();
    try {
      await saveDesignRequest({
        customerId: session?.customerId || "",
        customerName: session?.name || fd.get("customerName"),
        title: fd.get("title"),
        description: fd.get("description"),
        room: fd.get("room"),
        budget: fd.get("budget"),
      });
      e.target.reset();
      toast("Custom design request submitted. We’ll notify you of updates.");
      renderPortalRequests();
    } catch (err) {
      toast(err.message || "Request failed.");
    }
  });

  document.getElementById("offer-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await saveOffer({
        title: fd.get("title"),
        body: fd.get("body"),
        audience: fd.get("audience"),
        validUntil: fd.get("validUntil"),
        active: true,
      });
      e.target.reset();
      toast("Offer published — customers will see it in their portal.");
      if (opsTab === "crm") renderCrm();
    } catch (err) {
      toast(err.message || "Offer failed.");
    }
  });
}

async function renderCrm() {
  const list = document.getElementById("crm-list");
  const filter = document.getElementById("crm-type-filter")?.value || "";
  if (!list) return;
  const rows = await listCustomers(filter);
  const requests = await listDesignRequests();
  list.innerHTML = rows.length
    ? rows
        .map(
          (c) => `<article class="biz-card">
        <header><strong>${escapeHtml(c.name)}</strong>
          <span class="pill pill-${c.type}">${c.type.toUpperCase()}</span></header>
        <p class="muted">${escapeHtml(c.company || "—")} · ${escapeHtml(c.phone || "")}</p>
        <p class="muted">${escapeHtml(c.email || "")}${c.gstin ? ` · GST ${escapeHtml(c.gstin)}` : ""}</p>
        <p>${escapeHtml(c.notes || "")}</p>
        <div class="biz-card-actions">
          <button type="button" class="btn btn-sm" data-crm-edit="${c.id}">Edit</button>
          <button type="button" class="btn btn-sm btn-ghost" data-crm-del="${c.id}">Delete</button>
        </div>
      </article>`
        )
        .join("")
    : `<p class="empty-body">No customers yet.</p>`;

  list.querySelectorAll("[data-crm-del]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("Delete customer?")) return;
      await deleteCustomer(btn.dataset.crmDel);
      renderCrm();
    });
  });
  list.querySelectorAll("[data-crm-edit]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const c = rows.find((x) => x.id === btn.dataset.crmEdit);
      if (!c) return;
      const form = document.getElementById("crm-form");
      if (!form) return;
      form.id.value = c.id;
      form.type.value = c.type;
      form.name.value = c.name;
      form.phone.value = c.phone;
      form.email.value = c.email;
      form.company.value = c.company;
      form.gstin.value = c.gstin;
      form.notes.value = c.notes;
    });
  });

  const reqBox = document.getElementById("crm-requests");
  if (reqBox) {
    reqBox.innerHTML = requests.length
      ? requests
          .slice(0, 8)
          .map(
            (r) => `<div class="biz-row">
          <div><strong>${escapeHtml(r.title)}</strong>
            <span class="muted"> · ${escapeHtml(r.customerName)} · ${escapeHtml(r.status)}</span>
            <p class="muted">${escapeHtml(r.description)}</p></div>
        </div>`
          )
          .join("")
      : `<p class="muted">No custom design requests.</p>`;
  }
}

async function renderQuotes() {
  const list = document.getElementById("quote-list");
  const sel = document.getElementById("quote-customer");
  const customers = await listCustomers();
  if (sel) {
    sel.innerHTML =
      `<option value="">Select customer</option>` +
      customers.map((c) => `<option value="${c.id}">${escapeHtml(c.name)} (${c.type})</option>`).join("");
  }
  if (!list) return;
  const quotes = await listQuotes();
  list.innerHTML = quotes.length
    ? quotes
        .map(
          (q) => `<article class="biz-card">
        <header><strong>${escapeHtml(q.number)}</strong>
          <span class="pill">${escapeHtml(q.status)}</span></header>
        <p>${money(q.total)} · ${q.customerType?.toUpperCase()} · discount ${q.discountPct || 0}%</p>
        <p class="muted">${escapeHtml(q.notes || "")}</p>
        <div class="biz-card-actions">
          <button type="button" class="btn btn-sm" data-quote-bill="${q.id}">Create invoice</button>
        </div>
      </article>`
        )
        .join("")
    : `<p class="empty-body">No quotations yet.</p>`;

  list.querySelectorAll("[data-quote-bill]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      try {
        const inv = await invoiceFromQuote(btn.dataset.quoteBill);
        toast(`Invoice ${inv.number} created.`);
        showOpsView("billing");
      } catch (err) {
        toast(err.message || "Invoice failed.");
      }
    });
  });
}

async function renderBilling() {
  const list = document.getElementById("invoice-list");
  if (!list) return;
  const invoices = await listInvoices();
  list.innerHTML = invoices.length
    ? invoices
        .map(
          (inv) => `<article class="biz-card">
        <header><strong>${escapeHtml(inv.number)}</strong>
          <span class="pill pill-${inv.status === "paid" ? "b2c" : "b2b"}">${escapeHtml(inv.status)}</span></header>
        <p>${money(inv.total)} (tax ${money(inv.tax)})</p>
        <p class="muted">${escapeHtml(inv.notes || "")}</p>
        <div class="biz-card-actions">
          ${
            inv.status !== "paid"
              ? `<button type="button" class="btn btn-sm" data-inv-pay="${inv.id}">Mark paid</button>`
              : ""
          }
        </div>
      </article>`
        )
        .join("")
    : `<p class="empty-body">No invoices yet. Accept a quotation to bill.</p>`;

  list.querySelectorAll("[data-inv-pay]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const inv = invoices.find((x) => x.id === btn.dataset.invPay);
      if (!inv) return;
      inv.status = "paid";
      inv.paidAmount = inv.total;
      await saveInvoice(inv);
      toast("Invoice marked paid.");
      renderBilling();
    });
  });
}

async function renderInventory() {
  const list = document.getElementById("sheet-stock-list");
  if (!list) return;
  const rows = await listSheetStock();
  list.innerHTML = rows.length
    ? `<table class="biz-table"><thead><tr>
        <th>SKU</th><th>Color</th><th>Size (mm)</th><th>Qty</th><th>Rack</th><th>Shelf</th><th></th>
      </tr></thead><tbody>
      ${rows
        .map(
          (s) => `<tr>
          <td>${escapeHtml(s.sku)}<div class="muted">${escapeHtml(s.name)}</div></td>
          <td>${escapeHtml(s.color)}</td>
          <td>${s.widthMm}×${s.heightMm}×${s.thicknessMm}</td>
          <td>${s.qty}</td>
          <td>${escapeHtml(s.rack)}</td>
          <td>${escapeHtml(s.shelf)}</td>
          <td><button type="button" class="btn btn-sm btn-ghost" data-sheet-del="${s.id}">×</button></td>
        </tr>`
        )
        .join("")}
      </tbody></table>`
    : `<p class="empty-body">No sheet stock. Add color, size, rack &amp; shelf.</p>`;

  list.querySelectorAll("[data-sheet-del]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await deleteSheetStock(btn.dataset.sheetDel);
      renderInventory();
    });
  });
}

async function renderWaste() {
  const target = await getWasteTargetPct();
  const targetInput = document.querySelector('#waste-target-form [name="targetPct"]');
  if (targetInput) targetInput.value = target;

  const logs = await listWasteLogs();
  const offcuts = await listOffcuts("available");
  const logEl = document.getElementById("waste-log-list");
  const offEl = document.getElementById("offcut-list");
  const summary = document.getElementById("waste-summary");

  if (summary) {
    const avg =
      logs.length > 0 ? logs.reduce((s, l) => s + Number(l.wastePct || 0), 0) / logs.length : 0;
    const over = logs.filter((l) => l.overTarget).length;
    summary.innerHTML = `
      <div class="stat"><div class="stat-label">Target waste</div><div class="stat-value">${target}%</div></div>
      <div class="stat"><div class="stat-label">Avg actual</div><div class="stat-value">${avg.toFixed(1)}%</div></div>
      <div class="stat"><div class="stat-label">Jobs over target</div><div class="stat-value">${over}</div></div>
      <div class="stat"><div class="stat-label">Offcuts on rack</div><div class="stat-value">${offcuts.length}</div></div>`;
  }

  if (logEl) {
    logEl.innerHTML = logs.length
      ? logs
          .slice(0, 20)
          .map(
            (l) => `<div class="biz-row ${l.overTarget ? "warn-row" : ""}">
          <strong>${escapeHtml(l.jobName)}</strong>
          <span>waste ${l.wastePct.toFixed(1)}% (target ${l.targetPct}%)</span>
          <span class="muted">${new Date(l.createdAt).toLocaleString()} · ${l.leftoverCount} leftovers</span>
        </div>`
          )
          .join("")
      : `<p class="muted">Run Cut Planner → “Save leftovers to waste rack” to log usage.</p>`;
  }

  if (offEl) {
    offEl.innerHTML = offcuts.length
      ? offcuts
          .map(
            (o) => `<div class="leftover-card">
          <div class="dims">${o.width} × ${o.height} ${o.unit}</div>
          <div class="meta">${escapeHtml(o.color || "—")} · ${escapeHtml(o.rackShelf)} · ${escapeHtml(o.sourceJob || "")}</div>
        </div>`
          )
          .join("")
      : `<p class="muted">No stored offcuts.</p>`;
  }

  // Recommendations from sample / current planner parts if any
  const recEl = document.getElementById("offcut-recs");
  if (recEl) {
    const parts = collectPlannerParts();
    if (parts.length) {
      const recs = await recommendOffcutsForParts(parts, document.getElementById("unit")?.value || "mm");
      recEl.innerHTML = recs.length
        ? `<h3 class="section-title">Layout recommendations (reuse offcuts)</h3>` +
          recs
            .map(
              (r) => `<div class="biz-row"><strong>${escapeHtml(r.partName)}</strong> ${r.partW}×${r.partH}
              → ${r.candidates.map((c) => `${c.dims} @ ${c.location}`).join("; ")}</div>`
            )
            .join("")
        : `<p class="muted">No offcuts fit the current planner parts.</p>`;
    } else {
      recEl.innerHTML = `<p class="muted">Add parts in Cut Planner to see offcut reuse suggestions.</p>`;
    }
  }
}

function collectPlannerParts() {
  const rows = [...document.querySelectorAll("#parts-list .part-card")];
  return rows
    .map((row) => ({
      name: row.querySelector('[data-f="name"]')?.value || "Part",
      w: Number(row.querySelector('[data-f="w"]')?.value),
      h: Number(row.querySelector('[data-f="h"]')?.value),
    }))
    .filter((p) => p.w > 0 && p.h > 0);
}

async function renderOrders() {
  const list = document.getElementById("prod-order-list");
  if (!list) return;
  const orders = await listProductionOrders();
  list.innerHTML = orders.length
    ? orders
        .map(
          (o) => `<article class="biz-card">
        <header><strong>${escapeHtml(o.number)}</strong><span class="pill">${escapeHtml(o.status)}</span></header>
        <p>H ${o.height} · W ${o.width} · D ${o.depth} · handle: ${escapeHtml(o.handleType)}</p>
        ${o.picture3d ? `<img class="po-thumb" src="${o.picture3d}" alt="3D preview" />` : ""}
        <p class="muted">${escapeHtml(o.notes || "")}</p>
      </article>`
        )
        .join("")
    : `<p class="empty-body">No production orders. Create one from the Design Studio.</p>`;
}

async function renderPortalOffers() {
  const session = getSession();
  const audience = session?.role === "b2b" ? "b2b" : session?.role === "b2c" ? "b2c" : "all";
  const offers = await listOffers(audience);
  const el = document.getElementById("portal-offers");
  if (!el) return;
  el.innerHTML = offers.length
    ? offers
        .map(
          (o) => `<article class="biz-card offer-card">
        <header><strong>${escapeHtml(o.title)}</strong>
          <span class="pill">New offer</span></header>
        <p>${escapeHtml(o.body)}</p>
        <p class="muted">Valid until ${escapeHtml(o.validUntil || "—")}</p>
      </article>`
        )
        .join("")
    : `<p class="empty-body">No offers right now.</p>`;
}

async function renderPortalRequests() {
  const session = getSession();
  const el = document.getElementById("portal-requests");
  if (!el) return;
  const rows = await listDesignRequests(session?.customerId || "");
  el.innerHTML = rows.length
    ? rows
        .map(
          (r) => `<div class="biz-row">
        <strong>${escapeHtml(r.title)}</strong>
        <span class="pill">${escapeHtml(r.status)}</span>
        <p class="muted">${escapeHtml(r.room)} · budget ${escapeHtml(r.budget || "—")}</p>
        <p>${escapeHtml(r.description)}</p>
      </div>`
        )
        .join("")
    : `<p class="muted">You haven’t submitted a custom design request yet.</p>`;
}

async function renderPortalQuotes() {
  const el = document.getElementById("portal-quotes");
  if (!el) return;
  const session = getSession();
  const quotes = (await listQuotes()).filter((q) => q.customerId === session?.customerId);
  el.innerHTML = quotes.length
    ? quotes.map((q) => `<div class="biz-row"><strong>${q.number}</strong> ${money(q.total)} · ${q.status}</div>`).join("")
    : `<p class="muted">No dealer quotations yet — ask sales to issue one in Ops.</p>`;
}

function renderArPane() {
  const stage = document.getElementById("ar-stage");
  if (!stage) return;
  const spec = readDesignSpec();
  stage.innerHTML = `
    <div class="ar-room">
      <canvas id="ar-canvas" class="design-canvas" width="640" height="400"></canvas>
      <p class="hint">Place the unit in a room preview. On supported phones, use <strong>Open AR</strong> for in-home scale check (WebXR / Scene Viewer style).</p>
      <div class="settings-actions">
        <button type="button" id="ar-refresh" class="btn btn-block">Refresh preview</button>
        <button type="button" id="ar-open" class="btn btn-primary btn-block">Open AR (device)</button>
      </div>
    </div>`;
  const canvas = document.getElementById("ar-canvas");
  if (canvas) drawCabinet3d(canvas, spec);
  document.getElementById("ar-refresh")?.addEventListener("click", () => renderArPane());
  document.getElementById("ar-open")?.addEventListener("click", () => {
    // Practical AR entry: WebXR if available, else instructional deep-link pattern
    if (navigator.xr) {
      toast("WebXR available — use a headset/phone AR browser session with the 3D preview.");
    } else {
      toast("AR: open this page on a phone. Preview above is used for in-home scale reference; Scene Viewer / Quick Look can load exported GLB later.");
    }
    // Persist a simple AR intent flag for future native GLB hook
    sessionStorage.setItem("ma_ar_intent", JSON.stringify(spec));
  });
}

function readDesignSpec() {
  return {
    width: Number(document.getElementById("des-w")?.value) || 600,
    height: Number(document.getElementById("des-h")?.value) || 720,
    depth: Number(document.getElementById("des-d")?.value) || 450,
    unit: document.getElementById("des-unit")?.value || "mm",
    handleType: document.getElementById("des-handle")?.value || "profile",
    finish: document.getElementById("des-finish")?.value || "Oak",
    shelves: Number(document.getElementById("des-shelves")?.value) || 2,
    doors: Number(document.getElementById("des-doors")?.value) || 2,
  };
}

function bindDesigner() {
  const handleSel = document.getElementById("des-handle");
  if (handleSel && !handleSel.options.length) {
    handleTypes().forEach((h) => {
      const opt = document.createElement("option");
      opt.value = h.id;
      opt.textContent = h.label;
      handleSel.appendChild(opt);
    });
  }

  const refresh = () => {
    const spec = readDesignSpec();
    const c2 = document.getElementById("design-2d");
    const c3 = document.getElementById("design-3d");
    if (c2) drawElevation2d(c2, spec);
    if (c3) drawCabinet3d(c3, spec);
    const panels = generatePanels(spec);
    const bom = document.getElementById("design-bom");
    if (bom) {
      bom.innerHTML = panels
        .map((p) => `<div class="biz-row">${escapeHtml(p.name)} · ${p.w}×${p.h} · qty ${p.qty}</div>`)
        .join("");
    }
  };

  ["des-w", "des-h", "des-d", "des-unit", "des-handle", "des-finish", "des-shelves", "des-doors"].forEach(
    (id) => {
      document.getElementById(id)?.addEventListener("input", refresh);
      document.getElementById(id)?.addEventListener("change", refresh);
    }
  );

  document.getElementById("des-refresh")?.addEventListener("click", refresh);
  document.getElementById("des-to-planner")?.addEventListener("click", () => {
    const spec = readDesignSpec();
    const panels = generatePanels(spec);
    sendToPlanner(panels, {
      jobName: `Custom ${spec.width}×${spec.height}`,
      jobNotes: `Handle: ${spec.handleType}; finish: ${spec.finish}`,
      thickness: 18,
    });
    toast("Panels sent to Cut Planner.");
  });

  document.getElementById("des-create-po")?.addEventListener("click", async () => {
    const spec = readDesignSpec();
    const session = getSession();
    const c3 = document.getElementById("design-3d");
    const picture3d = c3 ? canvasToDataUrl(c3) : "";
    const design = await saveDesign({
      name: `Unit ${spec.width}×${spec.height}`,
      ...spec,
      panels: generatePanels(spec),
      thumbnail3d: picture3d,
      customerId: session?.customerId || null,
    });
    const po = await createProductionOrder({
      designId: design.id,
      customerId: session?.customerId || null,
      width: spec.width,
      height: spec.height,
      depth: spec.depth,
      handleType: spec.handleType,
      picture3d,
      notes: `Finish ${spec.finish}; ${spec.doors} door(s), ${spec.shelves} shelf(ves)`,
    });
    toast(`Production order ${po.number} created with H/W/handle + 3D picture.`);
  });

  // initial draw when view exists
  setTimeout(refresh, 50);
}

export async function refreshDesignStudio() {
  const btn = document.getElementById("des-refresh");
  btn?.click();
  const designs = await listDesigns();
  const el = document.getElementById("saved-designs");
  if (el) {
    el.innerHTML = designs.length
      ? designs
          .slice(0, 10)
          .map(
            (d) => `<div class="biz-row"><strong>${escapeHtml(d.name)}</strong>
          ${d.width}×${d.height}×${d.depth} · ${escapeHtml(d.handleType)}</div>`
          )
          .join("")
      : `<p class="muted">No saved designs yet.</p>`;
  }
}

export { isStaffRole };
