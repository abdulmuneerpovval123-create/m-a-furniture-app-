/**
 * Business suite IndexedDB — CRM, quotes, billing, sheet racks,
 * waste/offcuts, designs, production orders, requests, offers, users.
 */

const DB_NAME = "ma-furniture-biz";
const DB_VERSION = 4;

const STORES = {
  users: "users",
  customers: "customers",
  quotes: "quotes",
  invoices: "invoices",
  sheetStock: "sheet_stock",
  offcuts: "offcuts",
  wasteLogs: "waste_logs",
  designs: "designs",
  productionOrders: "production_orders",
  designRequests: "design_requests",
  offers: "offers",
  pendingLogins: "pending_logins",
  b2bProfiles: "b2b_profiles",
  libraryItems: "library_items",
  settings: "settings",
};

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const [key, name] of Object.entries(STORES)) {
        if (db.objectStoreNames.contains(name)) continue;
        if (key === "settings") {
          db.createObjectStore(name, { keyPath: "key" });
          continue;
        }
        const store = db.createObjectStore(name, { keyPath: "id" });
        store.createIndex("updatedAt", "updatedAt", { unique: false });
        if (key === "users") {
          store.createIndex("email", "email", { unique: true });
          store.createIndex("status", "status", { unique: false });
          store.createIndex("role", "role", { unique: false });
        }
        if (key === "customers") {
          store.createIndex("type", "type", { unique: false });
          store.createIndex("name", "name", { unique: false });
        }
        if (key === "quotes" || key === "invoices") {
          store.createIndex("customerId", "customerId", { unique: false });
          store.createIndex("status", "status", { unique: false });
        }
        if (key === "sheetStock") {
          store.createIndex("color", "color", { unique: false });
          store.createIndex("rackShelf", "rackShelf", { unique: false });
        }
        if (key === "offcuts") {
          store.createIndex("rackShelf", "rackShelf", { unique: false });
          store.createIndex("status", "status", { unique: false });
        }
        if (key === "designRequests") {
          store.createIndex("customerId", "customerId", { unique: false });
          store.createIndex("status", "status", { unique: false });
        }
        if (key === "offers") {
          store.createIndex("audience", "audience", { unique: false });
          store.createIndex("active", "active", { unique: false });
        }
        if (key === "pendingLogins") {
          store.createIndex("status", "status", { unique: false });
          store.createIndex("email", "email", { unique: false });
        }
        if (key === "b2bProfiles") {
          store.createIndex("userId", "userId", { unique: false });
          store.createIndex("company", "company", { unique: false });
        }
        if (key === "libraryItems") {
          store.createIndex("category", "category", { unique: false });
          store.createIndex("name", "name", { unique: false });
        }
      }
    };
  });
}

function reqToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("Transaction aborted"));
  });
}

function nowIso() {
  return new Date().toISOString();
}

function uid(prefix = "id") {
  return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
}

async function getAll(storeName) {
  const db = await openDb();
  const tx = db.transaction(storeName, "readonly");
  const rows = await reqToPromise(tx.objectStore(storeName).getAll());
  db.close();
  return rows || [];
}

async function getById(storeName, id) {
  const db = await openDb();
  const tx = db.transaction(storeName, "readonly");
  const row = await reqToPromise(tx.objectStore(storeName).get(id));
  db.close();
  return row || null;
}

async function put(storeName, record) {
  const db = await openDb();
  const tx = db.transaction(storeName, "readwrite");
  tx.objectStore(storeName).put(record);
  await txDone(tx);
  db.close();
  return record;
}

async function remove(storeName, id) {
  const db = await openDb();
  const tx = db.transaction(storeName, "readwrite");
  tx.objectStore(storeName).delete(id);
  await txDone(tx);
  db.close();
}

export async function getBizSetting(key, fallback = null) {
  const db = await openDb();
  const tx = db.transaction(STORES.settings, "readonly");
  const row = await reqToPromise(tx.objectStore(STORES.settings).get(key));
  db.close();
  return row ? row.value : fallback;
}

export async function setBizSetting(key, value) {
  const db = await openDb();
  const tx = db.transaction(STORES.settings, "readwrite");
  tx.objectStore(STORES.settings).put({ key, value });
  await txDone(tx);
  db.close();
}

/** Seed sample catalog data only — no user passwords */
export async function ensureBizSeed() {
  const seeded = await getBizSetting("seeded_v2_catalog", false);
  if (seeded) return;

  // Also mark old seed so we don't re-add demo users from v1 path
  await setBizSetting("seeded_v1", true);

  const customers = [
    {
      id: "cust_sample_b2b",
      type: "b2b",
      name: "Sample Dealer Co",
      phone: "",
      email: "",
      company: "Sample Dealer Co",
      gstin: "",
      notes: "Sample CRM row — replace with real dealers",
      createdAt: nowIso(),
      updatedAt: nowIso(),
    },
  ];

  const sheets = [
    {
      id: "sheet_1",
      sku: "PLY-WHT-18",
      name: "White laminate plywood",
      color: "White",
      widthMm: 2440,
      heightMm: 1220,
      thicknessMm: 18,
      qty: 24,
      rack: "R1",
      shelf: "S2",
      rackShelf: "R1-S2",
      unitCost: 1850,
      updatedAt: nowIso(),
      createdAt: nowIso(),
    },
    {
      id: "sheet_2",
      sku: "PLY-WAL-18",
      name: "Walnut veneer plywood",
      color: "Walnut",
      widthMm: 2440,
      heightMm: 1220,
      thicknessMm: 18,
      qty: 12,
      rack: "R2",
      shelf: "S1",
      rackShelf: "R2-S1",
      unitCost: 2400,
      updatedAt: nowIso(),
      createdAt: nowIso(),
    },
  ];

  const offers = [
    {
      id: "offer_1",
      title: "Kitchen package — seasonal offer",
      body: "Modular kitchen carcass + shutters for home projects.",
      audience: "b2c",
      active: true,
      validUntil: "",
      createdAt: nowIso(),
      updatedAt: nowIso(),
    },
    {
      id: "offer_2",
      title: "Dealer volume rebate",
      body: "Ask sales for current B2B rebate tiers.",
      audience: "b2b",
      active: true,
      validUntil: "",
      createdAt: nowIso(),
      updatedAt: nowIso(),
    },
  ];

  const db = await openDb();
  const tx = db.transaction(
    [STORES.customers, STORES.sheetStock, STORES.offers, STORES.settings],
    "readwrite"
  );
  for (const c of customers) tx.objectStore(STORES.customers).put(c);
  for (const s of sheets) tx.objectStore(STORES.sheetStock).put(s);
  for (const o of offers) tx.objectStore(STORES.offers).put(o);
  tx.objectStore(STORES.settings).put({ key: "seeded_v2_catalog", value: true });
  tx.objectStore(STORES.settings).put({ key: "wasteTargetPct", value: 12 });
  await txDone(tx);
  db.close();
}

/* ---------- Users ---------- */

export async function findUserByEmail(email) {
  const all = await getAll(STORES.users);
  const key = String(email || "").trim().toLowerCase();
  return all.find((u) => String(u.email).toLowerCase() === key) || null;
}

export async function listUsers() {
  return getAll(STORES.users);
}

export async function listPendingUsers() {
  const rows = await getAll(STORES.users);
  return rows.filter((u) => u.status === "pending");
}

export async function saveUser(input) {
  const now = nowIso();
  const existing = input.id ? await getById(STORES.users, input.id) : null;
  const record = {
    ...existing,
    ...input,
    id: input.id || existing?.id || uid("user"),
    email: String(input.email || existing?.email || "")
      .trim()
      .toLowerCase(),
    updatedAt: now,
    createdAt: existing?.createdAt || now,
  };
  return put(STORES.users, record);
}

export async function listPendingLogins() {
  return (await getAll(STORES.pendingLogins)).sort((a, b) =>
    String(b.createdAt || "").localeCompare(String(a.createdAt || ""))
  );
}

export async function getPendingLogin(id) {
  return getById(STORES.pendingLogins, id);
}

export async function savePendingLogin(record) {
  const now = nowIso();
  return put(STORES.pendingLogins, {
    ...record,
    updatedAt: now,
  });
}

export async function deletePendingLogin(id) {
  return remove(STORES.pendingLogins, id);
}

/* ---------- Customers (CRM) ---------- */

export async function listCustomers(typeFilter = "") {
  let rows = await getAll(STORES.customers);
  if (typeFilter) rows = rows.filter((c) => c.type === typeFilter);
  return rows.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

export async function saveCustomer(input) {
  const now = nowIso();
  const existing = input.id ? await getById(STORES.customers, input.id) : null;
  const record = {
    id: existing?.id || uid("cust"),
    type: input.type === "b2b" ? "b2b" : "b2c",
    name: String(input.name || "").trim(),
    phone: String(input.phone || "").trim(),
    email: String(input.email || "").trim(),
    company: String(input.company || "").trim(),
    gstin: String(input.gstin || "").trim(),
    notes: String(input.notes || "").trim(),
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
  if (!record.name) throw new Error("Customer name is required.");
  return put(STORES.customers, record);
}

export async function deleteCustomer(id) {
  return remove(STORES.customers, id);
}

/* ---------- Quotes ---------- */

export async function listQuotes() {
  const rows = await getAll(STORES.quotes);
  return rows.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

export async function saveQuote(input) {
  const now = nowIso();
  const existing = input.id ? await getById(STORES.quotes, input.id) : null;
  const lines = Array.isArray(input.lines) ? input.lines : [];
  const subtotal = lines.reduce((s, l) => s + Number(l.qty || 0) * Number(l.rate || 0), 0);
  const discountPct = Number(input.discountPct) || 0;
  const taxPct = Number(input.taxPct) || 18;
  const afterDisc = subtotal * (1 - discountPct / 100);
  const tax = afterDisc * (taxPct / 100);
  const total = afterDisc + tax;
  const record = {
    id: existing?.id || uid("qt"),
    number: existing?.number || `QT-${Date.now().toString().slice(-6)}`,
    customerId: input.customerId || "",
    customerType: input.customerType || "b2c",
    status: input.status || "draft",
    lines,
    discountPct,
    taxPct,
    subtotal,
    tax,
    total,
    notes: String(input.notes || "").trim(),
    validUntil: input.validUntil || "",
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
  return put(STORES.quotes, record);
}

export async function deleteQuote(id) {
  return remove(STORES.quotes, id);
}

/* ---------- Invoices / billing ---------- */

export async function listInvoices() {
  const rows = await getAll(STORES.invoices);
  return rows.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

export async function saveInvoice(input) {
  const now = nowIso();
  const existing = input.id ? await getById(STORES.invoices, input.id) : null;
  const lines = Array.isArray(input.lines) ? input.lines : [];
  const subtotal = lines.reduce((s, l) => s + Number(l.qty || 0) * Number(l.rate || 0), 0);
  const taxPct = Number(input.taxPct) || 18;
  const tax = subtotal * (taxPct / 100);
  const total = subtotal + tax;
  const record = {
    id: existing?.id || uid("inv"),
    number: existing?.number || `INV-${Date.now().toString().slice(-6)}`,
    quoteId: input.quoteId || null,
    customerId: input.customerId || "",
    customerType: input.customerType || "b2c",
    status: input.status || "unpaid",
    lines,
    taxPct,
    subtotal,
    tax,
    total,
    paidAmount: Number(input.paidAmount) || 0,
    notes: String(input.notes || "").trim(),
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
  return put(STORES.invoices, record);
}

export async function invoiceFromQuote(quoteId) {
  const q = await getById(STORES.quotes, quoteId);
  if (!q) throw new Error("Quote not found.");
  const inv = await saveInvoice({
    quoteId: q.id,
    customerId: q.customerId,
    customerType: q.customerType,
    lines: q.lines,
    taxPct: q.taxPct,
    notes: `From quote ${q.number}`,
    status: "unpaid",
  });
  q.status = "accepted";
  q.updatedAt = nowIso();
  await put(STORES.quotes, q);
  return inv;
}

/* ---------- Sheet inventory (color/size by rack+shelf) ---------- */

export async function listSheetStock() {
  const rows = await getAll(STORES.sheetStock);
  return rows.sort((a, b) => String(a.rackShelf).localeCompare(String(b.rackShelf)));
}

export async function saveSheetStock(input) {
  const now = nowIso();
  const existing = input.id ? await getById(STORES.sheetStock, input.id) : null;
  const rack = String(input.rack || "").trim().toUpperCase();
  const shelf = String(input.shelf || "").trim().toUpperCase();
  const record = {
    id: existing?.id || uid("sheet"),
    sku: String(input.sku || "").trim().toUpperCase(),
    name: String(input.name || "").trim(),
    color: String(input.color || "").trim(),
    widthMm: Number(input.widthMm) || 2440,
    heightMm: Number(input.heightMm) || 1220,
    thicknessMm: Number(input.thicknessMm) || 18,
    qty: Number(input.qty) || 0,
    rack,
    shelf,
    rackShelf: `${rack}-${shelf}`,
    unitCost: Number(input.unitCost) || 0,
    updatedAt: now,
    createdAt: existing?.createdAt || now,
  };
  if (!record.sku || !record.name) throw new Error("SKU and name required.");
  if (!rack || !shelf) throw new Error("Rack and shelf numbers required.");
  return put(STORES.sheetStock, record);
}

export async function deleteSheetStock(id) {
  return remove(STORES.sheetStock, id);
}

/* ---------- Waste & offcuts ---------- */

export async function getWasteTargetPct() {
  return Number(await getBizSetting("wasteTargetPct", 12)) || 12;
}

export async function setWasteTargetPct(pct) {
  await setBizSetting("wasteTargetPct", Number(pct) || 12);
}

export async function listOffcuts(status = "") {
  let rows = await getAll(STORES.offcuts);
  if (status) rows = rows.filter((o) => o.status === status);
  return rows.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

export async function saveOffcut(input) {
  const now = nowIso();
  const existing = input.id ? await getById(STORES.offcuts, input.id) : null;
  const rack = String(input.rack || "").trim().toUpperCase();
  const shelf = String(input.shelf || "").trim().toUpperCase();
  const record = {
    id: existing?.id || uid("off"),
    width: Number(input.width) || 0,
    height: Number(input.height) || 0,
    unit: input.unit || "mm",
    color: String(input.color || "").trim(),
    thicknessMm: Number(input.thicknessMm) || 18,
    rack,
    shelf,
    rackShelf: rack && shelf ? `${rack}-${shelf}` : "",
    sourceJob: String(input.sourceJob || "").trim(),
    layoutId: input.layoutId || null,
    status: input.status || "available",
    notes: String(input.notes || "").trim(),
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
  return put(STORES.offcuts, record);
}

export async function listWasteLogs() {
  const rows = await getAll(STORES.wasteLogs);
  return rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

/**
 * Record waste from a cut-planner pack result and save reusable leftovers as offcuts.
 */
export async function recordCutWaste({
  jobName,
  sheetArea,
  usedArea,
  leftovers,
  unit,
  color,
  thicknessMm,
  layoutId,
  rack,
  shelf,
}) {
  const now = nowIso();
  const wastePct = sheetArea > 0 ? ((sheetArea - usedArea) / sheetArea) * 100 : 0;
  const target = await getWasteTargetPct();
  const log = {
    id: uid("waste"),
    jobName: jobName || "Untitled job",
    sheetArea,
    usedArea,
    wastePct,
    targetPct: target,
    overTarget: wastePct > target,
    unit: unit || "mm",
    leftoverCount: (leftovers || []).length,
    layoutId: layoutId || null,
    createdAt: now,
    updatedAt: now,
  };
  await put(STORES.wasteLogs, log);

  const savedOffcuts = [];
  for (const L of leftovers || []) {
    const off = await saveOffcut({
      width: L.w,
      height: L.h,
      unit,
      color: color || "",
      thicknessMm: thicknessMm || 18,
      rack: rack || "R-OFF",
      shelf: shelf || "S1",
      sourceJob: jobName || "",
      layoutId: layoutId || null,
      status: "available",
      notes: `From sheet ${(L.sheetIndex ?? 0) + 1}`,
    });
    savedOffcuts.push(off);
  }
  return { log, offcuts: savedOffcuts };
}

/** Suggest which available offcuts might fit a part list */
export async function recommendOffcutsForParts(parts, unit = "mm") {
  const available = await listOffcuts("available");
  const recs = [];
  for (const part of parts || []) {
    const w = Number(part.w);
    const h = Number(part.h);
    const fits = available.filter((o) => {
      if (o.unit !== unit) return false;
      const a = o.width >= w && o.height >= h;
      const b = o.width >= h && o.height >= w;
      return a || b;
    });
    if (fits.length) {
      recs.push({
        partName: part.name,
        partW: w,
        partH: h,
        candidates: fits.slice(0, 5).map((o) => ({
          id: o.id,
          dims: `${o.width}×${o.height} ${o.unit}`,
          location: o.rackShelf,
          color: o.color,
        })),
      });
    }
  }
  return recs;
}

/* ---------- Designs & production orders ---------- */

export async function listDesigns() {
  return (await getAll(STORES.designs)).sort((a, b) =>
    String(b.updatedAt).localeCompare(String(a.updatedAt))
  );
}

export async function saveDesign(input) {
  const now = nowIso();
  const existing = input.id ? await getById(STORES.designs, input.id) : null;
  const record = {
    id: existing?.id || uid("des"),
    name: String(input.name || "Custom unit").trim(),
    width: Number(input.width) || 600,
    height: Number(input.height) || 720,
    depth: Number(input.depth) || 450,
    unit: input.unit || "mm",
    handleType: input.handleType || "profile",
    hingeType: input.hingeType || "overlay",
    finish: String(input.finish || "").trim(),
    materialSpec: String(input.materialSpec || "").trim(),
    panels: Array.isArray(input.panels) ? input.panels : [],
    components: Array.isArray(input.components) ? input.components : [],
    interiorMeasurements: Array.isArray(input.interiorMeasurements)
      ? input.interiorMeasurements
      : [],
    snapshot2d: input.snapshot2d || "",
    thumbnail3d: input.thumbnail3d || "",
    customerId: input.customerId || null,
    notes: String(input.notes || "").trim(),
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
  return put(STORES.designs, record);
}

export async function listProductionOrders() {
  return (await getAll(STORES.productionOrders)).sort((a, b) =>
    String(b.updatedAt).localeCompare(String(a.updatedAt))
  );
}

export async function createProductionOrder(input) {
  const now = nowIso();
  const record = {
    id: uid("po"),
    number: `PO-${Date.now().toString().slice(-6)}`,
    designId: input.designId || null,
    customerId: input.customerId || null,
    width: Number(input.width) || 0,
    height: Number(input.height) || 0,
    depth: Number(input.depth) || 0,
    unit: input.unit || "mm",
    handleType: input.handleType || "",
    hingeType: input.hingeType || "",
    finish: input.finish || "",
    materialSpec: input.materialSpec || "",
    panels: Array.isArray(input.panels) ? input.panels : [],
    components: Array.isArray(input.components) ? input.components : [],
    interiorMeasurements: Array.isArray(input.interiorMeasurements)
      ? input.interiorMeasurements
      : [],
    hardware: input.hardware || {},
    snapshot2d: input.snapshot2d || "",
    picture3d: input.picture3d || "",
    status: "queued",
    notes: String(input.notes || "").trim(),
    createdAt: now,
    updatedAt: now,
  };
  return put(STORES.productionOrders, record);
}

/* ---------- Design requests & offers ---------- */

export async function listDesignRequests(customerId = "") {
  let rows = await getAll(STORES.designRequests);
  if (customerId) rows = rows.filter((r) => r.customerId === customerId);
  return rows.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

export async function saveDesignRequest(input) {
  const now = nowIso();
  const existing = input.id ? await getById(STORES.designRequests, input.id) : null;
  const record = {
    id: existing?.id || uid("req"),
    customerId: input.customerId || "",
    customerName: String(input.customerName || "").trim(),
    title: String(input.title || "").trim(),
    description: String(input.description || "").trim(),
    room: String(input.room || "").trim(),
    budget: String(input.budget || "").trim(),
    status: input.status || "new",
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
  if (!record.title) throw new Error("Request title required.");
  return put(STORES.designRequests, record);
}

export async function listOffers(audience = "") {
  let rows = await getAll(STORES.offers);
  rows = rows.filter((o) => o.active !== false);
  if (audience) rows = rows.filter((o) => o.audience === audience || o.audience === "all");
  return rows.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

export async function saveOffer(input) {
  const now = nowIso();
  const existing = input.id ? await getById(STORES.offers, input.id) : null;
  const record = {
    id: existing?.id || uid("offer"),
    title: String(input.title || "").trim(),
    body: String(input.body || "").trim(),
    audience: input.audience || "all",
    active: input.active !== false,
    validUntil: input.validUntil || "",
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
  return put(STORES.offers, record);
}

/* ---------- B2B dealer access profiles ---------- */

/**
 * @typedef {{
 *  id: string, userId: string, customerId: string, company: string,
 *  discountPct: number, creditLimit: number, creditUsed: number,
 *  catalogProductSkus: string[], canViewPrices: boolean, canPlaceOrders: boolean,
 *  canViewOffers: boolean, canUseDesignStudio: boolean, notes: string
 * }} B2bProfile
 */

export async function listB2bProfiles() {
  return (await getAll(STORES.b2bProfiles)).sort((a, b) =>
    String(a.company || "").localeCompare(String(b.company || ""))
  );
}

export async function getB2bProfileByUserId(userId) {
  const rows = await getAll(STORES.b2bProfiles);
  return rows.find((p) => p.userId === userId) || null;
}

export async function getB2bProfile(id) {
  return getById(STORES.b2bProfiles, id);
}

export async function saveB2bProfile(input) {
  const now = nowIso();
  const existing = input.id ? await getById(STORES.b2bProfiles, input.id) : null;
  const skus = Array.isArray(input.catalogProductSkus)
    ? input.catalogProductSkus.map((s) => String(s).trim().toUpperCase()).filter(Boolean)
    : String(input.catalogProductSkusText || "")
        .split(/[\n,]+/)
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);
  const record = {
    id: existing?.id || uid("b2b"),
    userId: input.userId || existing?.userId || "",
    customerId: input.customerId || existing?.customerId || "",
    company: String(input.company || "").trim(),
    discountPct: Number(input.discountPct) || 0,
    creditLimit: Number(input.creditLimit) || 0,
    creditUsed: Number(input.creditUsed ?? existing?.creditUsed) || 0,
    catalogProductSkus: skus,
    canViewPrices: input.canViewPrices !== false && input.canViewPrices !== "false",
    canPlaceOrders: input.canPlaceOrders !== false && input.canPlaceOrders !== "false",
    canViewOffers: input.canViewOffers !== false && input.canViewOffers !== "false",
    canUseDesignStudio: input.canUseDesignStudio !== false && input.canUseDesignStudio !== "false",
    notes: String(input.notes || "").trim(),
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
  return put(STORES.b2bProfiles, record);
}

/* ---------- Material & hardware library ---------- */

export const LIBRARY_CATEGORIES = [
  { id: "main_sheet", label: "Main Sheet" },
  { id: "back_sheet", label: "Back Sheet" },
  { id: "hardware_handle", label: "Hardware / Handles" },
  { id: "edge_banding", label: "Edge Banding" },
  { id: "other", label: "Other" },
];

export async function listLibraryItems(category = "") {
  let rows = await getAll(STORES.libraryItems);
  if (category) rows = rows.filter((r) => r.category === category);
  return rows.sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

export async function getLibraryItem(id) {
  return getById(STORES.libraryItems, id);
}

export async function saveLibraryItem(input) {
  const now = nowIso();
  const existing = input.id ? await getById(STORES.libraryItems, input.id) : null;
  const record = {
    id: existing?.id || uid("lib"),
    name: String(input.name || "").trim(),
    color: String(input.color || "").trim(),
    category: input.category || "other",
    imageData: input.imageData || existing?.imageData || "",
    imageName: String(input.imageName || existing?.imageName || "").trim(),
    metadata: String(input.metadata || "").trim(),
    priceAdd: Number(input.priceAdd) || 0,
    handleStyle: input.handleStyle || "",
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
  if (!record.name) throw new Error("Library item name is required.");
  return put(STORES.libraryItems, record);
}

export async function deleteLibraryItem(id) {
  return remove(STORES.libraryItems, id);
}

export async function ensureLibrarySeed() {
  const seeded = await getBizSetting("library_seed_v1", false);
  if (seeded) return;
  const samples = [
    {
      id: "lib_main_walnut",
      name: "Walnut main sheet",
      color: "#8b5a2b",
      category: "main_sheet",
      metadata: "18mm plywood · walnut veneer",
      priceAdd: 5000,
    },
    {
      id: "lib_main_white",
      name: "White laminate main",
      color: "#e8e4dc",
      category: "main_sheet",
      metadata: "18mm · matte laminate",
      priceAdd: 800,
    },
    {
      id: "lib_back_hdf",
      name: "HDF back panel",
      color: "#5a5248",
      category: "back_sheet",
      metadata: "3mm HDF",
      priceAdd: 200,
    },
    {
      id: "lib_handle_bar",
      name: "Bar handle brushed",
      color: "#c0c0c0",
      category: "hardware_handle",
      metadata: "128mm centres",
      handleStyle: "bar",
      priceAdd: 220,
    },
    {
      id: "lib_handle_profile",
      name: "Profile G aluminium",
      color: "#c4783a",
      category: "hardware_handle",
      metadata: "Full-length profile",
      handleStyle: "profile",
      priceAdd: 180,
    },
    {
      id: "lib_edge_walnut",
      name: "Walnut edge banding",
      color: "#8b5a2b",
      category: "edge_banding",
      metadata: "22mm × 0.8mm",
      priceAdd: 40,
    },
  ];
  const db = await openDb();
  const tx = db.transaction([STORES.libraryItems, STORES.settings], "readwrite");
  for (const s of samples) {
    tx.objectStore(STORES.libraryItems).put({
      ...s,
      imageData: "",
      imageName: "",
      createdAt: nowIso(),
      updatedAt: nowIso(),
    });
  }
  tx.objectStore(STORES.settings).put({ key: "library_seed_v1", value: true });
  await txDone(tx);
  db.close();
}

export { uid };
