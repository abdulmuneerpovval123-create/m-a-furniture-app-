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
  listUsers,
  listB2bProfiles,
  saveB2bProfile,
  findUserByEmail,
  saveUser,
  listLibraryItems,
  saveLibraryItem,
  deleteLibraryItem,
  getLibraryItem,
  ensureLibrarySeed,
  LIBRARY_CATEGORIES,
} from "./biz-db.js";
import {
  getSession,
  isStaffRole,
  getAdminQueues,
  approveB2bUser,
  rejectB2bUser,
  approveStaffLogin,
  registerStaffRequest,
  hashPassword,
  verifyMasterPassword,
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
  bindDesign2dDrag,
} from "./designer.js";
import {
  mountCabinet3d,
  disposeCabinet3d,
  getPreferredDoorsOpen,
  setPreferredDoorsOpen,
} from "./design-3d.js";
import {
  getPricingRules,
  savePricingRules,
  calculateFurniturePrice,
  formatInr,
  defaultPricingRules,
} from "./pricing-engine.js";
import { getEmailNotifyConfig, saveEmailNotifyConfig } from "./notify-email.js";

/** @type {(msg: string) => void} */
let toast = (m) => console.log(m);
/** @type {(parts: object[], meta?: object) => void} */
let sendToPlanner = () => {};

let opsTab = "crm";
let portalTab = "offers";
/** @type {object[]} */
let designComponents = [];
/** @type {Awaited<ReturnType<typeof mountCabinet3d>> | null} */
let design3dApi = null;
/** @type {ReturnType<typeof drawElevation2d>} */
let design2dLayout = null;
let disposeDesignDrag = null;
let design3dMountToken = 0;
/** @type {string} */
let pendingLibImageData = "";
/** @type {string} */
let pendingLibImageName = "";
/** @type {object | null} */
let lastDesignSpec = null;

export function initBizUi(opts = {}) {
  toast = opts.onToast || toast;
  sendToPlanner = opts.onSendToPlanner || sendToPlanner;
  bindOpsTabs();
  bindPortalTabs();
  bindDesigner();
  bindForms();
  ensureLibrarySeed().then(() => populateDesignLibrarySelects()).catch(() => {});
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
  if (tab === "pricing") await renderPricing();
  if (tab === "library") await renderLibrary();
  if (tab === "b2b") await renderB2bAccess();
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

  document.getElementById("email-notify-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await saveEmailNotifyConfig({
        adminEmail: fd.get("adminEmail"),
        provider: fd.get("provider"),
        web3formsAccessKey: fd.get("web3formsAccessKey"),
      });
      toast("Email notification settings saved.");
    } catch (err) {
      toast(err.message || "Save failed.");
    }
  });

  document.getElementById("pricing-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const rules = formToPricingRules(e.target);
      await savePricingRules(rules);
      toast("Pricing rules saved.");
      renderPricingPreview();
      try {
        const { refreshConfigurator } = await import("./configurator.js");
        await refreshConfigurator();
      } catch {
        /* configurator optional */
      }
    } catch (err) {
      toast(err.message || "Pricing save failed.");
    }
  });

  document.getElementById("pricing-preview-btn")?.addEventListener("click", () => renderPricingPreview());

  document.getElementById("quote-auto-price")?.addEventListener("click", async () => {
    try {
      const price = await priceFromDesignStudio();
      const rate = document.getElementById("quote-line-rate");
      if (rate) rate.value = String(price.total);
      toast(`Auto-priced ${formatInr(price.total)}`);
    } catch (err) {
      toast(err.message || "Auto-price failed.");
    }
  });

  document.getElementById("quote-customer")?.addEventListener("change", async (e) => {
    const id = e.target.value;
    const customers = await listCustomers();
    const c = customers.find((x) => x.id === id);
    const disc = document.getElementById("quote-discount");
    if (!disc || !c) return;
    if (c.type === "b2b") {
      const profiles = await listB2bProfiles();
      const p = profiles.find((x) => x.customerId === c.id);
      disc.value = String(p?.discountPct ?? 12);
    } else {
      disc.value = "0";
    }
  });

  document.getElementById("b2b-profile-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const users = await listUsers();
      const u = users.find((x) => x.id === fd.get("userId"));
      await saveB2bProfile({
        id: fd.get("id") || undefined,
        userId: fd.get("userId"),
        customerId: u?.customerId || "",
        company: fd.get("company"),
        discountPct: fd.get("discountPct"),
        creditLimit: fd.get("creditLimit"),
        catalogProductSkusText: fd.get("catalogProductSkusText"),
        canViewPrices: fd.get("canViewPrices") === "on",
        canPlaceOrders: fd.get("canPlaceOrders") === "on",
        canViewOffers: fd.get("canViewOffers") === "on",
        canUseDesignStudio: fd.get("canUseDesignStudio") === "on",
        notes: fd.get("notes"),
      });
      toast("B2B dealer profile saved.");
      e.target.reset();
      renderB2bAccess();
    } catch (err) {
      toast(err.message || "Profile save failed.");
    }
  });

  document.getElementById("b2b-creds-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await verifyMasterPassword(String(fd.get("masterPassword")));
      const user = await findUserByEmail(fd.get("email"));
      if (!user || user.role !== "b2b") throw new Error("B2B user not found for that email.");
      const salt = crypto.randomUUID().replace(/-/g, "").slice(0, 16);
      const passwordHash = await hashPassword(String(fd.get("password")), salt);
      await saveUser({ ...user, salt, passwordHash, status: "approved" });
      toast("Dealer credentials updated.");
      e.target.reset();
    } catch (err) {
      toast(err.message || "Credential update failed.");
    }
  });

  document.getElementById("library-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await saveLibraryItem({
        id: fd.get("id") || undefined,
        name: fd.get("name"),
        category: fd.get("category"),
        color: fd.get("color"),
        metadata: fd.get("metadata"),
        priceAdd: fd.get("priceAdd"),
        handleStyle: fd.get("handleStyle"),
        imageData: pendingLibImageData || undefined,
        imageName: pendingLibImageName || undefined,
      });
      e.target.reset();
      const idField = e.target.querySelector('[name="id"]');
      if (idField) idField.value = "";
      pendingLibImageData = "";
      pendingLibImageName = "";
      const preview = document.getElementById("lib-image-preview");
      if (preview) {
        preview.hidden = true;
        preview.innerHTML = "";
      }
      toast("Library item saved.");
      await renderLibrary();
      await populateDesignLibrarySelects();
    } catch (err) {
      toast(err.message || "Library save failed.");
    }
  });

  document.getElementById("lib-image-input")?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      pendingLibImageData = await fileToDataUrl(file);
      pendingLibImageName = file.name;
      const preview = document.getElementById("lib-image-preview");
      if (preview) {
        preview.hidden = false;
        preview.innerHTML = `<img alt="" src="${pendingLibImageData}" />`;
      }
    } catch {
      toast("Could not read image.");
    }
  });

  document.getElementById("lib-category")?.addEventListener("change", (e) => {
    const wrap = document.getElementById("lib-handle-style-wrap");
    if (wrap) wrap.hidden = e.target.value !== "hardware_handle";
  });

  document.getElementById("lib-filter")?.addEventListener("change", () => renderLibrary());
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function libraryCategoryLabel(id) {
  return LIBRARY_CATEGORIES.find((c) => c.id === id)?.label || id;
}

async function renderLibrary() {
  const el = document.getElementById("library-list");
  if (!el) return;
  await ensureLibrarySeed();
  const filter = document.getElementById("lib-filter")?.value || "";
  const rows = await listLibraryItems(filter);
  el.innerHTML = rows.length
    ? rows
        .map((item) => {
          const bg = item.imageData
            ? `background-image:url(${item.imageData})`
            : `background-color:${escapeHtml(item.color || "#888")}`;
          return `<article class="biz-card">
            <header>
              <strong><span class="lib-swatch" style="background:${escapeHtml(item.color || "#888")}"></span>${escapeHtml(item.name)}</strong>
              <span class="pill">${escapeHtml(libraryCategoryLabel(item.category))}</span>
            </header>
            <div class="lib-card-preview" style="${bg}"></div>
            <p class="muted">${escapeHtml(item.metadata || "No metadata")}</p>
            <p>Add-on ${formatInr(item.priceAdd || 0)}${item.handleStyle ? ` · style ${escapeHtml(item.handleStyle)}` : ""}</p>
            <div class="biz-card-actions">
              <button type="button" class="btn btn-sm" data-lib-edit="${item.id}">Edit</button>
              <button type="button" class="btn btn-sm btn-ghost" data-lib-del="${item.id}">Delete</button>
            </div>
          </article>`;
        })
        .join("")
    : `<p class="muted">No library items yet. Add Main Sheet, Back Sheet, Handles, or Edge Banding.</p>`;

  el.querySelectorAll("[data-lib-edit]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const item = await getLibraryItem(btn.dataset.libEdit);
      const form = document.getElementById("library-form");
      if (!item || !form) return;
      const set = (name, val) => {
        const el = form.querySelector(`[name="${name}"]`);
        if (el) el.value = val ?? "";
      };
      set("id", item.id);
      set("name", item.name);
      set("category", item.category);
      set("color", item.color || "#8b5a2b");
      set("metadata", item.metadata || "");
      set("priceAdd", item.priceAdd || 0);
      set("handleStyle", item.handleStyle || "");
      const wrap = document.getElementById("lib-handle-style-wrap");
      if (wrap) wrap.hidden = item.category !== "hardware_handle";
      pendingLibImageData = item.imageData || "";
      pendingLibImageName = item.imageName || "";
      const preview = document.getElementById("lib-image-preview");
      if (preview) {
        if (item.imageData) {
          preview.hidden = false;
          preview.innerHTML = `<img alt="" src="${item.imageData}" />`;
        } else {
          preview.hidden = true;
          preview.innerHTML = "";
        }
      }
      toast("Editing library item — save to update.");
    });
  });

  el.querySelectorAll("[data-lib-del]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("Delete this library item?")) return;
      await deleteLibraryItem(btn.dataset.libDel);
      toast("Library item deleted.");
      await renderLibrary();
      await populateDesignLibrarySelects();
    });
  });
}

async function populateDesignLibrarySelects() {
  const mains = await listLibraryItems("main_sheet");
  const backs = await listLibraryItems("back_sheet");
  const handles = await listLibraryItems("hardware_handle");
  fillLibSelect("des-main-sheet", mains, "Default finish");
  fillLibSelect("des-back-sheet", backs, "Default back");
  fillLibSelect("des-handle-lib", handles, "Use handle type below");
}

function fillLibSelect(id, rows, emptyLabel) {
  const sel = document.getElementById(id);
  if (!sel) return;
  const current = sel.value;
  sel.innerHTML =
    `<option value="">${escapeHtml(emptyLabel)}</option>` +
    rows
      .map(
        (r) =>
          `<option value="${escapeHtml(r.id)}">${escapeHtml(r.name)}${r.imageData ? " · img" : ""}</option>`
      )
      .join("");
  if (current && [...sel.options].some((o) => o.value === current)) sel.value = current;
}

function parseBands(text) {
  return String(text || "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [min, max, add, ...rest] = line.split(",").map((s) => s.trim());
      return { min: Number(min), max: Number(max), add: Number(add) || 0, label: rest.join(",") || undefined };
    })
    .filter((b) => Number.isFinite(b.min) && Number.isFinite(b.max));
}

function parseAddons(text) {
  return String(text || "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [id, label, add] = line.split(",").map((s) => s.trim());
      return { id, label: label || id, add: Number(add) || 0 };
    })
    .filter((r) => r.id);
}

function bandsToText(bands) {
  return (bands || []).map((b) => `${b.min},${b.max},${b.add}${b.label ? `,${b.label}` : ""}`).join("\n");
}

function addonsToText(rows) {
  return (rows || []).map((r) => `${r.id},${r.label},${r.add}`).join("\n");
}

function formToPricingRules(form) {
  const fd = new FormData(form);
  return {
    basePrice: Number(fd.get("basePrice")) || 0,
    unit: fd.get("unit") || "in",
    baseModels: parseBaseModels(fd.get("baseModelsText")),
    heightBands: parseBands(fd.get("heightBandsText")),
    widthBands: parseBands(fd.get("widthBandsText")),
    depthBands: parseBands(fd.get("depthBandsText")),
    depthPerUnit: {
      enabled: fd.get("depthPerEnabled") === "on",
      standard: Number(fd.get("depthStd")) || 0,
      rate: Number(fd.get("depthRate")) || 0,
      label: "Depth per unit",
    },
    heightPerUnit: {
      enabled: fd.get("heightPerEnabled") === "on",
      standard: Number(fd.get("heightStd")) || 0,
      rate: Number(fd.get("heightRate")) || 0,
      label: "Height per unit",
    },
    widthPerUnit: {
      enabled: fd.get("widthPerEnabled") === "on",
      standard: Number(fd.get("widthStd")) || 0,
      rate: Number(fd.get("widthRate")) || 0,
      label: "Width per unit",
    },
    materials: parseMaterials(fd.get("materialsText")),
    finishes: parseAddons(fd.get("finishesText")),
    hardwareBrands: parseBrands(fd.get("brandsText")),
    handles: parseAddons(fd.get("handlesText")),
    hinges: parseAddons(fd.get("hingesText")),
    softCloseAdd: Number(fd.get("softCloseAdd")) || 0,
    drawerSystems: parseAddons(fd.get("drawersText")),
  };
}

function parseBaseModels(text) {
  return String(text || "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [id, label, basePrice, doors, defaultW, defaultH, defaultD] = line.split(",").map((s) => s.trim());
      return {
        id,
        label: label || id,
        basePrice: Number(basePrice) || 0,
        doors: Number(doors) || 2,
        defaultW: Number(defaultW) || 36,
        defaultH: Number(defaultH) || 84,
        defaultD: Number(defaultD) || 18,
        unit: "in",
      };
    })
    .filter((r) => r.id);
}

function parseMaterials(text) {
  return String(text || "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [id, label, add, perSqFt] = line.split(",").map((s) => s.trim());
      return { id, label: label || id, add: Number(add) || 0, perSqFt: Number(perSqFt) || 0 };
    })
    .filter((r) => r.id);
}

function parseBrands(text) {
  return String(text || "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [id, label, hingeEach, channelEach, handleEach, softCloseAdd] = line.split(",").map((s) => s.trim());
      return {
        id,
        label: label || id,
        hingeEach: Number(hingeEach) || 0,
        channelEach: Number(channelEach) || 0,
        handleEach: Number(handleEach) || 0,
        softCloseAdd: Number(softCloseAdd) || 0,
      };
    })
    .filter((r) => r.id);
}

function baseModelsToText(rows) {
  return (rows || [])
    .map((r) => `${r.id},${r.label},${r.basePrice},${r.doors},${r.defaultW},${r.defaultH},${r.defaultD}`)
    .join("\n");
}

function materialsToText(rows) {
  return (rows || []).map((r) => `${r.id},${r.label},${r.add},${r.perSqFt || 0}`).join("\n");
}

function brandsToText(rows) {
  return (rows || [])
    .map((r) => `${r.id},${r.label},${r.hingeEach},${r.channelEach},${r.handleEach},${r.softCloseAdd}`)
    .join("\n");
}

async function priceFromDesignStudio(extra = {}) {
  const spec = await readDesignSpec();
  const session = getSession();
  const drawerCount = designComponents.filter((c) => c.type === "drawer").length;
  let discountPct = Number(extra.discountPct) || 0;
  if (session?.role === "b2b" && session.b2bProfile) {
    discountPct = Number(session.b2bProfile.discountPct) || 0;
  }
  const rules = await getPricingRules();
  return calculateFurniturePrice(
    {
      ...spec,
      drawerCount,
      softClose: spec.hingeType === "softclose",
      drawerSystem: drawerCount ? "softclose" : "standard",
      discountPct,
      libraryAddons: spec.libraryAddons || [],
      // Design Studio may not pick base model / brand — engine falls back to legacy fields
    },
    rules
  );
}

async function renderPricing() {
  const rules = await getPricingRules();
  const set = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.value = val;
  };
  const setCheck = (id, on) => {
    const el = document.getElementById(id);
    if (el) el.checked = !!on;
  };
  set("price-base", rules.basePrice);
  set("price-unit", rules.unit);
  set("price-base-models", baseModelsToText(rules.baseModels));
  set("price-height-bands", bandsToText(rules.heightBands));
  set("price-width-bands", bandsToText(rules.widthBands));
  set("price-depth-bands", bandsToText(rules.depthBands));
  set("price-depth-std", rules.depthPerUnit?.standard ?? 18);
  set("price-depth-rate", rules.depthPerUnit?.rate ?? 0);
  setCheck("price-depth-enabled", rules.depthPerUnit?.enabled !== false);
  set("price-height-std", rules.heightPerUnit?.standard ?? 80);
  set("price-height-rate", rules.heightPerUnit?.rate ?? 0);
  setCheck("price-height-enabled", rules.heightPerUnit?.enabled !== false);
  set("price-width-std", rules.widthPerUnit?.standard ?? 36);
  set("price-width-rate", rules.widthPerUnit?.rate ?? 0);
  setCheck("price-width-enabled", rules.widthPerUnit?.enabled !== false);
  set("price-materials", materialsToText(rules.materials));
  set("price-finishes", addonsToText(rules.finishes));
  set("price-brands", brandsToText(rules.hardwareBrands));
  set("price-handles", addonsToText(rules.handles));
  set("price-hinges", addonsToText(rules.hinges));
  set("price-softclose", rules.softCloseAdd);
  set("price-drawers", addonsToText(rules.drawerSystems));
  await renderPricingPreview();
}

async function renderPricingPreview() {
  const el = document.getElementById("pricing-preview");
  if (!el) return;
  try {
    const price = await priceFromDesignStudio();
    el.innerHTML = `<p><strong>${formatInr(price.total)}</strong></p>
      ${price.breakdown.map((b) => `<div class="biz-row">${escapeHtml(b.label)}: ${formatInr(b.amount)}</div>`).join("")}`;
  } catch {
    el.innerHTML = `<p class="muted">Unable to preview — check Design Studio values.</p>`;
  }
}

async function renderB2bAccess() {
  const users = (await listUsers()).filter((u) => u.role === "b2b");
  const sel = document.getElementById("b2b-user-select");
  if (sel) {
    sel.innerHTML =
      `<option value="">Select dealer user</option>` +
      users
        .map((u) => `<option value="${u.id}">${escapeHtml(u.name)} (${escapeHtml(u.email)}) · ${u.status}</option>`)
        .join("");
  }
  const list = document.getElementById("b2b-profile-list");
  if (!list) return;
  const profiles = await listB2bProfiles();
  list.innerHTML = profiles.length
    ? profiles
        .map(
          (p) => `<article class="biz-card">
        <header><strong>${escapeHtml(p.company || "Dealer")}</strong>
          <span class="pill pill-b2b">${p.discountPct}% off</span></header>
        <p>Credit ${formatInr(p.creditLimit)} · used ${formatInr(p.creditUsed)}</p>
        <p class="muted">Catalog: ${(p.catalogProductSkus || []).join(", ") || "(all / unset)"}</p>
        <p class="muted">Prices:${p.canViewPrices ? "yes" : "no"} · Orders:${p.canPlaceOrders ? "yes" : "no"} · Design:${p.canUseDesignStudio ? "yes" : "no"}</p>
        <button type="button" class="btn btn-sm mt" data-b2b-edit="${p.id}">Edit</button>
      </article>`
        )
        .join("")
    : `<p class="muted">No dealer profiles yet. Approve a B2B signup, then configure (e.g. Redwood Furniture).</p>`;

  list.querySelectorAll("[data-b2b-edit]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = profiles.find((x) => x.id === btn.dataset.b2bEdit);
      const form = document.getElementById("b2b-profile-form");
      if (!p || !form) return;
      form.id.value = p.id;
      form.userId.value = p.userId;
      form.company.value = p.company;
      form.discountPct.value = p.discountPct;
      form.creditLimit.value = p.creditLimit;
      form.catalogProductSkusText.value = (p.catalogProductSkus || []).join("\n");
      form.canViewPrices.checked = p.canViewPrices !== false;
      form.canPlaceOrders.checked = p.canPlaceOrders !== false;
      form.canViewOffers.checked = p.canViewOffers !== false;
      form.canUseDesignStudio.checked = p.canUseDesignStudio !== false;
      form.notes.value = p.notes || "";
    });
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
                ? `<button type="button" class="btn btn-sm btn-primary" data-staff-approve="${p.id}">Approve (master or email OTP)</button>`
                : `<span class="muted">Approved — staff can Continue</span>`
            }
          </div>
        </article>`
          )
          .join("")
      : `<p class="muted">No staff login requests.</p>`;
    staffEl.querySelectorAll("[data-staff-approve]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const master = document.getElementById("admin-master-password")?.value || "";
        const emailOtp = document.getElementById("admin-email-otp")?.value || "";
        try {
          const r = await approveStaffLogin(btn.dataset.staffApprove, master, emailOtp);
          const out = document.getElementById("last-staff-otp");
          if (out) {
            out.textContent = `Approved ${r.email}. Staff can click Continue on the login screen.`;
          }
          toast("Staff login approved.");
          renderSecurity();
        } catch (err) {
          toast(err.message || "Approval failed.");
        }
      });
    });
  }
  const cfg = await getEmailNotifyConfig();
  const emailEl = document.getElementById("notify-admin-email");
  const keyEl = document.getElementById("notify-web3-key");
  const provEl = document.getElementById("notify-provider");
  if (emailEl) emailEl.value = cfg.adminEmail || "";
  if (keyEl) keyEl.value = cfg.web3formsAccessKey || "";
  if (provEl) provEl.value = cfg.provider || "web3forms";
}

async function renderPortalOffers() {
  const session = getSession();
  if (session?.role === "b2b" && session.b2bProfile?.canViewOffers === false) {
    const el = document.getElementById("portal-offers");
    if (el) el.innerHTML = `<p class="muted">Offers are disabled for your dealer account. Contact Main Admin.</p>`;
    return;
  }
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

async function readDesignSpec() {
  const finishSel = document.getElementById("des-finish");
  const finishId = finishSel?.value || "oak";
  const finishMeta = finishPresets().find((f) => f.id === finishId);

  const mainId = document.getElementById("des-main-sheet")?.value || "";
  const backId = document.getElementById("des-back-sheet")?.value || "";
  const handleLibId = document.getElementById("des-handle-lib")?.value || "";
  const [mainItem, backItem, handleItem] = await Promise.all([
    mainId ? getLibraryItem(mainId) : null,
    backId ? getLibraryItem(backId) : null,
    handleLibId ? getLibraryItem(handleLibId) : null,
  ]);

  const handleType =
    handleItem?.handleStyle || document.getElementById("des-handle")?.value || "profile";

  const libraryAddons = [];
  for (const item of [mainItem, backItem, handleItem]) {
    if (item?.priceAdd) {
      libraryAddons.push({
        label: item.name,
        amount: Number(item.priceAdd) || 0,
      });
    }
  }

  lastDesignSpec = {
    width: Number(document.getElementById("des-w")?.value) || 600,
    height: Number(document.getElementById("des-h")?.value) || 720,
    depth: Number(document.getElementById("des-d")?.value) || 450,
    unit: document.getElementById("des-unit")?.value || "mm",
    handleType,
    hingeType: document.getElementById("des-hinge")?.value || "overlay",
    finishId,
    finish: finishMeta?.label || finishId,
    materialSpec: document.getElementById("des-material")?.value || "",
    doors: Number(document.getElementById("des-doors")?.value) || 2,
    components: designComponents,
    mainSheetId: mainId,
    backSheetId: backId,
    handleLibId,
    mainSheetImage: mainItem?.imageData || "",
    mainSheetColor: mainItem?.color || "",
    backSheetImage: backItem?.imageData || "",
    backSheetColor: backItem?.color || "",
    handleImage: handleItem?.imageData || "",
    handleColor: handleItem?.color || "",
    libraryAddons,
  };
  return lastDesignSpec;
}

function quickDesignSpecFor2d() {
  if (lastDesignSpec) {
    return {
      ...lastDesignSpec,
      width: Number(document.getElementById("des-w")?.value) || lastDesignSpec.width,
      height: Number(document.getElementById("des-h")?.value) || lastDesignSpec.height,
      depth: Number(document.getElementById("des-d")?.value) || lastDesignSpec.depth,
      unit: document.getElementById("des-unit")?.value || lastDesignSpec.unit,
      doors: Number(document.getElementById("des-doors")?.value) || lastDesignSpec.doors,
      components: designComponents,
    };
  }
  return {
    width: Number(document.getElementById("des-w")?.value) || 600,
    height: Number(document.getElementById("des-h")?.value) || 720,
    depth: Number(document.getElementById("des-d")?.value) || 450,
    unit: document.getElementById("des-unit")?.value || "mm",
    doors: Number(document.getElementById("des-doors")?.value) || 2,
    finishId: document.getElementById("des-finish")?.value || "oak",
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
      refreshDesignViews(true);
    });
  });
  el.querySelectorAll("[data-comp-field]").forEach((input) => {
    input.addEventListener("change", () => {
      const c = designComponents.find((x) => x.id === input.dataset.compId);
      if (!c) return;
      c[input.dataset.compField] = Number(input.value);
      refreshDesignViews(true);
    });
  });
}

async function refreshDesignViews(full3d = true) {
  const spec = await readDesignSpec();
  const c2 = document.getElementById("design-2d");
  const c3 = document.getElementById("design-3d");
  if (c2) design2dLayout = drawElevation2d(c2, spec, designComponents);
  if (full3d && c3) {
    const keepOpen = getPreferredDoorsOpen() || design3dApi?.isDoorsOpen?.();
    const token = ++design3dMountToken;
    design3dApi?.dispose?.();
    design3dApi = null;
    const api = await mountCabinet3d(c3, spec, designComponents, { keepDoorsOpen: keepOpen });
    if (token === design3dMountToken) design3dApi = api;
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
  updateDesignPrice();
}

async function updateDesignPrice() {
  const totalEl = document.getElementById("design-price-total");
  const brEl = document.getElementById("design-price-breakdown");
  if (!totalEl) return;
  try {
    const price = await priceFromDesignStudio();
    totalEl.textContent = formatInr(price.total);
    if (brEl) {
      brEl.innerHTML = price.breakdown
        .slice(0, 8)
        .map((b) => `${escapeHtml(b.label)}: ${formatInr(b.amount)}`)
        .join(" · ");
    }
  } catch {
    totalEl.textContent = "—";
  }
}

async function renderArPane() {
  const stage = document.getElementById("ar-stage");
  if (!stage) return;
  const spec = await readDesignSpec();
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
  if (canvas) await mountCabinet3d(canvas, spec, designComponents, { keepDoorsOpen: getPreferredDoorsOpen() });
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

  populateDesignLibrarySelects();

  // Seed one shelf + drawer for empty studio
  if (!designComponents.length) {
    readDesignSpec().then((spec) => {
      if (!designComponents.length) {
        designComponents = [newComponent("shelf", spec), newComponent("drawer", spec)];
        renderComponentEditor();
        refreshDesignViews(true);
      }
    });
  }

  document.querySelectorAll("[data-add-comp]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const spec = await readDesignSpec();
      designComponents.push(newComponent(btn.dataset.addComp, spec));
      setPreferredDoorsOpen(true);
      design3dApi?.setDoorsOpen?.(true);
      renderComponentEditor();
      refreshDesignViews(true);
    });
  });

  const designFieldIds = [
    "des-w",
    "des-h",
    "des-d",
    "des-unit",
    "des-handle",
    "des-hinge",
    "des-finish",
    "des-doors",
    "des-material",
    "des-main-sheet",
    "des-back-sheet",
    "des-handle-lib",
  ];
  designFieldIds.forEach((id) => {
    document.getElementById(id)?.addEventListener("change", () => refreshDesignViews(true));
    document.getElementById(id)?.addEventListener("input", () => {
      clearTimeout(bindDesigner._t);
      bindDesigner._t = setTimeout(() => refreshDesignViews(true), 200);
    });
  });

  document.getElementById("des-refresh")?.addEventListener("click", () => refreshDesignViews(true));
  document.getElementById("des-toggle-doors")?.addEventListener("click", () => {
    const open = design3dApi?.toggleDoors?.();
    toast(open ? "Doors opening" : "Doors closing");
  });

  document.getElementById("des-to-planner")?.addEventListener("click", async () => {
    const spec = await readDesignSpec();
    const panels = generatePanels(spec, designComponents);
    sendToPlanner(panels, {
      jobName: `Custom ${spec.width}×${spec.height}`,
      jobNotes: `Handle: ${spec.handleType}; hinge: ${spec.hingeType}; ${spec.materialSpec}`,
      thickness: 18,
    });
    toast("Panels sent to Cut Planner.");
  });

  document.getElementById("des-create-po")?.addEventListener("click", async () => {
    const spec = await readDesignSpec();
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
  setTimeout(() => {
    refreshDesignViews(true);
    const canvas = document.getElementById("design-2d");
    disposeDesignDrag?.();
    disposeDesignDrag = bindDesign2dDrag(
      canvas,
      () => ({ layout: design2dLayout, components: designComponents, spec: lastDesignSpec || quickDesignSpecFor2d() }),
      (comps, done) => {
        designComponents = comps;
        // Keep doors open while inspecting / editing interiors
        setPreferredDoorsOpen(true);
        design3dApi?.setDoorsOpen?.(true);
        if (!done) {
          const c2 = document.getElementById("design-2d");
          if (c2) design2dLayout = drawElevation2d(c2, quickDesignSpecFor2d(), designComponents);
          return;
        }
        refreshDesignViews(true);
        renderComponentEditor();
      }
    );
  }, 80);
  window.addEventListener("resize", () => design3dApi?.resize?.());
}

export async function refreshDesignStudio() {
  await populateDesignLibrarySelects();
  renderComponentEditor();
  await refreshDesignViews(true);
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
