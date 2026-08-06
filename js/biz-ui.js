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
import {
  getSession,
  isStaffRole,
  getAdminQueues,
  approveB2bUser,
  rejectB2bUser,
  approveStaffLogin,
  registerStaffRequest,
} from "./auth-rbac.js";
import {
  handleTypes,
  hingeTypes,
  finishPresets,
  generatePanels,
  drawElevation2d,
  canvasToDataUrl,
  newComponent,
  computeInteriorMeasurements,
  hardwareSpec,
} from "./designer.js";
import { mountCabinet3d, disposeCabinet3d } from "./design-3d.js";

/** @type {(msg: string) => void} */
let toast = (m) => console.log(m);
/** @type {(parts: object[], meta?: object) => void} */
let sendToPlanner = () => {};

let opsTab = "crm";
let portalTab = "offers";
/** @type {object[]} */
let designComponents = [];
/** @type {ReturnType<typeof mountCabinet3d> | null} */
let design3dApi = null;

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
  if (tab === "security") await renderSecurity();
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

  document.getElementById("staff-create-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const master = document.getElementById("admin-master-password")?.value || "";
    try {
      await registerStaffRequest(
        { name: fd.get("name"), email: fd.get("email"), password: fd.get("password") },
        master
      );
      e.target.reset();
      toast("Staff account created.");
      renderSecurity();
    } catch (err) {
      toast(err.message || "Staff create failed.");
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
        .map((o) => {
          const hw = o.hardware || {};
          const interior = (o.interiorMeasurements || [])
            .slice(0, 6)
            .map((m) => `<li>${escapeHtml(m.name)}: ${escapeHtml(String(m.value))} ${escapeHtml(m.unit || "")}</li>`)
            .join("");
          return `<article class="biz-card">
        <header><strong>${escapeHtml(o.number)}</strong><span class="pill">${escapeHtml(o.status)}</span></header>
        <p><strong>Size</strong> H ${o.height} · W ${o.width} · D ${o.depth} ${escapeHtml(o.unit || "mm")}</p>
        <p><strong>Hardware</strong> handle ${escapeHtml(o.handleType)} · hinge ${escapeHtml(o.hingeType || hw.hingeType || "")}
          · hinges ×${hw.hingeQty ?? "—"} · handles ×${hw.handleQty ?? "—"} · runners ×${hw.runnerQty ?? "—"}</p>
        <p><strong>Material</strong> ${escapeHtml(o.materialSpec || hw.materialSpec || o.finish || "—")}</p>
        ${interior ? `<div><strong>Interior</strong><ul class="po-list">${interior}</ul></div>` : ""}
        <div class="po-shots">
          ${o.snapshot2d ? `<figure><img class="po-thumb" src="${o.snapshot2d}" alt="2D" /><figcaption>2D</figcaption></figure>` : ""}
          ${o.picture3d ? `<figure><img class="po-thumb" src="${o.picture3d}" alt="3D" /><figcaption>3D</figcaption></figure>` : ""}
        </div>
        <p class="muted">${escapeHtml(o.notes || "")}</p>
      </article>`;
        })
        .join("")
    : `<p class="empty-body">No production orders. Create one from the Design Studio.</p>`;
}

async function renderSecurity() {
  const session = getSession();
  if (session?.role !== "admin") {
    toast("Security panel is Main Admin only.");
    return;
  }
  const queues = await getAdminQueues();
  const b2bEl = document.getElementById("b2b-pending-list");
  const staffEl = document.getElementById("staff-otp-list");
  if (b2bEl) {
    b2bEl.innerHTML = queues.b2bPending.length
      ? queues.b2bPending
          .map(
            (u) => `<article class="biz-card">
          <header><strong>${escapeHtml(u.name)}</strong><span class="pill pill-b2b">B2B</span></header>
          <p class="muted">${escapeHtml(u.email)} · ${escapeHtml(u.company || "")}</p>
          <div class="biz-card-actions">
            <button type="button" class="btn btn-sm btn-primary" data-b2b-approve="${u.id}">Approve</button>
            <button type="button" class="btn btn-sm btn-ghost" data-b2b-reject="${u.id}">Reject</button>
          </div>
        </article>`
          )
          .join("")
      : `<p class="muted">No pending B2B registrations.</p>`;
    b2bEl.querySelectorAll("[data-b2b-approve]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const master = document.getElementById("admin-master-password")?.value || "";
        try {
          await approveB2bUser(btn.dataset.b2bApprove, master);
          toast("B2B dealer approved.");
          renderSecurity();
        } catch (err) {
          toast(err.message || "Approve failed.");
        }
      });
    });
    b2bEl.querySelectorAll("[data-b2b-reject]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const master = document.getElementById("admin-master-password")?.value || "";
        try {
          await rejectB2bUser(btn.dataset.b2bReject, master);
          toast("B2B registration rejected.");
          renderSecurity();
        } catch (err) {
          toast(err.message || "Reject failed.");
        }
      });
    });
  }
  if (staffEl) {
    staffEl.innerHTML = queues.staffLogins.length
      ? queues.staffLogins
          .map(
            (p) => `<article class="biz-card">
          <header><strong>${escapeHtml(p.name || p.email)}</strong>
            <span class="pill">${escapeHtml(p.status)}</span></header>
          <p class="muted">${escapeHtml(p.email)} · expires ${new Date(p.expiresAt).toLocaleString()}</p>
          <div class="biz-card-actions">
            ${
              p.status === "awaiting_admin"
                ? `<button type="button" class="btn btn-sm btn-primary" data-staff-approve="${p.id}">Approve &amp; show OTP</button>`
                : `<span class="muted">OTP already issued — staff must enter it</span>`
            }
          </div>
        </article>`
          )
          .join("")
      : `<p class="muted">No staff login requests.</p>`;
    staffEl.querySelectorAll("[data-staff-approve]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const master = document.getElementById("admin-master-password")?.value || "";
        try {
          const r = await approveStaffLogin(btn.dataset.staffApprove, master);
          const out = document.getElementById("last-staff-otp");
          if (out) {
            out.textContent = `OTP for ${r.email}: ${r.otp} (share securely; expires with the request).`;
          }
          toast("Staff OTP issued.");
          renderSecurity();
        } catch (err) {
          toast(err.message || "Approval failed.");
        }
      });
    });
  }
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

function readDesignSpec() {
  const finishSel = document.getElementById("des-finish");
  const finishId = finishSel?.value || "oak";
  const finishMeta = finishPresets().find((f) => f.id === finishId);
  return {
    width: Number(document.getElementById("des-w")?.value) || 600,
    height: Number(document.getElementById("des-h")?.value) || 720,
    depth: Number(document.getElementById("des-d")?.value) || 450,
    unit: document.getElementById("des-unit")?.value || "mm",
    handleType: document.getElementById("des-handle")?.value || "profile",
    hingeType: document.getElementById("des-hinge")?.value || "overlay",
    finishId,
    finish: finishMeta?.label || finishId,
    materialSpec: document.getElementById("des-material")?.value || "",
    doors: Number(document.getElementById("des-doors")?.value) || 2,
    components: designComponents,
  };
}

function renderComponentEditor() {
  const el = document.getElementById("des-components");
  if (!el) return;
  el.innerHTML = designComponents.length
    ? designComponents
        .map((c) => {
          if (c.type === "shelf") {
            return `<div class="biz-card comp-card" data-comp="${c.id}">
              <header><strong>Shelf</strong>
                <button type="button" class="btn btn-sm btn-ghost" data-comp-del="${c.id}">×</button></header>
              <label class="field"><span>Height from bottom</span>
                <input type="number" data-comp-field="yFromBottom" data-comp-id="${c.id}" value="${c.yFromBottom}" /></label>
              <label class="field mt"><span>Thickness</span>
                <input type="number" data-comp-field="thickness" data-comp-id="${c.id}" value="${c.thickness}" /></label>
            </div>`;
          }
          if (c.type === "drawer") {
            return `<div class="biz-card comp-card" data-comp="${c.id}">
              <header><strong>Drawer</strong>
                <button type="button" class="btn btn-sm btn-ghost" data-comp-del="${c.id}">×</button></header>
              <div class="field-row">
                <label class="field"><span>W</span><input type="number" data-comp-field="width" data-comp-id="${c.id}" value="${c.width}" /></label>
                <label class="field"><span>H</span><input type="number" data-comp-field="height" data-comp-id="${c.id}" value="${c.height}" /></label>
                <label class="field"><span>D</span><input type="number" data-comp-field="depth" data-comp-id="${c.id}" value="${c.depth}" /></label>
              </div>
              <label class="field mt"><span>Bottom from floor</span>
                <input type="number" data-comp-field="yFromBottom" data-comp-id="${c.id}" value="${c.yFromBottom}" /></label>
            </div>`;
          }
          return `<div class="biz-card comp-card" data-comp="${c.id}">
            <header><strong>Partition</strong>
              <button type="button" class="btn btn-sm btn-ghost" data-comp-del="${c.id}">×</button></header>
            <label class="field"><span>From left</span>
              <input type="number" data-comp-field="xFromLeft" data-comp-id="${c.id}" value="${c.xFromLeft}" /></label>
            <label class="field mt"><span>Thickness</span>
              <input type="number" data-comp-field="thickness" data-comp-id="${c.id}" value="${c.thickness}" /></label>
          </div>`;
        })
        .join("")
    : `<p class="muted">No interior components yet.</p>`;

  el.querySelectorAll("[data-comp-del]").forEach((btn) => {
    btn.addEventListener("click", () => {
      designComponents = designComponents.filter((c) => c.id !== btn.dataset.compDel);
      renderComponentEditor();
      refreshDesignViews();
    });
  });
  el.querySelectorAll("[data-comp-field]").forEach((input) => {
    input.addEventListener("change", () => {
      const c = designComponents.find((x) => x.id === input.dataset.compId);
      if (!c) return;
      c[input.dataset.compField] = Number(input.value);
      refreshDesignViews();
    });
  });
}

function refreshDesignViews() {
  const spec = readDesignSpec();
  const c2 = document.getElementById("design-2d");
  const c3 = document.getElementById("design-3d");
  if (c2) drawElevation2d(c2, spec, designComponents);
  if (c3) {
    design3dApi?.dispose?.();
    design3dApi = mountCabinet3d(c3, spec, designComponents);
  }
  const panels = generatePanels(spec, designComponents);
  const bom = document.getElementById("design-bom");
  if (bom) {
    bom.innerHTML = panels
      .map((p) => `<div class="biz-row">${escapeHtml(p.name)} · ${p.w}×${p.h} · qty ${p.qty}</div>`)
      .join("");
  }
  const meas = document.getElementById("design-measurements");
  if (meas) {
    const rows = computeInteriorMeasurements(spec, designComponents);
    meas.innerHTML = rows
      .map((m) => `<div class="biz-row">${escapeHtml(m.name)}: <strong>${escapeHtml(String(m.value))}</strong> ${escapeHtml(m.unit || "")}</div>`)
      .join("");
  }
}

function renderArPane() {
  const stage = document.getElementById("ar-stage");
  if (!stage) return;
  const spec = readDesignSpec();
  stage.innerHTML = `
    <div class="ar-room">
      <canvas id="ar-canvas" class="design-canvas design-canvas-3d"></canvas>
      <p class="hint">Orbit preview for in-home scale. On phones with WebXR, use Open AR.</p>
      <div class="settings-actions">
        <button type="button" id="ar-refresh" class="btn btn-block">Refresh preview</button>
        <button type="button" id="ar-open" class="btn btn-primary btn-block">Open AR (device)</button>
      </div>
    </div>`;
  const canvas = document.getElementById("ar-canvas");
  if (canvas) mountCabinet3d(canvas, spec, designComponents);
  document.getElementById("ar-refresh")?.addEventListener("click", () => renderArPane());
  document.getElementById("ar-open")?.addEventListener("click", () => {
    if (navigator.xr) toast("WebXR available on this device.");
    else toast("Open on a phone for AR placement. Preview above is the scale reference.");
    sessionStorage.setItem("ma_ar_intent", JSON.stringify(spec));
  });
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
  const hingeSel = document.getElementById("des-hinge");
  if (hingeSel && !hingeSel.options.length) {
    hingeTypes().forEach((h) => {
      const opt = document.createElement("option");
      opt.value = h.id;
      opt.textContent = h.label;
      hingeSel.appendChild(opt);
    });
  }
  const finishSel = document.getElementById("des-finish");
  if (finishSel && !finishSel.options.length) {
    finishPresets().forEach((f) => {
      const opt = document.createElement("option");
      opt.value = f.id;
      opt.textContent = f.label;
      finishSel.appendChild(opt);
    });
    finishSel.value = "walnut";
  }

  // Seed one shelf + drawer for empty studio
  if (!designComponents.length) {
    const spec = readDesignSpec();
    designComponents = [newComponent("shelf", spec), newComponent("drawer", spec)];
  }

  document.querySelectorAll("[data-add-comp]").forEach((btn) => {
    btn.addEventListener("click", () => {
      designComponents.push(newComponent(btn.dataset.addComp, readDesignSpec()));
      renderComponentEditor();
      refreshDesignViews();
    });
  });

  ["des-w", "des-h", "des-d", "des-unit", "des-handle", "des-hinge", "des-finish", "des-doors", "des-material"].forEach(
    (id) => {
      document.getElementById(id)?.addEventListener("change", refreshDesignViews);
      document.getElementById(id)?.addEventListener("input", () => {
        clearTimeout(bindDesigner._t);
        bindDesigner._t = setTimeout(refreshDesignViews, 200);
      });
    }
  );

  document.getElementById("des-refresh")?.addEventListener("click", refreshDesignViews);
  document.getElementById("des-toggle-doors")?.addEventListener("click", () => {
    const open = design3dApi?.toggleDoors?.();
    toast(open ? "Doors opening" : "Doors closing");
  });

  document.getElementById("des-to-planner")?.addEventListener("click", () => {
    const spec = readDesignSpec();
    const panels = generatePanels(spec, designComponents);
    sendToPlanner(panels, {
      jobName: `Custom ${spec.width}×${spec.height}`,
      jobNotes: `Handle: ${spec.handleType}; hinge: ${spec.hingeType}; ${spec.materialSpec}`,
      thickness: 18,
    });
    toast("Panels sent to Cut Planner.");
  });

  document.getElementById("des-create-po")?.addEventListener("click", async () => {
    const spec = readDesignSpec();
    const session = getSession();
    const c2 = document.getElementById("design-2d");
    const snapshot2d = c2 ? canvasToDataUrl(c2) : "";
    const picture3d = design3dApi?.snapshot?.() || "";
    const panels = generatePanels(spec, designComponents);
    const interiorMeasurements = computeInteriorMeasurements(spec, designComponents);
    const hardware = hardwareSpec(spec);
    const design = await saveDesign({
      name: `Unit ${spec.width}×${spec.height}`,
      ...spec,
      panels,
      components: designComponents,
      interiorMeasurements,
      snapshot2d,
      thumbnail3d: picture3d,
      customerId: session?.customerId || null,
    });
    const po = await createProductionOrder({
      designId: design.id,
      customerId: session?.customerId || null,
      width: spec.width,
      height: spec.height,
      depth: spec.depth,
      unit: spec.unit,
      handleType: spec.handleType,
      hingeType: spec.hingeType,
      finish: spec.finish,
      materialSpec: spec.materialSpec,
      panels,
      components: designComponents,
      interiorMeasurements,
      hardware,
      snapshot2d,
      picture3d,
      notes: `Doors ${spec.doors}; components ${designComponents.length}`,
    });
    toast(`Production order ${po.number} created with full specs.`);
  });

  renderComponentEditor();
  setTimeout(refreshDesignViews, 80);
  window.addEventListener("resize", () => design3dApi?.resize?.());
}

export async function refreshDesignStudio() {
  renderComponentEditor();
  refreshDesignViews();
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

export { isStaffRole, disposeCabinet3d };
