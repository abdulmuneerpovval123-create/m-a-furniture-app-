/**
 * IndexedDB for Product Master, Variants, Materials, BOM, and Stock Control.
 * Local-first; optional cloud sync via js/cloud.js.
 * Designed for 1200+ products with custom variants.
 */

const DB_NAME = "ma-furniture-master";
const DB_VERSION = 2;
const STORES = {
  materials: "materials",
  products: "products",
  variants: "variants",
  bom: "bom_lines",
  movements: "stock_movements",
  settings: "settings",
};

export const LIST_PAGE_SIZE = 80;

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
    req.onupgradeneeded = (event) => {
      const db = req.result;
      const oldVersion = event.oldVersion;

      if (!db.objectStoreNames.contains(STORES.materials)) {
        const store = db.createObjectStore(STORES.materials, { keyPath: "id" });
        store.createIndex("sku", "sku", { unique: false });
        store.createIndex("name", "name", { unique: false });
        store.createIndex("category", "category", { unique: false });
        store.createIndex("updatedAt", "updatedAt", { unique: false });
      }

      if (!db.objectStoreNames.contains(STORES.products)) {
        const store = db.createObjectStore(STORES.products, { keyPath: "id" });
        store.createIndex("sku", "sku", { unique: false });
        store.createIndex("name", "name", { unique: false });
        store.createIndex("category", "category", { unique: false });
        store.createIndex("updatedAt", "updatedAt", { unique: false });
      }

      if (!db.objectStoreNames.contains(STORES.bom)) {
        const store = db.createObjectStore(STORES.bom, { keyPath: "id" });
        store.createIndex("productId", "productId", { unique: false });
        store.createIndex("materialId", "materialId", { unique: false });
        store.createIndex("variantId", "variantId", { unique: false });
      }

      if (!db.objectStoreNames.contains(STORES.settings)) {
        db.createObjectStore(STORES.settings, { keyPath: "key" });
      }

      if (oldVersion < 2) {
        if (!db.objectStoreNames.contains(STORES.variants)) {
          const store = db.createObjectStore(STORES.variants, { keyPath: "id" });
          store.createIndex("productId", "productId", { unique: false });
          store.createIndex("sku", "sku", { unique: false });
          store.createIndex("updatedAt", "updatedAt", { unique: false });
        }
        if (!db.objectStoreNames.contains(STORES.movements)) {
          const store = db.createObjectStore(STORES.movements, { keyPath: "id" });
          store.createIndex("itemKey", "itemKey", { unique: false });
          store.createIndex("createdAt", "createdAt", { unique: false });
          store.createIndex("reason", "reason", { unique: false });
        }
        // variantId index may be missing on upgraded bom store
        const bomStore = req.transaction.objectStore(STORES.bom);
        if (!bomStore.indexNames.contains("variantId")) {
          bomStore.createIndex("variantId", "variantId", { unique: false });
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

function normalizeSku(sku) {
  return String(sku || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "-");
}

function numOrNull(v) {
  if (v === "" || v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function stockFields(input = {}) {
  return {
    qtyOnHand: Number(input.qtyOnHand) || 0,
    reorderLevel: Number(input.reorderLevel) || 0,
    location: String(input.location || "").trim(),
  };
}

function paginate(items, page = 1, pageSize = LIST_PAGE_SIZE) {
  const total = items.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), pageCount);
  const start = (safePage - 1) * pageSize;
  return {
    items: items.slice(start, start + pageSize),
    total,
    page: safePage,
    pageSize,
    pageCount,
  };
}

/* ---------- Settings ---------- */

export async function getSetting(key, fallback = null) {
  const db = await openDb();
  const tx = db.transaction(STORES.settings, "readonly");
  const row = await reqToPromise(tx.objectStore(STORES.settings).get(key));
  db.close();
  return row ? row.value : fallback;
}

export async function setSetting(key, value) {
  const db = await openDb();
  const tx = db.transaction(STORES.settings, "readwrite");
  tx.objectStore(STORES.settings).put({ key, value });
  await txDone(tx);
  db.close();
}

/* ---------- Materials ---------- */

/**
 * @typedef {{
 *   id: string, sku: string, name: string, category: string, unit: string,
 *   unitCost: number, width: number|null, height: number|null, thickness: number|null,
 *   supplier: string, notes: string, qtyOnHand: number, reorderLevel: number,
 *   location: string, createdAt: string, updatedAt: string
 * }} Material
 */

export async function saveMaterial(input) {
  const prior = input.id ? await getMaterial(input.id) : null;
  const db = await openDb();
  const now = nowIso();
  /** @type {Material} */
  const record = {
    id: input.id || crypto.randomUUID(),
    sku: normalizeSku(input.sku) || `MAT-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
    name: String(input.name || "").trim() || "Untitled material",
    category: String(input.category || "other").trim().toLowerCase(),
    unit: String(input.unit || "pcs").trim().toLowerCase(),
    unitCost: Number(input.unitCost) || 0,
    width: numOrNull(input.width),
    height: numOrNull(input.height),
    thickness: numOrNull(input.thickness),
    supplier: String(input.supplier || "").trim(),
    notes: String(input.notes || "").trim(),
    ...stockFields({
      qtyOnHand: input.qtyOnHand ?? prior?.qtyOnHand,
      reorderLevel: input.reorderLevel ?? prior?.reorderLevel,
      location: input.location ?? prior?.location,
    }),
    createdAt: input.createdAt || prior?.createdAt || now,
    updatedAt: now,
  };

  const tx = db.transaction(STORES.materials, "readwrite");
  tx.objectStore(STORES.materials).put(record);
  await txDone(tx);
  db.close();
  return record;
}

export async function listMaterials() {
  const db = await openDb();
  const tx = db.transaction(STORES.materials, "readonly");
  const all = await reqToPromise(tx.objectStore(STORES.materials).getAll());
  db.close();
  return all.sort((a, b) => a.name.localeCompare(b.name));
}

export async function getMaterial(id) {
  const db = await openDb();
  const tx = db.transaction(STORES.materials, "readonly");
  const item = await reqToPromise(tx.objectStore(STORES.materials).get(id));
  db.close();
  return item;
}

export async function getMaterialBySku(sku) {
  const all = await listMaterials();
  const key = normalizeSku(sku);
  return all.find((m) => normalizeSku(m.sku) === key);
}

export async function deleteMaterial(id) {
  const db = await openDb();
  const tx = db.transaction([STORES.materials, STORES.bom], "readwrite");
  const bomStore = tx.objectStore(STORES.bom);
  const lines = await reqToPromise(bomStore.getAll());
  for (const line of lines) {
    if (line.materialId === id) bomStore.delete(line.id);
  }
  tx.objectStore(STORES.materials).delete(id);
  await txDone(tx);
  db.close();
}

export async function searchMaterials(query, { page = 1, pageSize = LIST_PAGE_SIZE, lowStockOnly = false } = {}) {
  let all = await listMaterials();
  const q = query.trim().toLowerCase();
  if (q) {
    all = all.filter((m) =>
      [m.sku, m.name, m.category, m.supplier, m.notes, m.location].join(" ").toLowerCase().includes(q)
    );
  }
  if (lowStockOnly) {
    all = all.filter((m) => (m.qtyOnHand || 0) <= (m.reorderLevel || 0));
  }
  return paginate(all, page, pageSize);
}

export async function replaceAllMaterials(rows) {
  const db = await openDb();
  const tx = db.transaction(STORES.materials, "readwrite");
  const store = tx.objectStore(STORES.materials);
  const existing = await reqToPromise(store.getAll());
  for (const row of existing) store.delete(row.id);
  for (const row of rows) store.put(row);
  await txDone(tx);
  db.close();
}

/* ---------- Products ---------- */

/**
 * @typedef {{
 *   id: string, sku: string, name: string, category: string, description: string,
 *   sellPrice: number, unit: string, status: string, notes: string,
 *   qtyOnHand: number, reorderLevel: number, location: string,
 *   createdAt: string, updatedAt: string
 * }} Product
 */

export async function saveProduct(input) {
  const prior = input.id ? await getProduct(input.id) : null;
  const db = await openDb();
  const now = nowIso();
  /** @type {Product} */
  const record = {
    id: input.id || crypto.randomUUID(),
    sku: normalizeSku(input.sku) || `PRD-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
    name: String(input.name || "").trim() || "Untitled product",
    category: String(input.category || "furniture").trim().toLowerCase(),
    description: String(input.description || "").trim(),
    sellPrice: Number(input.sellPrice) || 0,
    unit: String(input.unit || "pcs").trim().toLowerCase(),
    status: String(input.status || "active").trim().toLowerCase(),
    notes: String(input.notes || "").trim(),
    ...stockFields({
      qtyOnHand: input.qtyOnHand ?? prior?.qtyOnHand,
      reorderLevel: input.reorderLevel ?? prior?.reorderLevel,
      location: input.location ?? prior?.location,
    }),
    createdAt: input.createdAt || prior?.createdAt || now,
    updatedAt: now,
  };

  const tx = db.transaction(STORES.products, "readwrite");
  tx.objectStore(STORES.products).put(record);
  await txDone(tx);
  db.close();
  return record;
}

export async function listProducts() {
  const db = await openDb();
  const tx = db.transaction(STORES.products, "readonly");
  const all = await reqToPromise(tx.objectStore(STORES.products).getAll());
  db.close();
  return all.sort((a, b) => a.name.localeCompare(b.name));
}

export async function getProduct(id) {
  const db = await openDb();
  const tx = db.transaction(STORES.products, "readonly");
  const item = await reqToPromise(tx.objectStore(STORES.products).get(id));
  db.close();
  return item;
}

export async function getProductBySku(sku) {
  const all = await listProducts();
  const key = normalizeSku(sku);
  return all.find((p) => normalizeSku(p.sku) === key);
}

export async function deleteProduct(id) {
  const db = await openDb();
  const tx = db.transaction([STORES.products, STORES.bom, STORES.variants], "readwrite");
  const bomStore = tx.objectStore(STORES.bom);
  const lines = await reqToPromise(bomStore.getAll());
  for (const line of lines) {
    if (line.productId === id) bomStore.delete(line.id);
  }
  const varStore = tx.objectStore(STORES.variants);
  const variants = await reqToPromise(varStore.index("productId").getAll(id));
  for (const v of variants) varStore.delete(v.id);
  tx.objectStore(STORES.products).delete(id);
  await txDone(tx);
  db.close();
}

export async function searchProducts(
  query,
  { page = 1, pageSize = LIST_PAGE_SIZE, category = "", status = "", lowStockOnly = false } = {}
) {
  let all = await listProducts();
  const q = query.trim().toLowerCase();
  if (q) {
    all = all.filter((p) =>
      [p.sku, p.name, p.category, p.description, p.notes, p.status, p.location].join(" ").toLowerCase().includes(q)
    );
  }
  if (category) all = all.filter((p) => p.category === category);
  if (status) all = all.filter((p) => p.status === status);
  if (lowStockOnly) {
    const variants = await listVariants();
    const byProduct = new Map();
    for (const v of variants) {
      const list = byProduct.get(v.productId) || [];
      list.push(v);
      byProduct.set(v.productId, list);
    }
    all = all.filter((p) => {
      const vs = byProduct.get(p.id);
      if (vs?.length) return vs.some((v) => (v.qtyOnHand || 0) <= (v.reorderLevel || 0));
      return (p.qtyOnHand || 0) <= (p.reorderLevel || 0);
    });
  }
  return paginate(all, page, pageSize);
}

export async function replaceAllProducts(rows) {
  const db = await openDb();
  const tx = db.transaction(STORES.products, "readwrite");
  const store = tx.objectStore(STORES.products);
  const existing = await reqToPromise(store.getAll());
  for (const row of existing) store.delete(row.id);
  for (const row of rows) store.put(row);
  await txDone(tx);
  db.close();
}

/* ---------- Variants (custom options: finish, size, colour, etc.) ---------- */

/**
 * @typedef {{
 *   id: string, productId: string, sku: string, name: string,
 *   finish: string, size: string, colour: string, attributes: string,
 *   sellPrice: number, status: string, notes: string,
 *   qtyOnHand: number, reorderLevel: number, location: string,
 *   createdAt: string, updatedAt: string
 * }} Variant
 */

export async function saveVariant(input) {
  if (!input.productId) throw new Error("Variant requires a productId");
  const prior = input.id ? await getVariant(input.id) : null;
  const db = await openDb();
  const now = nowIso();
  /** @type {Variant} */
  const record = {
    id: input.id || crypto.randomUUID(),
    productId: input.productId,
    sku: normalizeSku(input.sku) || `VAR-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
    name: String(input.name || "").trim() || "Variant",
    finish: String(input.finish || "").trim(),
    size: String(input.size || "").trim(),
    colour: String(input.colour || input.color || "").trim(),
    attributes: String(input.attributes || "").trim(),
    sellPrice: Number(input.sellPrice) || 0,
    status: String(input.status || "active").trim().toLowerCase(),
    notes: String(input.notes || "").trim(),
    ...stockFields({
      qtyOnHand: input.qtyOnHand ?? prior?.qtyOnHand,
      reorderLevel: input.reorderLevel ?? prior?.reorderLevel,
      location: input.location ?? prior?.location,
    }),
    createdAt: input.createdAt || prior?.createdAt || now,
    updatedAt: now,
  };

  const tx = db.transaction(STORES.variants, "readwrite");
  tx.objectStore(STORES.variants).put(record);
  await txDone(tx);
  db.close();
  return record;
}

export async function listVariants(productId = null) {
  const db = await openDb();
  const tx = db.transaction(STORES.variants, "readonly");
  const store = tx.objectStore(STORES.variants);
  let all;
  if (productId) {
    all = await reqToPromise(store.index("productId").getAll(productId));
  } else {
    all = await reqToPromise(store.getAll());
  }
  db.close();
  return all.sort((a, b) => a.name.localeCompare(b.name) || a.sku.localeCompare(b.sku));
}

export async function getVariant(id) {
  const db = await openDb();
  const tx = db.transaction(STORES.variants, "readonly");
  const item = await reqToPromise(tx.objectStore(STORES.variants).get(id));
  db.close();
  return item;
}

export async function getVariantBySku(sku) {
  const all = await listVariants();
  const key = normalizeSku(sku);
  return all.find((v) => normalizeSku(v.sku) === key);
}

export async function deleteVariant(id) {
  const db = await openDb();
  const tx = db.transaction([STORES.variants, STORES.bom], "readwrite");
  const bomStore = tx.objectStore(STORES.bom);
  const lines = await reqToPromise(bomStore.getAll());
  for (const line of lines) {
    if (line.variantId === id) bomStore.delete(line.id);
  }
  tx.objectStore(STORES.variants).delete(id);
  await txDone(tx);
  db.close();
}

export async function replaceAllVariants(rows) {
  const db = await openDb();
  const tx = db.transaction(STORES.variants, "readwrite");
  const store = tx.objectStore(STORES.variants);
  const existing = await reqToPromise(store.getAll());
  for (const row of existing) store.delete(row.id);
  for (const row of rows) store.put(row);
  await txDone(tx);
  db.close();
}

export async function searchVariants(query, { page = 1, pageSize = LIST_PAGE_SIZE, lowStockOnly = false } = {}) {
  let all = await listVariants();
  const q = query.trim().toLowerCase();
  if (q) {
    all = all.filter((v) =>
      [v.sku, v.name, v.finish, v.size, v.colour, v.attributes, v.notes, v.location]
        .join(" ")
        .toLowerCase()
        .includes(q)
    );
  }
  if (lowStockOnly) {
    all = all.filter((v) => (v.qtyOnHand || 0) <= (v.reorderLevel || 0));
  }
  return paginate(all, page, pageSize);
}

/* ---------- BOM lines ---------- */

/**
 * @typedef {{
 *   id: string, productId: string, materialId: string, variantId: string|null,
 *   qty: number, wastePct: number, notes: string, sortOrder: number,
 *   createdAt: string, updatedAt: string
 * }} BomLine
 */

export async function saveBomLine(input) {
  const db = await openDb();
  const now = nowIso();
  /** @type {BomLine} */
  const record = {
    id: input.id || crypto.randomUUID(),
    productId: input.productId,
    materialId: input.materialId,
    variantId: input.variantId || null,
    qty: Number(input.qty) || 0,
    wastePct: Number(input.wastePct) || 0,
    notes: String(input.notes || "").trim(),
    sortOrder: Number(input.sortOrder) || 0,
    createdAt: input.createdAt || now,
    updatedAt: now,
  };

  const tx = db.transaction(STORES.bom, "readwrite");
  tx.objectStore(STORES.bom).put(record);
  await txDone(tx);
  db.close();
  return record;
}

export async function listBomLines(productId = null) {
  const db = await openDb();
  const tx = db.transaction(STORES.bom, "readonly");
  const store = tx.objectStore(STORES.bom);
  let all;
  if (productId) {
    all = await reqToPromise(store.index("productId").getAll(productId));
  } else {
    all = await reqToPromise(store.getAll());
  }
  db.close();
  return all.sort((a, b) => (a.sortOrder - b.sortOrder) || a.createdAt.localeCompare(b.createdAt));
}

export async function deleteBomLine(id) {
  const db = await openDb();
  const tx = db.transaction(STORES.bom, "readwrite");
  await reqToPromise(tx.objectStore(STORES.bom).delete(id));
  db.close();
}

export async function replaceAllBomLines(rows) {
  const db = await openDb();
  const tx = db.transaction(STORES.bom, "readwrite");
  const store = tx.objectStore(STORES.bom);
  const existing = await reqToPromise(store.getAll());
  for (const row of existing) store.delete(row.id);
  for (const row of rows) store.put(row);
  await txDone(tx);
  db.close();
}

/**
 * BOM for a product: shared lines + optional variant-specific extras.
 * @param {string} productId
 * @param {string|null} [variantId]
 */
export async function getBomWithDetails(productId, variantId = null) {
  const [lines, materials] = await Promise.all([listBomLines(productId), listMaterials()]);
  const byId = new Map(materials.map((m) => [m.id, m]));
  const filtered = lines.filter((line) => {
    if (!line.variantId) return true;
    return variantId && line.variantId === variantId;
  });
  let materialCost = 0;
  const detailed = filtered.map((line) => {
    const material = byId.get(line.materialId) || null;
    const qtyWithWaste = line.qty * (1 + (line.wastePct || 0) / 100);
    const lineCost = material ? qtyWithWaste * (material.unitCost || 0) : 0;
    materialCost += lineCost;
    return { ...line, material, qtyWithWaste, lineCost };
  });
  return { lines: detailed, materialCost };
}

export async function getCuttablePartsFromBom(productId, productQty = 1, variantId = null) {
  const { lines } = await getBomWithDetails(productId, variantId);
  return lines
    .filter((l) => l.material && l.material.width > 0 && l.material.height > 0)
    .map((l) => ({
      name: l.material.name,
      w: l.material.width,
      h: l.material.height,
      qty: Math.ceil(l.qtyWithWaste * productQty),
      materialId: l.material.id,
      sku: l.material.sku,
      thickness: l.material.thickness,
    }));
}

/**
 * Build a production materials plan (BOM × quantity) without deducting stock.
 * @param {string} productId
 * @param {number} quantity — how many finished products to produce
 * @param {string|null} [variantId]
 */
export async function buildProductionPlan(productId, quantity, variantId = null) {
  const qty = Number(quantity);
  if (!Number.isFinite(qty) || qty <= 0) throw new Error("Production quantity must be greater than zero");

  const product = await getProduct(productId);
  if (!product) throw new Error("Product not found");
  const variant = variantId ? await getVariant(variantId) : null;
  if (variantId && !variant) throw new Error("Variant not found");
  if (variant && variant.productId !== productId) throw new Error("Variant does not belong to this product");

  const { lines, materialCost } = await getBomWithDetails(productId, variantId);
  if (!lines.length) throw new Error("Add materials to the Bill of Materials before production");

  /** @type {Map<string, object>} */
  const byMaterial = new Map();
  for (const line of lines) {
    if (!line.materialId || !line.material) continue;
    const needed = line.qtyWithWaste * qty;
    const prior = byMaterial.get(line.materialId);
    if (prior) {
      prior.perUnitQty += line.qtyWithWaste;
      prior.neededQty += needed;
      prior.lineCost += (line.lineCost || 0) * qty;
      if (line.notes) prior.notes = [prior.notes, line.notes].filter(Boolean).join("; ");
    } else {
      byMaterial.set(line.materialId, {
        materialId: line.materialId,
        sku: line.material.sku,
        name: line.material.name,
        category: line.material.category,
        unit: line.material.unit,
        location: line.material.location || "",
        perUnitQty: line.qtyWithWaste,
        neededQty: needed,
        onHand: line.material.qtyOnHand || 0,
        unitCost: line.material.unitCost || 0,
        lineCost: (line.lineCost || 0) * qty,
        notes: line.notes || "",
      });
    }
  }

  const materials = [...byMaterial.values()].map((row) => {
    const rounded = Math.round(row.neededQty * 1000) / 1000;
    const shortfall = Math.max(0, Math.round((rounded - row.onHand) * 1000) / 1000);
    return {
      ...row,
      neededQty: rounded,
      perUnitQty: Math.round(row.perUnitQty * 1000) / 1000,
      shortfall,
      sufficient: shortfall <= 0,
      qtyAfter: Math.round((row.onHand - rounded) * 1000) / 1000,
    };
  });

  materials.sort((a, b) => a.name.localeCompare(b.name));

  const shortages = materials.filter((m) => !m.sufficient);
  return {
    product,
    variant,
    quantity: qty,
    materials,
    shortages,
    canProduce: shortages.length === 0,
    materialCostPerUnit: materialCost,
    totalMaterialCost: materialCost * qty,
    createdAt: nowIso(),
  };
}

/**
 * Run production: deduct BOM materials from stock and add finished goods.
 * @param {string} productId
 * @param {number} quantity
 * @param {{ variantId?: string|null, reference?: string, notes?: string }} [options]
 */
export async function runProduction(productId, quantity, options = {}) {
  const variantId = options.variantId || null;
  const reference = String(options.reference || "").trim() || `PROD-${Date.now().toString(36).toUpperCase()}`;
  const plan = await buildProductionPlan(productId, quantity, variantId);

  if (!plan.canProduce) {
    const msg = plan.shortages
      .map((s) => `${s.sku}: need ${s.neededQty}, have ${s.onHand}`)
      .join("; ");
    const err = new Error(`Insufficient raw material stock. ${msg}`);
    err.plan = plan;
    throw err;
  }

  for (const row of plan.materials) {
    if (row.neededQty <= 0) continue;
    await recordStockMovement({
      itemType: "material",
      itemId: row.materialId,
      qtyChange: -row.neededQty,
      reason: "issue",
      reference,
      notes: `Production ${plan.product.sku} × ${plan.quantity}${plan.variant ? ` (${plan.variant.sku})` : ""}`,
    });
  }

  if (plan.variant) {
    await recordStockMovement({
      itemType: "variant",
      itemId: plan.variant.id,
      qtyChange: plan.quantity,
      reason: "produce",
      reference,
      notes: options.notes || `Produced ${plan.product.name}`,
    });
  } else {
    await recordStockMovement({
      itemType: "product",
      itemId: plan.product.id,
      qtyChange: plan.quantity,
      reason: "produce",
      reference,
      notes: options.notes || `Produced ${plan.product.name}`,
    });
  }

  const refreshed = [];
  for (const row of plan.materials) {
    const mat = await getMaterial(row.materialId);
    refreshed.push({
      ...row,
      onHandBefore: row.onHand,
      onHandAfter: mat?.qtyOnHand ?? row.qtyAfter,
      issuedQty: row.neededQty,
    });
  }

  return {
    ...plan,
    materials: refreshed,
    reference,
    completedAt: nowIso(),
  };
}

/* ---------- Stock movements ---------- */

/**
 * @typedef {{
 *   id: string, itemType: 'material'|'product'|'variant', itemId: string,
 *   itemKey: string, qtyChange: number, qtyAfter: number, reason: string,
 *   reference: string, notes: string, createdAt: string
 * }} StockMovement
 */

async function setItemQty(itemType, itemId, qtyOnHand) {
  if (itemType === "material") {
    const m = await getMaterial(itemId);
    if (!m) throw new Error("Material not found");
    return saveMaterial({ ...m, qtyOnHand });
  }
  if (itemType === "product") {
    const p = await getProduct(itemId);
    if (!p) throw new Error("Product not found");
    return saveProduct({ ...p, qtyOnHand });
  }
  if (itemType === "variant") {
    const v = await getVariant(itemId);
    if (!v) throw new Error("Variant not found");
    return saveVariant({ ...v, qtyOnHand });
  }
  throw new Error("Unknown item type");
}

async function getItemQty(itemType, itemId) {
  if (itemType === "material") return (await getMaterial(itemId))?.qtyOnHand || 0;
  if (itemType === "product") return (await getProduct(itemId))?.qtyOnHand || 0;
  if (itemType === "variant") return (await getVariant(itemId))?.qtyOnHand || 0;
  return 0;
}

/**
 * Record a stock movement and update on-hand qty.
 * @param {{ itemType: string, itemId: string, qtyChange: number, reason?: string, reference?: string, notes?: string }} input
 */
export async function recordStockMovement(input) {
  const itemType = String(input.itemType || "").toLowerCase();
  const itemId = input.itemId;
  if (!["material", "product", "variant"].includes(itemType)) {
    throw new Error("itemType must be material, product, or variant");
  }
  if (!itemId) throw new Error("itemId required");
  const qtyChange = Number(input.qtyChange);
  if (!Number.isFinite(qtyChange) || qtyChange === 0) throw new Error("qtyChange must be a non-zero number");

  const current = await getItemQty(itemType, itemId);
  const qtyAfter = current + qtyChange;
  if (qtyAfter < 0) throw new Error(`Insufficient stock (on hand: ${current})`);

  await setItemQty(itemType, itemId, qtyAfter);

  const now = nowIso();
  /** @type {StockMovement} */
  const movement = {
    id: crypto.randomUUID(),
    itemType,
    itemId,
    itemKey: `${itemType}:${itemId}`,
    qtyChange,
    qtyAfter,
    reason: String(input.reason || "adjust").trim().toLowerCase(),
    reference: String(input.reference || "").trim(),
    notes: String(input.notes || "").trim(),
    createdAt: now,
  };

  const db = await openDb();
  const tx = db.transaction(STORES.movements, "readwrite");
  tx.objectStore(STORES.movements).put(movement);
  await txDone(tx);
  db.close();
  return movement;
}

export async function listStockMovements({ itemType = null, itemId = null, limit = 200 } = {}) {
  const db = await openDb();
  const tx = db.transaction(STORES.movements, "readonly");
  let all = await reqToPromise(tx.objectStore(STORES.movements).getAll());
  db.close();
  if (itemType && itemId) {
    const key = `${itemType}:${itemId}`;
    all = all.filter((m) => m.itemKey === key);
  } else if (itemType) {
    all = all.filter((m) => m.itemType === itemType);
  }
  return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
}

export async function replaceAllMovements(rows) {
  const db = await openDb();
  const tx = db.transaction(STORES.movements, "readwrite");
  const store = tx.objectStore(STORES.movements);
  const existing = await reqToPromise(store.getAll());
  for (const row of existing) store.delete(row.id);
  for (const row of rows) store.put(row);
  await txDone(tx);
  db.close();
}

/**
 * Unified stock overview for Stock Control UI (materials + products without variants + variants).
 */
export async function getStockOverview({ query = "", lowStockOnly = false, page = 1, pageSize = LIST_PAGE_SIZE } = {}) {
  const [materials, products, variants] = await Promise.all([listMaterials(), listProducts(), listVariants()]);
  const productsWithVariants = new Set(variants.map((v) => v.productId));
  const q = query.trim().toLowerCase();

  /** @type {Array<object>} */
  let rows = [];

  for (const m of materials) {
    rows.push({
      kind: "material",
      id: m.id,
      sku: m.sku,
      name: m.name,
      category: m.category,
      unit: m.unit,
      qtyOnHand: m.qtyOnHand || 0,
      reorderLevel: m.reorderLevel || 0,
      location: m.location || "",
      unitCost: m.unitCost || 0,
      parentSku: "",
      low: (m.qtyOnHand || 0) <= (m.reorderLevel || 0),
    });
  }

  for (const p of products) {
    if (productsWithVariants.has(p.id)) continue;
    rows.push({
      kind: "product",
      id: p.id,
      sku: p.sku,
      name: p.name,
      category: p.category,
      unit: p.unit,
      qtyOnHand: p.qtyOnHand || 0,
      reorderLevel: p.reorderLevel || 0,
      location: p.location || "",
      unitCost: p.sellPrice || 0,
      parentSku: "",
      low: (p.qtyOnHand || 0) <= (p.reorderLevel || 0),
    });
  }

  const prodById = new Map(products.map((p) => [p.id, p]));
  for (const v of variants) {
    const parent = prodById.get(v.productId);
    rows.push({
      kind: "variant",
      id: v.id,
      sku: v.sku,
      name: `${parent?.name || "Product"} — ${v.name}`,
      category: parent?.category || "",
      unit: parent?.unit || "pcs",
      qtyOnHand: v.qtyOnHand || 0,
      reorderLevel: v.reorderLevel || 0,
      location: v.location || "",
      unitCost: v.sellPrice || 0,
      parentSku: parent?.sku || "",
      finish: v.finish,
      size: v.size,
      colour: v.colour,
      low: (v.qtyOnHand || 0) <= (v.reorderLevel || 0),
    });
  }

  if (q) {
    rows = rows.filter((r) =>
      [r.sku, r.name, r.category, r.location, r.parentSku, r.finish, r.size, r.colour]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(q)
    );
  }
  if (lowStockOnly) rows = rows.filter((r) => r.low);

  rows.sort((a, b) => {
    if (a.low !== b.low) return a.low ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  const summary = {
    totalSkus: rows.length,
    lowStock: rows.filter((r) => r.low).length,
    materialSkus: rows.filter((r) => r.kind === "material").length,
    productSkus: rows.filter((r) => r.kind === "product").length,
    variantSkus: rows.filter((r) => r.kind === "variant").length,
  };

  return { ...paginate(rows, page, pageSize), summary };
}

/** Dump everything for cloud sync / Excel. */
export async function exportAllData() {
  const [materials, products, bomLines, variants, movements] = await Promise.all([
    listMaterials(),
    listProducts(),
    listBomLines(),
    listVariants(),
    listStockMovements({ limit: 50000 }),
  ]);
  return { materials, products, bomLines, variants, movements, exportedAt: nowIso() };
}

/** Import a full snapshot (merge by SKU / identity). */
export async function importSnapshot(
  { materials = [], products = [], bomLines = [], variants = [], movements = [] },
  mode = "merge"
) {
  if (mode === "replace") {
    await replaceAllMaterials(materials);
    await replaceAllProducts(products);
    await replaceAllVariants(variants);
    await replaceAllBomLines(bomLines);
    if (movements.length) await replaceAllMovements(movements);
    return {
      materials: materials.length,
      products: products.length,
      bomLines: bomLines.length,
      variants: variants.length,
      movements: movements.length,
    };
  }

  const existingMats = await listMaterials();
  const existingProds = await listProducts();
  const existingVars = await listVariants();
  const matBySku = new Map(existingMats.map((m) => [normalizeSku(m.sku), m]));
  const prodBySku = new Map(existingProds.map((p) => [normalizeSku(p.sku), p]));
  const varBySku = new Map(existingVars.map((v) => [normalizeSku(v.sku), v]));
  const idMapMats = new Map();
  const idMapProds = new Map();
  const idMapVars = new Map();

  for (const m of materials) {
    const sku = normalizeSku(m.sku);
    const prior = matBySku.get(sku);
    const saved = await saveMaterial({
      ...m,
      id: prior?.id || m.id || crypto.randomUUID(),
      createdAt: prior?.createdAt || m.createdAt,
    });
    idMapMats.set(m.id, saved.id);
    if (sku) idMapMats.set(sku, saved.id);
  }

  for (const p of products) {
    const sku = normalizeSku(p.sku);
    const prior = prodBySku.get(sku);
    const saved = await saveProduct({
      ...p,
      id: prior?.id || p.id || crypto.randomUUID(),
      createdAt: prior?.createdAt || p.createdAt,
    });
    idMapProds.set(p.id, saved.id);
    if (sku) idMapProds.set(sku, saved.id);
  }

  for (const v of variants) {
    let productId = idMapProds.get(v.productId) || v.productId;
    if (String(productId).startsWith("sku:")) {
      const psku = normalizeSku(productId.slice(4));
      productId = idMapProds.get(psku) || (await getProductBySku(psku))?.id;
    }
    if (!productId) continue;
    const sku = normalizeSku(v.sku);
    const prior = varBySku.get(sku);
    const saved = await saveVariant({
      ...v,
      productId,
      id: prior?.id || v.id || crypto.randomUUID(),
      createdAt: prior?.createdAt || v.createdAt,
    });
    idMapVars.set(v.id, saved.id);
    if (sku) idMapVars.set(sku, saved.id);
  }

  const importedProductIds = new Set(
    products.map((p) => idMapProds.get(p.id) || p.id).filter(Boolean)
  );
  if (importedProductIds.size && bomLines.length) {
    const existingBom = await listBomLines();
    for (const line of existingBom) {
      if (importedProductIds.has(line.productId)) await deleteBomLine(line.id);
    }
  }

  let bomCount = 0;
  for (const line of bomLines) {
    let productId = idMapProds.get(line.productId) || line.productId;
    let materialId = idMapMats.get(line.materialId) || line.materialId;
    let variantId = line.variantId ? idMapVars.get(line.variantId) || line.variantId : null;

    if (String(productId).startsWith("sku:")) {
      const sku = normalizeSku(productId.slice(4));
      const p = (await getProductBySku(sku)) || prodBySku.get(sku);
      productId = p?.id;
    }
    if (String(materialId).startsWith("sku:")) {
      const sku = normalizeSku(materialId.slice(4));
      const m = (await getMaterialBySku(sku)) || matBySku.get(sku);
      materialId = m?.id;
    }
    if (variantId && String(variantId).startsWith("sku:")) {
      const sku = normalizeSku(variantId.slice(4));
      variantId = idMapVars.get(sku) || (await getVariantBySku(sku))?.id || null;
    }

    if (!productId || !materialId) continue;
    await saveBomLine({ ...line, id: crypto.randomUUID(), productId, materialId, variantId });
    bomCount += 1;
  }

  return {
    materials: materials.length,
    products: products.length,
    bomLines: bomCount,
    variants: variants.length,
    movements: 0,
  };
}

export { normalizeSku, paginate };
