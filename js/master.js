/**
 * Product Master, Variants, Materials, BOM, Stock Control, Excel & Cloud UI.
 * Lists are paginated for catalogues of 1200+ products.
 */

import {
  searchMaterials,
  saveMaterial,
  getMaterial,
  deleteMaterial,
  searchProducts,
  saveProduct,
  getProduct,
  deleteProduct,
  listMaterials,
  listVariants,
  saveVariant,
  getVariant,
  deleteVariant,
  saveBomLine,
  deleteBomLine,
  getBomWithDetails,
  getCuttablePartsFromBom,
  getSetting,
  getStockOverview,
  recordStockMovement,
  listStockMovements,
  buildProductionPlan,
  runProduction,
  LIST_PAGE_SIZE,
} from "./master-db.js";
import { downloadExcel, downloadExcelTemplate, importExcelBuffer } from "./excel.js";
import {
  getCloudConfig,
  saveCloudConfig,
  isCloudConfigured,
  pushToCloud,
  pullFromCloud,
  testCloudConnection,
  getAuthUser,
  signInWithPassword,
  signUpWithPassword,
  signOut,
  applyEmbeddedCloudConfig,
} from "./cloud.js";

/** @type {(parts: object[], meta?: object) => void} */
let sendToPlanner = () => {};
/** @type {(msg: string) => void} */
let toast = (msg) => console.log(msg);

let selectedProductId = null;
let selectedMaterialId = null;
let selectedStockKey = null;
let masterTab = "products";
let productPage = 1;
let materialPage = 1;
let stockPage = 1;
/** @type {object | null} */
let lastProductionTicket = null;

export function initMaster({ onSendToPlanner, onToast }) {
  sendToPlanner = onSendToPlanner || sendToPlanner;
  toast = onToast || toast;
  bindMasterUi();
  applyEmbeddedCloudConfig()
    .then(() => {
      refreshCloudBadge();
    })
    .catch((err) => {
      console.warn("Supabase config apply failed:", err);
      refreshCloudBadge();
    });
}

export function showMasterView(tab = "products") {
  masterTab = tab;
  document.querySelectorAll(".master-tab").forEach((b) => {
    b.classList.toggle("active", b.dataset.masterTab === tab);
  });
  document.getElementById("master-products-pane").hidden = tab !== "products";
  document.getElementById("master-materials-pane").hidden = tab !== "materials";
  document.getElementById("master-stock-pane").hidden = tab !== "stock";
  document.getElementById("master-settings-pane").hidden = tab !== "settings";

  const productDetail = document.getElementById("product-detail");
  const materialDetail = document.getElementById("material-detail");
  const stockDetail = document.getElementById("stock-detail");

  productDetail.hidden = tab !== "products" && tab !== "settings";
  materialDetail.hidden = tab !== "materials";
  stockDetail.hidden = tab !== "stock";

  if (tab === "settings") {
    productDetail.hidden = false;
    materialDetail.hidden = true;
    stockDetail.hidden = true;
    productDetail.innerHTML = `
      <div class="empty-state settings-help">
        <p class="empty-title">Cloud &amp; Excel</p>
        <p class="empty-body">Export/import large catalogues (Materials, Products, Variants, BOM). Connect Supabase so stock and master data sync across devices.</p>
        <ol class="setup-steps">
          <li>Create a free project at <strong>supabase.com</strong></li>
          <li>SQL Editor → run <code>supabase/schema.sql</code> (includes variants + stock + auth RLS)</li>
          <li>Auth → Users → create staff users (or use Create account once)</li>
          <li>Paste Project URL + anon key → Save → Sign in → Test → Push local → cloud</li>
          <li>Deploy this app; set Site URL in Supabase Auth → URL Configuration</li>
        </ol>
      </div>`;
    loadSettingsForm();
  } else if (tab === "products") {
    if (selectedProductId) showProductDetail(selectedProductId);
    else productDetail.innerHTML = emptyProductDetail();
    refreshProductList();
  } else if (tab === "materials") {
    if (selectedMaterialId) showMaterialDetail(selectedMaterialId);
    else {
      materialDetail.innerHTML = `<div class="empty-state"><p class="empty-title">Select a material</p><p class="empty-body">Materials are the building blocks of every product BOM — sheets, hardware, edge banding, finishes.</p></div>`;
    }
    refreshMaterialList();
  } else if (tab === "stock") {
    stockDetail.innerHTML = `<div class="empty-state"><p class="empty-title">Stock control</p><p class="empty-body">Select a SKU to adjust quantity, set reorder level, or review recent movements.</p></div>`;
    refreshStockList();
  }
}

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function money(n) {
  const v = Number(n) || 0;
  return v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function stockBadge(qty, reorder) {
  const low = (qty || 0) <= (reorder || 0);
  return `<span class="stock-pill ${low ? "low" : "ok"}">${qty || 0}${low ? " · low" : ""}</span>`;
}

function renderPager(el, page, pageCount, total, onPage) {
  if (!el) return;
  if (total <= LIST_PAGE_SIZE) {
    el.innerHTML = total ? `<span class="hint">${total} item${total === 1 ? "" : "s"}</span>` : "";
    return;
  }
  el.innerHTML = `
    <button type="button" class="btn btn-sm" data-dir="-1" ${page <= 1 ? "disabled" : ""}>Prev</button>
    <span class="hint">Page ${page} / ${pageCount} · ${total} items</span>
    <button type="button" class="btn btn-sm" data-dir="1" ${page >= pageCount ? "disabled" : ""}>Next</button>
  `;
  el.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => onPage(page + Number(btn.dataset.dir)));
  });
}

function bindMasterUi() {
  document.querySelectorAll(".master-tab").forEach((btn) => {
    btn.addEventListener("click", () => showMasterView(btn.dataset.masterTab));
  });

  const debounce = (el, fn) => {
    el?.addEventListener("input", (e) => {
      clearTimeout(e.target._t);
      e.target._t = setTimeout(fn, 160);
    });
  };
  debounce(document.getElementById("product-search"), () => {
    productPage = 1;
    refreshProductList();
  });
  debounce(document.getElementById("material-search"), () => {
    materialPage = 1;
    refreshMaterialList();
  });
  debounce(document.getElementById("stock-search"), () => {
    stockPage = 1;
    refreshStockList();
  });

  document.getElementById("product-status-filter")?.addEventListener("change", () => {
    productPage = 1;
    refreshProductList();
  });
  document.getElementById("product-low-stock")?.addEventListener("change", () => {
    productPage = 1;
    refreshProductList();
  });
  document.getElementById("material-low-stock")?.addEventListener("change", () => {
    materialPage = 1;
    refreshMaterialList();
  });
  document.getElementById("stock-low-only")?.addEventListener("change", () => {
    stockPage = 1;
    refreshStockList();
  });

  document.getElementById("btn-new-product")?.addEventListener("click", () => openProductEditor());
  document.getElementById("btn-new-material")?.addEventListener("click", () => openMaterialEditor());

  document.getElementById("product-list")?.addEventListener("click", (e) => {
    const item = e.target.closest("[data-product-id]");
    if (item) showProductDetail(item.dataset.productId);
  });
  document.getElementById("material-list")?.addEventListener("click", (e) => {
    const item = e.target.closest("[data-material-id]");
    if (item) showMaterialDetail(item.dataset.materialId);
  });
  document.getElementById("stock-list")?.addEventListener("click", (e) => {
    const item = e.target.closest("[data-stock-kind]");
    if (item) showStockDetail(item.dataset.stockKind, item.dataset.stockId);
  });

  document.getElementById("btn-export-excel")?.addEventListener("click", async () => {
    try {
      await downloadExcel(`MA-Furniture-Master-${new Date().toISOString().slice(0, 10)}.xlsx`);
      toast("Excel file downloaded.");
    } catch (err) {
      toast(err.message || "Export failed.");
    }
  });
  document.getElementById("btn-excel-template")?.addEventListener("click", async () => {
    try {
      await downloadExcelTemplate();
      toast("Template downloaded.");
    } catch (err) {
      toast(err.message || "Could not download template.");
    }
  });
  document.getElementById("btn-import-excel")?.addEventListener("click", () => {
    document.getElementById("excel-file-input").click();
  });
  document.getElementById("excel-file-input")?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const mode = confirm(
      "OK = Merge with existing data (match by SKU)\nCancel = Replace ALL local Product Master / stock data with the file"
    )
      ? "merge"
      : "replace";
    if (mode === "replace" && !confirm("This will wipe local products, variants, materials, and BOM, then load the Excel file. Continue?")) {
      return;
    }
    try {
      const buffer = await file.arrayBuffer();
      const result = await importExcelBuffer(buffer, mode);
      toast(
        `Imported ${result.products} products, ${result.variants || 0} variants, ${result.materials} materials, ${result.bomLines} BOM lines.`
      );
      showMasterView(masterTab === "settings" ? "products" : masterTab);
    } catch (err) {
      console.error(err);
      toast(err.message || "Import failed.");
    }
  });

  document.getElementById("cloud-save-btn")?.addEventListener("click", saveSettings);
  document.getElementById("cloud-signin-btn")?.addEventListener("click", async () => {
    try {
      await saveSettings(false);
      const email = document.getElementById("supabase-email")?.value || "";
      const password = document.getElementById("supabase-password")?.value || "";
      if (!email || !password) {
        toast("Enter email and password.");
        return;
      }
      await signInWithPassword(email, password);
      const pwd = document.getElementById("supabase-password");
      if (pwd) pwd.value = "";
      toast("Signed in.");
      await refreshAuthUi();
      refreshCloudBadge();
    } catch (err) {
      toast(err.message || "Sign-in failed.");
    }
  });
  document.getElementById("cloud-signup-btn")?.addEventListener("click", async () => {
    try {
      await saveSettings(false);
      const email = document.getElementById("supabase-email")?.value || "";
      const password = document.getElementById("supabase-password")?.value || "";
      if (!email || !password) {
        toast("Enter email and password (min 6 characters).");
        return;
      }
      const data = await signUpWithPassword(email, password);
      if (data.session) {
        toast("Account created and signed in.");
      } else {
        toast("Account created. Confirm email if required, then sign in.");
      }
      const pwd = document.getElementById("supabase-password");
      if (pwd) pwd.value = "";
      await refreshAuthUi();
      refreshCloudBadge();
    } catch (err) {
      toast(err.message || "Sign-up failed.");
    }
  });
  document.getElementById("cloud-signout-btn")?.addEventListener("click", async () => {
    try {
      await signOut();
      toast("Signed out.");
      await refreshAuthUi();
      refreshCloudBadge();
    } catch (err) {
      toast(err.message || "Sign-out failed.");
    }
  });
  document.getElementById("cloud-test-btn")?.addEventListener("click", async () => {
    try {
      await saveSettings(false);
      const result = await testCloudConnection();
      toast(result?.email ? `Cloud OK · signed in as ${result.email}` : "Cloud connection OK.");
      await refreshAuthUi();
      refreshCloudBadge();
    } catch (err) {
      toast(err.message || "Connection failed.");
    }
  });
  document.getElementById("cloud-push-btn")?.addEventListener("click", async () => {
    try {
      const r = await pushToCloud();
      toast(
        `Pushed ${r.products} products, ${r.variants || 0} variants, ${r.materials} materials, ${r.bomLines} BOM, ${r.movements || 0} movements.`
      );
      loadSettingsForm();
      refreshCloudBadge();
    } catch (err) {
      toast(err.message || "Push failed.");
    }
  });
  document.getElementById("cloud-pull-btn")?.addEventListener("click", async () => {
    if (!confirm("Pull from cloud and replace local Product Master / stock data?")) return;
    try {
      const r = await pullFromCloud("replace");
      toast(`Pulled ${r.products} products, ${r.variants || 0} variants, ${r.materials} materials.`);
      showMasterView("products");
      loadSettingsForm();
      refreshCloudBadge();
    } catch (err) {
      toast(err.message || "Pull failed.");
    }
  });

  document.getElementById("product-form")?.addEventListener("submit", handleProductSave);
  document.getElementById("material-form")?.addEventListener("submit", handleMaterialSave);
  document.getElementById("variant-form")?.addEventListener("submit", handleVariantSave);
  document.getElementById("stock-form")?.addEventListener("submit", handleStockAdjust);
  document.getElementById("product-cancel")?.addEventListener("click", () => document.getElementById("product-dialog").close());
  document.getElementById("material-cancel")?.addEventListener("click", () => document.getElementById("material-dialog").close());
  document.getElementById("variant-cancel")?.addEventListener("click", () => document.getElementById("variant-dialog").close());
  document.getElementById("stock-cancel")?.addEventListener("click", () => document.getElementById("stock-dialog").close());
}

async function refreshCloudBadge() {
  const el = document.getElementById("cloud-status");
  if (!el) return;
  const ok = await isCloudConfigured();
  if (!ok) {
    el.textContent = "Local only";
    el.dataset.state = "local";
    return;
  }
  let user = null;
  try {
    user = await getAuthUser();
  } catch {
    user = null;
  }
  const last = await getSetting("lastCloudSyncAt", null);
  if (!user) {
    el.textContent = "Cloud · sign in";
    el.dataset.state = "local";
    return;
  }
  el.textContent = last ? `Cloud · ${new Date(last).toLocaleString()}` : `Cloud · ${user.email || "signed in"}`;
  el.dataset.state = "cloud";
}

async function refreshAuthUi() {
  const status = document.getElementById("cloud-auth-status");
  if (!status) return;
  if (!(await isCloudConfigured())) {
    status.textContent = "Save Project URL and anon key first.";
    return;
  }
  try {
    const user = await getAuthUser();
    status.textContent = user
      ? `Signed in as ${user.email || user.id}`
      : "Not signed in. Sign in before Test / Push / Pull.";
  } catch (err) {
    status.textContent = err.message || "Auth status unavailable.";
  }
}

async function refreshProductList() {
  const q = document.getElementById("product-search")?.value || "";
  const status = document.getElementById("product-status-filter")?.value || "";
  const lowStockOnly = document.getElementById("product-low-stock")?.checked || false;
  const list = document.getElementById("product-list");
  if (!list) return;

  const result = await searchProducts(q, { page: productPage, status, lowStockOnly });
  productPage = result.page;
  renderPager(document.getElementById("product-pager"), result.page, result.pageCount, result.total, (p) => {
    productPage = p;
    refreshProductList();
  });

  if (!result.items.length) {
    list.innerHTML = `<p class="hint">${q ? "No matching products." : "No products yet. Create one or import Excel."}</p>`;
    return;
  }

  const variants = await listVariants();
  const countByProduct = new Map();
  for (const v of variants) countByProduct.set(v.productId, (countByProduct.get(v.productId) || 0) + 1);

  list.innerHTML = result.items
    .map((p) => {
      const vc = countByProduct.get(p.id) || 0;
      return `<button type="button" class="library-item ${p.id === selectedProductId ? "active" : ""}" data-product-id="${p.id}">
        <div class="library-item-name">${escapeHtml(p.name)}</div>
        <div class="library-item-meta">${escapeHtml(p.sku)} · ${escapeHtml(p.category)} · ${escapeHtml(p.status)}${vc ? ` · ${vc} variant${vc > 1 ? "s" : ""}` : ""} ${stockBadge(p.qtyOnHand, p.reorderLevel)}</div>
      </button>`;
    })
    .join("");
}

async function refreshMaterialList() {
  const q = document.getElementById("material-search")?.value || "";
  const lowStockOnly = document.getElementById("material-low-stock")?.checked || false;
  const list = document.getElementById("material-list");
  if (!list) return;
  const result = await searchMaterials(q, { page: materialPage, lowStockOnly });
  materialPage = result.page;
  renderPager(document.getElementById("material-pager"), result.page, result.pageCount, result.total, (p) => {
    materialPage = p;
    refreshMaterialList();
  });

  if (!result.items.length) {
    list.innerHTML = `<p class="hint">${q ? "No matching materials." : "No materials yet. Create one or import Excel."}</p>`;
    return;
  }

  list.innerHTML = result.items
    .map((m) => {
      const dims =
        m.width && m.height ? `${m.width}×${m.height}${m.thickness ? `×${m.thickness}` : ""}` : m.unit;
      return `<button type="button" class="library-item ${m.id === selectedMaterialId ? "active" : ""}" data-material-id="${m.id}">
        <div class="library-item-name">${escapeHtml(m.name)}</div>
        <div class="library-item-meta">${escapeHtml(m.sku)} · ${escapeHtml(dims)} · ₹${money(m.unitCost)} ${stockBadge(m.qtyOnHand, m.reorderLevel)}</div>
      </button>`;
    })
    .join("");
}

async function refreshStockList() {
  const q = document.getElementById("stock-search")?.value || "";
  const lowStockOnly = document.getElementById("stock-low-only")?.checked || false;
  const list = document.getElementById("stock-list");
  const summary = document.getElementById("stock-summary");
  if (!list) return;

  const result = await getStockOverview({ query: q, lowStockOnly, page: stockPage });
  stockPage = result.page;
  if (summary) {
    summary.innerHTML = `
      <div class="stat"><div class="stat-label">SKUs</div><div class="stat-value">${result.summary.totalSkus}</div></div>
      <div class="stat"><div class="stat-label">Low stock</div><div class="stat-value ${result.summary.lowStock ? "bad" : ""}">${result.summary.lowStock}</div></div>
      <div class="stat"><div class="stat-label">Variants</div><div class="stat-value">${result.summary.variantSkus}</div></div>
    `;
  }
  renderPager(document.getElementById("stock-pager"), result.page, result.pageCount, result.total, (p) => {
    stockPage = p;
    refreshStockList();
  });

  if (!result.items.length) {
    list.innerHTML = `<p class="hint">No stock rows. Add materials / products / variants first.</p>`;
    return;
  }

  list.innerHTML = result.items
    .map((r) => {
      const key = `${r.kind}:${r.id}`;
      return `<button type="button" class="library-item ${key === selectedStockKey ? "active" : ""}" data-stock-kind="${r.kind}" data-stock-id="${r.id}">
        <div class="library-item-name">${escapeHtml(r.name)}</div>
        <div class="library-item-meta">${escapeHtml(r.kind)} · ${escapeHtml(r.sku)} · loc ${escapeHtml(r.location || "—")} ${stockBadge(r.qtyOnHand, r.reorderLevel)}</div>
      </button>`;
    })
    .join("");
}

async function showProductDetail(id) {
  const product = await getProduct(id);
  if (!product) return;
  selectedProductId = id;
  await refreshProductList();

  const variants = await listVariants(id);
  const { lines, materialCost } = await getBomWithDetails(id);
  const margin = product.sellPrice - materialCost;
  const marginPct = product.sellPrice > 0 ? (margin / product.sellPrice) * 100 : 0;

  const variantRows = variants.length
    ? variants
        .map(
          (v) => `<tr>
            <td><code>${escapeHtml(v.sku)}</code></td>
            <td>${escapeHtml(v.name)}</td>
            <td>${escapeHtml([v.finish, v.size, v.colour].filter(Boolean).join(" · ") || "—")}</td>
            <td>₹${money(v.sellPrice)}</td>
            <td>${stockBadge(v.qtyOnHand, v.reorderLevel)}</td>
            <td class="row-actions">
              <button type="button" class="btn btn-sm btn-ghost" data-edit-variant="${v.id}">Edit</button>
              <button type="button" class="btn btn-sm btn-ghost" data-stock-variant="${v.id}">Stock</button>
              <button type="button" class="btn btn-sm btn-danger" data-del-variant="${v.id}">Delete</button>
            </td>
          </tr>`
        )
        .join("")
    : `<tr><td colspan="6" class="hint">No custom variants. Add finish/size/colour options for this product.</td></tr>`;

  const bomRows = lines.length
    ? lines
        .map((line) => {
          const m = line.material;
          return `<tr data-bom-id="${line.id}">
            <td>${escapeHtml(m?.sku || "—")}</td>
            <td>${escapeHtml(m?.name || "Missing material")}${line.variantId ? ' <span class="stock-pill">variant</span>' : ""}</td>
            <td>${line.qty}</td>
            <td>${line.wastePct || 0}%</td>
            <td>${line.qtyWithWaste.toFixed(2)}</td>
            <td>₹${money(line.lineCost)}</td>
            <td><button type="button" class="btn btn-sm btn-ghost bom-remove" data-bom-id="${line.id}">Remove</button></td>
          </tr>`;
        })
        .join("")
    : `<tr><td colspan="7" class="hint">No BOM lines yet. Add materials below (shared by all variants unless marked variant-only).</td></tr>`;

  const materials = await listMaterials();
  const matOptions = materials
    .slice(0, 500)
    .map((m) => `<option value="${m.id}">${escapeHtml(m.sku)} — ${escapeHtml(m.name)}</option>`)
    .join("");
  const variantOptions = variants
    .map((v) => `<option value="${v.id}">${escapeHtml(v.sku)} — ${escapeHtml(v.name)}</option>`)
    .join("");

  const detail = document.getElementById("product-detail");
  detail.innerHTML = `
    <div class="detail-header">
      <div>
        <h2>${escapeHtml(product.name)}</h2>
        <p class="hint">${escapeHtml(product.sku)} · ${escapeHtml(product.category)} · ${escapeHtml(product.status)} · stock ${stockBadge(product.qtyOnHand, product.reorderLevel)}</p>
      </div>
      <div class="detail-actions">
        <button type="button" class="btn btn-primary" id="btn-send-cut">Send panels to Cut Planner</button>
        <button type="button" class="btn" id="btn-edit-product">Edit</button>
        <button type="button" class="btn" id="btn-stock-product">Adjust stock</button>
        <button type="button" class="btn btn-danger" id="btn-delete-product">Delete</button>
      </div>
    </div>
    <div class="detail-body">
      ${product.description ? `<p class="master-desc">${escapeHtml(product.description)}</p>` : ""}
      <div class="detail-meta">
        <div class="stat"><div class="stat-label">Sell price</div><div class="stat-value">₹${money(product.sellPrice)}</div></div>
        <div class="stat"><div class="stat-label">Material cost</div><div class="stat-value">₹${money(materialCost)}</div></div>
        <div class="stat"><div class="stat-label">Gross margin</div><div class="stat-value ${margin >= 0 ? "good" : "bad"}">₹${money(margin)} (${marginPct.toFixed(0)}%)</div></div>
        <div class="stat"><div class="stat-label">Variants</div><div class="stat-value">${variants.length}</div></div>
      </div>

      <div>
        <div class="section-head">
          <h3 class="section-title">Custom variants</h3>
          <button type="button" class="btn btn-sm btn-primary" id="btn-add-variant">+ Variant</button>
        </div>
        <div class="table-wrap">
          <table class="parts-table bom-table">
            <thead><tr><th>SKU</th><th>Name</th><th>Finish / size / colour</th><th>Price</th><th>Stock</th><th></th></tr></thead>
            <tbody>${variantRows}</tbody>
          </table>
        </div>
      </div>

      <div class="mt-lg">
        <div class="section-head">
          <h3 class="section-title">Bill of Materials</h3>
        </div>
        <p class="hint">Per-unit requirements (hinges, handles, sheets, edge banding, etc.). Production multiplies these by the quantity to make.</p>
        <div class="table-wrap">
          <table class="parts-table bom-table">
            <thead>
              <tr><th>SKU</th><th>Material</th><th>Qty / unit</th><th>Waste</th><th>Net / unit</th><th>Cost / unit</th><th></th></tr>
            </thead>
            <tbody>${bomRows}</tbody>
          </table>
        </div>
      </div>

      <div class="production-panel mt-lg" id="production-panel">
        <div class="section-head">
          <h3 class="section-title">Production</h3>
        </div>
        <p class="hint">Enter how many units to produce. Production builds the full materials list, deducts raw stock, and adds finished goods.</p>
        <div class="field-row">
          ${
            variants.length
              ? `<label class="field grow">
                  <span>Variant (optional)</span>
                  <select id="prod-variant">
                    <option value="">Base product (no variant)</option>
                    ${variantOptions}
                  </select>
                </label>`
              : ""
          }
          <label class="field">
            <span>Quantity to produce</span>
            <input type="number" id="prod-qty" min="1" step="1" value="1" />
          </label>
          <label class="field grow">
            <span>Job / reference</span>
            <input type="text" id="prod-ref" placeholder="Job # / Order #" />
          </label>
        </div>
        <div class="field-row mt">
          <button type="button" class="btn" id="btn-preview-production" ${lines.length ? "" : "disabled"}>Preview materials</button>
          <button type="button" class="btn btn-primary" id="btn-run-production" ${lines.length ? "" : "disabled"}>Production</button>
          <button type="button" class="btn btn-ghost" id="btn-print-production" ${lastProductionTicket ? "" : "hidden"}>Print production list</button>
        </div>
        <div id="production-preview" class="production-preview mt" hidden></div>
        <div id="production-result" class="production-result mt" hidden></div>
      </div>

      <form id="bom-add-form" class="bom-add-form mt-lg">
        <h3 class="section-title">Add material to BOM</h3>
        <p class="hint">Quantities are per one finished product (e.g. 6 hinges, 2 sheets, 12 m edge banding).</p>
        <div class="field-row">
          <label class="field grow">
            <span>Material</span>
            <select name="materialId" required ${materials.length ? "" : "disabled"}>
              <option value="">${materials.length ? "Select material…" : "Create materials first"}</option>
              ${matOptions}
            </select>
          </label>
          <label class="field">
            <span>Variant only?</span>
            <select name="variantId">
              <option value="">Shared (all variants)</option>
              ${variantOptions}
            </select>
          </label>
          <label class="field">
            <span>Qty per unit</span>
            <input type="number" name="qty" min="0.001" step="0.001" value="1" required />
          </label>
          <label class="field">
            <span>Waste %</span>
            <input type="number" name="wastePct" min="0" step="0.1" value="0" />
          </label>
        </div>
        <label class="field mt">
          <span>Notes</span>
          <input type="text" name="notes" placeholder="e.g. soft-close hinges, edge tape doors" />
        </label>
        <button type="submit" class="btn btn-primary mt" ${materials.length ? "" : "disabled"}>Add to BOM</button>
      </form>
      ${product.notes ? `<p class="hint">Notes: ${escapeHtml(product.notes)}</p>` : ""}
    </div>
  `;

  document.getElementById("btn-edit-product").addEventListener("click", () => openProductEditor(product));
  document.getElementById("btn-stock-product").addEventListener("click", () => openStockDialog("product", product.id, `${product.sku} — ${product.name}`));
  document.getElementById("btn-add-variant").addEventListener("click", () => openVariantEditor(null, product));
  document.getElementById("btn-delete-product").addEventListener("click", async () => {
    if (!confirm(`Delete product “${product.name}”, its variants, and BOM?`)) return;
    await deleteProduct(product.id);
    selectedProductId = null;
    detail.innerHTML = emptyProductDetail();
    toast("Product deleted.");
    refreshProductList();
  });
  document.getElementById("btn-send-cut").addEventListener("click", async () => {
    const parts = await getCuttablePartsFromBom(product.id, 1);
    if (!parts.length) {
      toast("No panel materials with width × height on this BOM.");
      return;
    }
    const thickness = parts.find((p) => p.thickness)?.thickness;
    sendToPlanner(parts, {
      jobName: `${product.name} — cut list`,
      jobNotes: `From product ${product.sku}. Hardware/non-panel materials excluded.`,
      thickness: thickness || undefined,
    });
    toast(`Sent ${parts.length} panel type(s) to Cut Planner.`);
  });

  document.getElementById("btn-preview-production")?.addEventListener("click", () => previewProduction(product));
  document.getElementById("btn-run-production")?.addEventListener("click", () => executeProduction(product));
  document.getElementById("btn-print-production")?.addEventListener("click", printProductionList);
  document.getElementById("prod-variant")?.addEventListener("change", () => {
    const preview = document.getElementById("production-preview");
    if (preview) preview.hidden = true;
  });
  document.getElementById("prod-qty")?.addEventListener("input", () => {
    const preview = document.getElementById("production-preview");
    if (preview) preview.hidden = true;
  });

  if (lastProductionTicket?.product?.id === product.id) {
    renderProductionResult(lastProductionTicket);
  }

  detail.querySelectorAll("[data-edit-variant]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const v = await getVariant(btn.dataset.editVariant);
      openVariantEditor(v, product);
    });
  });
  detail.querySelectorAll("[data-stock-variant]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const v = await getVariant(btn.dataset.stockVariant);
      openStockDialog("variant", v.id, `${v.sku} — ${v.name}`);
    });
  });
  detail.querySelectorAll("[data-del-variant]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("Delete this variant?")) return;
      await deleteVariant(btn.dataset.delVariant);
      toast("Variant deleted.");
      showProductDetail(product.id);
    });
  });

  detail.querySelectorAll(".bom-remove").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await deleteBomLine(btn.dataset.bomId);
      toast("BOM line removed.");
      showProductDetail(product.id);
    });
  });

  document.getElementById("bom-add-form").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const fd = new FormData(ev.target);
    const materialId = fd.get("materialId");
    if (!materialId) return;
    const variantId = String(fd.get("variantId") || "") || null;
    const existing = lines.find((l) => l.materialId === materialId && (l.variantId || null) === variantId);
    await saveBomLine({
      id: existing?.id,
      productId: product.id,
      materialId,
      variantId,
      qty: Number(fd.get("qty")) || 1,
      wastePct: Number(fd.get("wastePct")) || 0,
      notes: String(fd.get("notes") || ""),
      sortOrder: existing?.sortOrder ?? lines.length + 1,
      createdAt: existing?.createdAt,
    });
    toast(existing ? "BOM line updated." : "Material added to BOM.");
    showProductDetail(product.id);
  });
}

function getProductionInputs(product) {
  const qty = Number(document.getElementById("prod-qty")?.value) || 0;
  const variantId = document.getElementById("prod-variant")?.value || null;
  const reference = document.getElementById("prod-ref")?.value || "";
  return { productId: product.id, qty, variantId, reference };
}

function renderProductionMaterialsTable(materials, { showAfter = false } = {}) {
  return `
    <div class="table-wrap">
      <table class="parts-table bom-table production-table">
        <thead>
          <tr>
            <th>SKU</th>
            <th>Material</th>
            <th>Unit</th>
            <th class="num">Per unit</th>
            <th class="num">Required</th>
            <th class="num">On hand</th>
            ${showAfter ? '<th class="num">After</th>' : '<th class="num">Short</th>'}
            <th>Location</th>
          </tr>
        </thead>
        <tbody>
          ${materials
            .map((m) => {
              const shortOrAfter = showAfter
                ? `<td class="num">${m.onHandAfter ?? m.qtyAfter}</td>`
                : `<td class="num ${m.sufficient ? "" : "bad"}">${m.sufficient ? "—" : m.shortfall}</td>`;
              return `<tr class="${m.sufficient ? "" : "row-short"}">
                <td><code>${escapeHtml(m.sku)}</code></td>
                <td>${escapeHtml(m.name)}${m.notes ? `<div class="hint">${escapeHtml(m.notes)}</div>` : ""}</td>
                <td>${escapeHtml(m.unit || "")}</td>
                <td class="num">${m.perUnitQty}</td>
                <td class="num"><strong>${m.neededQty}</strong></td>
                <td class="num">${m.onHandBefore ?? m.onHand}</td>
                ${shortOrAfter}
                <td>${escapeHtml(m.location || "—")}</td>
              </tr>`;
            })
            .join("")}
        </tbody>
      </table>
    </div>`;
}

async function previewProduction(product) {
  const { qty, variantId } = getProductionInputs(product);
  const preview = document.getElementById("production-preview");
  const result = document.getElementById("production-result");
  if (result) result.hidden = true;
  try {
    const plan = await buildProductionPlan(product.id, qty, variantId);
    preview.hidden = false;
    preview.innerHTML = `
      <div class="production-banner ${plan.canProduce ? "ok" : "warn"}">
        <strong>${plan.canProduce ? "Stock OK" : "Shortages"}</strong>
        — ${plan.quantity} × ${escapeHtml(plan.product.name)}${plan.variant ? ` (${escapeHtml(plan.variant.name)})` : ""}
        · material cost ₹${money(plan.totalMaterialCost)}
      </div>
      ${renderProductionMaterialsTable(plan.materials)}
      ${
        plan.shortages.length
          ? `<p class="hint">Receive or reduce quantity before running Production. Short: ${plan.shortages
              .map((s) => escapeHtml(s.sku))
              .join(", ")}</p>`
          : `<p class="hint">Ready. Click <strong>Production</strong> to deduct raw materials and add finished goods to stock.</p>`
      }
    `;
  } catch (err) {
    preview.hidden = false;
    preview.innerHTML = `<p class="hint bad-text">${escapeHtml(err.message || "Preview failed")}</p>`;
  }
}

async function executeProduction(product) {
  const { qty, variantId, reference } = getProductionInputs(product);
  if (qty < 1) {
    toast("Enter a production quantity of at least 1.");
    return;
  }

  let plan;
  try {
    plan = await buildProductionPlan(product.id, qty, variantId);
  } catch (err) {
    toast(err.message || "Cannot build production plan.");
    return;
  }

  const summary = plan.materials
    .slice(0, 8)
    .map((m) => `• ${m.sku}: ${m.neededQty} ${m.unit} (have ${m.onHand})`)
    .join("\n");
  const more = plan.materials.length > 8 ? `\n… +${plan.materials.length - 8} more` : "";
  const ok = confirm(
    `Produce ${plan.quantity} × ${plan.product.name}${plan.variant ? ` (${plan.variant.name})` : ""}?\n\n` +
      `This will deduct raw materials from stock:\n${summary}${more}\n\n` +
      (plan.canProduce ? "Continue?" : "WARNING: insufficient stock — production will be blocked.")
  );
  if (!ok) return;

  try {
    const ticket = await runProduction(product.id, qty, { variantId, reference });
    lastProductionTicket = ticket;
    toast(`Produced ${ticket.quantity} unit(s). Materials deducted.`);
    await refreshProductList();
    await refreshMaterialList();
    await refreshStockList();
    await showProductDetail(product.id);
  } catch (err) {
    console.error(err);
    toast(err.message || "Production failed.");
    if (err.plan) {
      const preview = document.getElementById("production-preview");
      preview.hidden = false;
      preview.innerHTML = `
        <div class="production-banner warn"><strong>Blocked</strong> — ${escapeHtml(err.message)}</div>
        ${renderProductionMaterialsTable(err.plan.materials)}
      `;
    }
  }
}

function renderProductionResult(ticket) {
  const el = document.getElementById("production-result");
  const preview = document.getElementById("production-preview");
  if (preview) preview.hidden = true;
  if (!el) return;
  el.hidden = false;
  const when = new Date(ticket.completedAt || ticket.createdAt).toLocaleString();
  el.innerHTML = `
    <div class="production-sheet" id="production-sheet">
      <div class="production-sheet-head">
        <div>
          <p class="print-brand">M A FURNITURE</p>
          <h3 class="section-title">Production materials list</h3>
          <p class="hint">${escapeHtml(ticket.product.sku)} — ${escapeHtml(ticket.product.name)}${
            ticket.variant ? ` · ${escapeHtml(ticket.variant.sku)} ${escapeHtml(ticket.variant.name)}` : ""
          }</p>
        </div>
        <div class="production-sheet-meta">
          <div><span>Qty</span><strong>${ticket.quantity}</strong></div>
          <div><span>Ref</span><strong>${escapeHtml(ticket.reference || "—")}</strong></div>
          <div><span>Date</span><strong>${escapeHtml(when)}</strong></div>
          <div><span>Cost</span><strong>₹${money(ticket.totalMaterialCost)}</strong></div>
        </div>
      </div>
      ${renderProductionMaterialsTable(ticket.materials, { showAfter: true })}
      <p class="hint mt">Raw materials issued from stock. Finished goods increased by ${ticket.quantity}.</p>
    </div>
  `;
  document.getElementById("btn-print-production").hidden = false;
}

function printProductionList() {
  if (!lastProductionTicket) {
    toast("Run Production first to generate a list.");
    return;
  }
  if (!document.getElementById("production-sheet")) {
    renderProductionResult(lastProductionTicket);
  }
  document.body.classList.add("printing-production");
  const cleanup = () => {
    document.body.classList.remove("printing-production");
    window.removeEventListener("afterprint", cleanup);
  };
  window.addEventListener("afterprint", cleanup);
  window.print();
  // Fallback if afterprint doesn't fire
  setTimeout(cleanup, 1000);
}

function emptyProductDetail() {
  return `<div class="empty-state">
    <p class="empty-title">Select a product</p>
    <p class="empty-body">Open a finished good to manage BOM materials (per unit), run Production for a quantity, deduct raw stock, and print the materials list.</p>
  </div>`;
}

async function showMaterialDetail(id) {
  const material = await getMaterial(id);
  if (!material) return;
  selectedMaterialId = id;
  await refreshMaterialList();

  const detail = document.getElementById("material-detail");
  const dims =
    material.width && material.height
      ? `${material.width} × ${material.height}${material.thickness != null ? ` × ${material.thickness}` : ""}`
      : "—";

  detail.innerHTML = `
    <div class="detail-header">
      <div>
        <h2>${escapeHtml(material.name)}</h2>
        <p class="hint">${escapeHtml(material.sku)} · ${escapeHtml(material.category)} · ${escapeHtml(material.unit)}</p>
      </div>
      <div class="detail-actions">
        <button type="button" class="btn" id="btn-edit-material">Edit</button>
        <button type="button" class="btn" id="btn-stock-material">Adjust stock</button>
        <button type="button" class="btn btn-danger" id="btn-delete-material">Delete</button>
      </div>
    </div>
    <div class="detail-body">
      <div class="detail-meta">
        <div class="stat"><div class="stat-label">Unit cost</div><div class="stat-value">₹${money(material.unitCost)}</div></div>
        <div class="stat"><div class="stat-label">On hand</div><div class="stat-value">${stockBadge(material.qtyOnHand, material.reorderLevel)}</div></div>
        <div class="stat"><div class="stat-label">Reorder</div><div class="stat-value">${material.reorderLevel || 0}</div></div>
        <div class="stat"><div class="stat-label">Location</div><div class="stat-value" style="font-size:0.95rem">${escapeHtml(material.location || "—")}</div></div>
      </div>
      <p class="hint">Dimensions: ${escapeHtml(dims)} · Supplier: ${escapeHtml(material.supplier || "—")}</p>
      ${material.notes ? `<p class="hint">Notes: ${escapeHtml(material.notes)}</p>` : ""}
    </div>
  `;

  document.getElementById("btn-edit-material").addEventListener("click", () => openMaterialEditor(material));
  document.getElementById("btn-stock-material").addEventListener("click", () =>
    openStockDialog("material", material.id, `${material.sku} — ${material.name}`)
  );
  document.getElementById("btn-delete-material").addEventListener("click", async () => {
    if (!confirm(`Delete material “${material.name}”? It will also be removed from any BOMs.`)) return;
    await deleteMaterial(material.id);
    selectedMaterialId = null;
    detail.innerHTML = `<div class="empty-state"><p class="empty-title">Select a material</p><p class="empty-body">Materials are the building blocks of every product BOM.</p></div>`;
    toast("Material deleted.");
    refreshMaterialList();
  });
}

async function showStockDetail(kind, id) {
  selectedStockKey = `${kind}:${id}`;
  await refreshStockList();
  let item = null;
  let title = "";
  if (kind === "material") {
    item = await getMaterial(id);
    title = item ? `${item.sku} — ${item.name}` : "";
  } else if (kind === "product") {
    item = await getProduct(id);
    title = item ? `${item.sku} — ${item.name}` : "";
  } else if (kind === "variant") {
    item = await getVariant(id);
    title = item ? `${item.sku} — ${item.name}` : "";
  }
  if (!item) return;

  const movements = await listStockMovements({ itemType: kind, itemId: id, limit: 30 });
  const movRows = movements.length
    ? movements
        .map(
          (m) => `<tr>
            <td>${new Date(m.createdAt).toLocaleString()}</td>
            <td>${escapeHtml(m.reason)}</td>
            <td class="num">${m.qtyChange > 0 ? "+" : ""}${m.qtyChange}</td>
            <td class="num">${m.qtyAfter}</td>
            <td>${escapeHtml(m.reference || "")}</td>
            <td>${escapeHtml(m.notes || "")}</td>
          </tr>`
        )
        .join("")
    : `<tr><td colspan="6" class="hint">No movements yet.</td></tr>`;

  const detail = document.getElementById("stock-detail");
  detail.innerHTML = `
    <div class="detail-header">
      <div>
        <h2>${escapeHtml(title)}</h2>
        <p class="hint">${escapeHtml(kind)} · location ${escapeHtml(item.location || "—")}</p>
      </div>
      <div class="detail-actions">
        <button type="button" class="btn btn-primary" id="btn-adjust-here">Adjust stock</button>
      </div>
    </div>
    <div class="detail-body">
      <div class="detail-meta">
        <div class="stat"><div class="stat-label">On hand</div><div class="stat-value">${stockBadge(item.qtyOnHand, item.reorderLevel)}</div></div>
        <div class="stat"><div class="stat-label">Reorder level</div><div class="stat-value">${item.reorderLevel || 0}</div></div>
        <div class="stat"><div class="stat-label">Unit value</div><div class="stat-value">₹${money(item.unitCost ?? item.sellPrice ?? 0)}</div></div>
      </div>
      <h3 class="section-title">Recent movements</h3>
      <div class="table-wrap">
        <table class="parts-table bom-table">
          <thead><tr><th>When</th><th>Reason</th><th>Change</th><th>After</th><th>Ref</th><th>Notes</th></tr></thead>
          <tbody>${movRows}</tbody>
        </table>
      </div>
    </div>
  `;
  document.getElementById("btn-adjust-here").addEventListener("click", () => openStockDialog(kind, id, title));
}

function openProductEditor(product = null) {
  const dialog = document.getElementById("product-dialog");
  const form = document.getElementById("product-form");
  form.reset();
  form.elements.id.value = product?.id || "";
  form.elements.sku.value = product?.sku || "";
  form.elements.name.value = product?.name || "";
  form.elements.category.value = product?.category || "furniture";
  form.elements.description.value = product?.description || "";
  form.elements.sellPrice.value = product?.sellPrice ?? "";
  form.elements.unit.value = product?.unit || "pcs";
  form.elements.status.value = product?.status || "active";
  form.elements.notes.value = product?.notes || "";
  form.elements.qtyOnHand.value = product?.qtyOnHand ?? 0;
  form.elements.reorderLevel.value = product?.reorderLevel ?? 0;
  form.elements.location.value = product?.location || "";
  document.getElementById("product-dialog-title").textContent = product ? "Edit product" : "New product";
  dialog.showModal();
}

function openMaterialEditor(material = null) {
  const dialog = document.getElementById("material-dialog");
  const form = document.getElementById("material-form");
  form.reset();
  form.elements.id.value = material?.id || "";
  form.elements.sku.value = material?.sku || "";
  form.elements.name.value = material?.name || "";
  form.elements.category.value = material?.category || "sheet";
  form.elements.unit.value = material?.unit || "pcs";
  form.elements.unitCost.value = material?.unitCost ?? "";
  form.elements.width.value = material?.width ?? "";
  form.elements.height.value = material?.height ?? "";
  form.elements.thickness.value = material?.thickness ?? "";
  form.elements.supplier.value = material?.supplier || "";
  form.elements.notes.value = material?.notes || "";
  form.elements.qtyOnHand.value = material?.qtyOnHand ?? 0;
  form.elements.reorderLevel.value = material?.reorderLevel ?? 0;
  form.elements.location.value = material?.location || "";
  document.getElementById("material-dialog-title").textContent = material ? "Edit material" : "New material";
  dialog.showModal();
}

function openVariantEditor(variant = null, product) {
  const dialog = document.getElementById("variant-dialog");
  const form = document.getElementById("variant-form");
  form.reset();
  form.elements.id.value = variant?.id || "";
  form.elements.productId.value = variant?.productId || product.id;
  form.elements.sku.value = variant?.sku || `${product.sku}-`;
  form.elements.name.value = variant?.name || "";
  form.elements.finish.value = variant?.finish || "";
  form.elements.size.value = variant?.size || "";
  form.elements.colour.value = variant?.colour || "";
  form.elements.attributes.value = variant?.attributes || "";
  form.elements.sellPrice.value = variant?.sellPrice ?? product.sellPrice ?? "";
  form.elements.status.value = variant?.status || "active";
  form.elements.qtyOnHand.value = variant?.qtyOnHand ?? 0;
  form.elements.reorderLevel.value = variant?.reorderLevel ?? 1;
  form.elements.location.value = variant?.location || product.location || "";
  form.elements.notes.value = variant?.notes || "";
  document.getElementById("variant-dialog-title").textContent = variant ? "Edit variant" : "New variant";
  dialog.showModal();
}

function openStockDialog(itemType, itemId, label) {
  const dialog = document.getElementById("stock-dialog");
  const form = document.getElementById("stock-form");
  form.reset();
  form.elements.itemType.value = itemType;
  form.elements.itemId.value = itemId;
  document.getElementById("stock-dialog-item").textContent = label;
  form.elements.qty.value = 1;
  dialog.showModal();
}

async function handleProductSave(ev) {
  ev.preventDefault();
  const form = ev.target;
  const fd = new FormData(form);
  try {
    const existing = fd.get("id") ? await getProduct(String(fd.get("id"))) : null;
    const record = await saveProduct({
      id: fd.get("id") || undefined,
      sku: fd.get("sku"),
      name: fd.get("name"),
      category: fd.get("category"),
      description: fd.get("description"),
      sellPrice: fd.get("sellPrice"),
      unit: fd.get("unit"),
      status: fd.get("status"),
      notes: fd.get("notes"),
      qtyOnHand: fd.get("qtyOnHand"),
      reorderLevel: fd.get("reorderLevel"),
      location: fd.get("location"),
      createdAt: existing?.createdAt,
    });
    document.getElementById("product-dialog").close();
    toast(existing ? "Product updated." : "Product created.");
    selectedProductId = record.id;
    await refreshProductList();
    showProductDetail(record.id);
  } catch (err) {
    toast(err.message || "Could not save product.");
  }
}

async function handleMaterialSave(ev) {
  ev.preventDefault();
  const form = ev.target;
  const fd = new FormData(form);
  try {
    const existing = fd.get("id") ? await getMaterial(String(fd.get("id"))) : null;
    const record = await saveMaterial({
      id: fd.get("id") || undefined,
      sku: fd.get("sku"),
      name: fd.get("name"),
      category: fd.get("category"),
      unit: fd.get("unit"),
      unitCost: fd.get("unitCost"),
      width: fd.get("width"),
      height: fd.get("height"),
      thickness: fd.get("thickness"),
      supplier: fd.get("supplier"),
      notes: fd.get("notes"),
      qtyOnHand: fd.get("qtyOnHand"),
      reorderLevel: fd.get("reorderLevel"),
      location: fd.get("location"),
      createdAt: existing?.createdAt,
    });
    document.getElementById("material-dialog").close();
    toast(existing ? "Material updated." : "Material created.");
    selectedMaterialId = record.id;
    await refreshMaterialList();
    showMaterialDetail(record.id);
  } catch (err) {
    toast(err.message || "Could not save material.");
  }
}

async function handleVariantSave(ev) {
  ev.preventDefault();
  const form = ev.target;
  const fd = new FormData(form);
  try {
    const existing = fd.get("id") ? await getVariant(String(fd.get("id"))) : null;
    const record = await saveVariant({
      id: fd.get("id") || undefined,
      productId: fd.get("productId"),
      sku: fd.get("sku"),
      name: fd.get("name"),
      finish: fd.get("finish"),
      size: fd.get("size"),
      colour: fd.get("colour"),
      attributes: fd.get("attributes"),
      sellPrice: fd.get("sellPrice"),
      status: fd.get("status"),
      qtyOnHand: fd.get("qtyOnHand"),
      reorderLevel: fd.get("reorderLevel"),
      location: fd.get("location"),
      notes: fd.get("notes"),
      createdAt: existing?.createdAt,
    });
    document.getElementById("variant-dialog").close();
    toast(existing ? "Variant updated." : "Variant created.");
    showProductDetail(record.productId);
  } catch (err) {
    toast(err.message || "Could not save variant.");
  }
}

async function handleStockAdjust(ev) {
  ev.preventDefault();
  const form = ev.target;
  const fd = new FormData(form);
  const reason = String(fd.get("reason") || "adjust");
  let qty = Number(fd.get("qty")) || 0;
  if (reason === "issue") qty = -Math.abs(qty);
  else if (reason === "adjust") {
    // treat entered qty as absolute target via delta
    const itemType = String(fd.get("itemType"));
    const itemId = String(fd.get("itemId"));
    let current = 0;
    if (itemType === "material") current = (await getMaterial(itemId))?.qtyOnHand || 0;
    if (itemType === "product") current = (await getProduct(itemId))?.qtyOnHand || 0;
    if (itemType === "variant") current = (await getVariant(itemId))?.qtyOnHand || 0;
    qty = qty - current;
    if (qty === 0) {
      toast("No change.");
      return;
    }
  } else {
    qty = Math.abs(qty);
  }

  try {
    await recordStockMovement({
      itemType: fd.get("itemType"),
      itemId: fd.get("itemId"),
      qtyChange: qty,
      reason,
      reference: fd.get("reference"),
      notes: fd.get("notes"),
    });
    document.getElementById("stock-dialog").close();
    toast("Stock updated.");
    if (masterTab === "stock") {
      showStockDetail(String(fd.get("itemType")), String(fd.get("itemId")));
    } else if (masterTab === "products" && selectedProductId) {
      showProductDetail(selectedProductId);
    } else if (masterTab === "materials" && selectedMaterialId) {
      showMaterialDetail(selectedMaterialId);
    }
    refreshStockList();
    refreshProductList();
    refreshMaterialList();
  } catch (err) {
    toast(err.message || "Stock adjust failed.");
  }
}

async function loadSettingsForm() {
  const cfg = await getCloudConfig();
  const urlEl = document.getElementById("supabase-url");
  const keyEl = document.getElementById("supabase-key");
  if (urlEl) urlEl.value = cfg.url;
  if (keyEl) keyEl.value = cfg.anonKey;
  const last = await getSetting("lastCloudSyncAt", null);
  const meta = document.getElementById("cloud-sync-meta");
  if (meta) {
    meta.textContent = last
      ? `Last sync: ${new Date(last).toLocaleString()}`
      : "Not synced yet. Sign in, then Push uploads local data; Pull downloads cloud data.";
  }
  await refreshAuthUi();
}

async function saveSettings(showToast = true) {
  const url = document.getElementById("supabase-url")?.value || "";
  const anonKey = document.getElementById("supabase-key")?.value || "";
  await saveCloudConfig({ url, anonKey });
  await refreshCloudBadge();
  if (showToast) toast("Cloud settings saved.");
}
