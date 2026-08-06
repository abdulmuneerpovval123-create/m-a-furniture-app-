/**
 * Optional Supabase cloud storage + auth for Product Master, Variants, BOM & Stock.
 */

import {
  exportAllData,
  importSnapshot,
  getSetting,
  setSetting,
} from "./master-db.js";
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "./supabase-config.js";

const SCRIPT_ID = "supabase-js-cdn";

/** @type {import("@supabase/supabase-js").SupabaseClient | null} */
let cachedClient = null;
let cachedClientKey = "";

function loadSupabaseSdk() {
  if (window.supabase?.createClient) return Promise.resolve(window.supabase);
  return new Promise((resolve, reject) => {
    const existing = document.getElementById(SCRIPT_ID);
    if (existing) {
      existing.addEventListener("load", () => resolve(window.supabase));
      existing.addEventListener("error", () => reject(new Error("Failed to load Supabase SDK")));
      return;
    }
    const script = document.createElement("script");
    script.id = SCRIPT_ID;
    script.src = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js";
    script.async = true;
    script.onload = () => resolve(window.supabase);
    script.onerror = () => reject(new Error("Failed to load Supabase SDK"));
    document.head.appendChild(script);
  });
}

/**
 * Writes URL + publishable key from js/supabase-config.js into local settings
 * so Cloud & Excel / sync use them automatically.
 * @returns {Promise<{ applied: boolean, url: string }>}
 */
export async function applyEmbeddedCloudConfig() {
  const url = String(SUPABASE_URL || "").trim();
  const anonKey = String(SUPABASE_PUBLISHABLE_KEY || "").trim();
  if (!url || !anonKey) {
    return { applied: false, url: "" };
  }
  const existing = await getCloudConfig();
  if (existing.url === url && existing.anonKey === anonKey) {
    return { applied: true, url };
  }
  await saveCloudConfig({ url, anonKey });
  return { applied: true, url };
}

export async function getCloudConfig() {
  const [url, anonKey] = await Promise.all([
    getSetting("supabaseUrl", ""),
    getSetting("supabaseAnonKey", ""),
  ]);
  // Prefer embedded config when present (so file edits take effect immediately)
  const embeddedUrl = String(SUPABASE_URL || "").trim();
  const embeddedKey = String(SUPABASE_PUBLISHABLE_KEY || "").trim();
  if (embeddedUrl && embeddedKey) {
    return { url: embeddedUrl, anonKey: embeddedKey };
  }
  return { url: url || "", anonKey: anonKey || "" };
}

export async function saveCloudConfig({ url, anonKey }) {
  await setSetting("supabaseUrl", String(url || "").trim());
  await setSetting("supabaseAnonKey", String(anonKey || "").trim());
  resetClient();
}

export async function isCloudConfigured() {
  const { url, anonKey } = await getCloudConfig();
  return Boolean(url && anonKey);
}

function resetClient() {
  cachedClient = null;
  cachedClientKey = "";
}

async function getClient() {
  const { url, anonKey } = await getCloudConfig();
  if (!url || !anonKey) {
    throw new Error("Cloud storage is not configured. Open Cloud & Excel and add your Supabase URL and anon key.");
  }
  const key = `${url}\n${anonKey}`;
  if (cachedClient && cachedClientKey === key) return cachedClient;

  const sdk = await loadSupabaseSdk();
  cachedClient = sdk.createClient(url, anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      storage: window.localStorage,
    },
  });
  cachedClientKey = key;
  return cachedClient;
}

export async function getAuthSession() {
  if (!(await isCloudConfigured())) return null;
  const client = await getClient();
  const { data, error } = await client.auth.getSession();
  if (error) throw new Error(error.message);
  return data.session || null;
}

export async function getAuthUser() {
  const session = await getAuthSession();
  return session?.user || null;
}

export async function signInWithPassword(email, password) {
  const client = await getClient();
  const { data, error } = await client.auth.signInWithPassword({
    email: String(email || "").trim(),
    password: String(password || ""),
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function signUpWithPassword(email, password) {
  const client = await getClient();
  const { data, error } = await client.auth.signUp({
    email: String(email || "").trim(),
    password: String(password || ""),
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function signOut() {
  if (!(await isCloudConfigured())) return;
  const client = await getClient();
  const { error } = await client.auth.signOut();
  if (error) throw new Error(error.message);
}

async function requireAuth() {
  const session = await getAuthSession();
  if (!session) {
    throw new Error("Sign in to Supabase first (Cloud & Excel → email / password).");
  }
  return session;
}

function mapMaterial(m) {
  return {
    id: m.id,
    sku: m.sku,
    name: m.name,
    category: m.category,
    unit: m.unit,
    unit_cost: m.unitCost,
    width: m.width,
    height: m.height,
    thickness: m.thickness,
    supplier: m.supplier,
    notes: m.notes,
    qty_on_hand: m.qtyOnHand || 0,
    reorder_level: m.reorderLevel || 0,
    location: m.location || "",
    created_at: m.createdAt,
    updated_at: m.updatedAt,
  };
}

function mapProduct(p) {
  return {
    id: p.id,
    sku: p.sku,
    name: p.name,
    category: p.category,
    description: p.description,
    sell_price: p.sellPrice,
    unit: p.unit,
    status: p.status,
    notes: p.notes,
    qty_on_hand: p.qtyOnHand || 0,
    reorder_level: p.reorderLevel || 0,
    location: p.location || "",
    created_at: p.createdAt,
    updated_at: p.updatedAt,
  };
}

function mapVariant(v) {
  return {
    id: v.id,
    product_id: v.productId,
    sku: v.sku,
    name: v.name,
    finish: v.finish || "",
    size: v.size || "",
    colour: v.colour || "",
    attributes: v.attributes || "",
    sell_price: v.sellPrice || 0,
    status: v.status || "active",
    notes: v.notes || "",
    qty_on_hand: v.qtyOnHand || 0,
    reorder_level: v.reorderLevel || 0,
    location: v.location || "",
    created_at: v.createdAt,
    updated_at: v.updatedAt,
  };
}

function mapBom(b) {
  return {
    id: b.id,
    product_id: b.productId,
    material_id: b.materialId,
    variant_id: b.variantId || null,
    qty: b.qty,
    waste_pct: b.wastePct,
    notes: b.notes,
    sort_order: b.sortOrder,
    created_at: b.createdAt,
    updated_at: b.updatedAt,
  };
}

function mapMovement(m) {
  return {
    id: m.id,
    item_type: m.itemType,
    item_id: m.itemId,
    item_key: m.itemKey,
    qty_change: m.qtyChange,
    qty_after: m.qtyAfter,
    reason: m.reason,
    reference: m.reference || "",
    notes: m.notes || "",
    created_at: m.createdAt,
  };
}

export async function pushToCloud() {
  await requireAuth();
  const client = await getClient();
  const { materials, products, bomLines, variants, movements } = await exportAllData();

  const matPayload = materials.map(mapMaterial);
  const prodPayload = products.map(mapProduct);
  const varPayload = variants.map(mapVariant);
  const bomPayload = bomLines.map(mapBom);
  const movPayload = movements.map(mapMovement);

  if (matPayload.length) {
    const { error } = await client.from("materials").upsert(matPayload, { onConflict: "id" });
    if (error) throw new Error(`Materials sync failed: ${error.message}`);
  }
  if (prodPayload.length) {
    const { error } = await client.from("products").upsert(prodPayload, { onConflict: "id" });
    if (error) throw new Error(`Products sync failed: ${error.message}`);
  }
  if (varPayload.length) {
    const { error } = await client.from("variants").upsert(varPayload, { onConflict: "id" });
    if (error) throw new Error(`Variants sync failed: ${error.message}`);
  }

  const { error: delBom } = await client.from("bom_lines").delete().not("id", "is", null);
  if (delBom) throw new Error(`BOM clear failed: ${delBom.message}`);
  if (bomPayload.length) {
    const { error } = await client.from("bom_lines").insert(bomPayload);
    if (error) throw new Error(`BOM sync failed: ${error.message}`);
  }

  const { error: delMov } = await client.from("stock_movements").delete().not("id", "is", null);
  if (delMov) throw new Error(`Movements clear failed: ${delMov.message}`);
  if (movPayload.length) {
    const chunk = 500;
    for (let i = 0; i < movPayload.length; i += chunk) {
      const { error } = await client.from("stock_movements").insert(movPayload.slice(i, i + chunk));
      if (error) throw new Error(`Movements sync failed: ${error.message}`);
    }
  }

  await setSetting("lastCloudSyncAt", new Date().toISOString());
  await setSetting("lastCloudSyncDirection", "push");
  return {
    materials: matPayload.length,
    products: prodPayload.length,
    variants: varPayload.length,
    bomLines: bomPayload.length,
    movements: movPayload.length,
  };
}

export async function pullFromCloud(mode = "replace") {
  await requireAuth();
  const client = await getClient();

  const [matRes, prodRes, bomRes, varRes, movRes] = await Promise.all([
    client.from("materials").select("*"),
    client.from("products").select("*"),
    client.from("bom_lines").select("*"),
    client.from("variants").select("*"),
    client.from("stock_movements").select("*"),
  ]);

  if (matRes.error) throw new Error(`Materials pull failed: ${matRes.error.message}`);
  if (prodRes.error) throw new Error(`Products pull failed: ${prodRes.error.message}`);
  if (bomRes.error) throw new Error(`BOM pull failed: ${bomRes.error.message}`);
  if (varRes.error) throw new Error(`Variants pull failed: ${varRes.error.message}`);
  if (movRes.error) throw new Error(`Movements pull failed: ${movRes.error.message}`);

  const materials = (matRes.data || []).map((m) => ({
    id: m.id,
    sku: m.sku,
    name: m.name,
    category: m.category,
    unit: m.unit,
    unitCost: Number(m.unit_cost) || 0,
    width: m.width,
    height: m.height,
    thickness: m.thickness,
    supplier: m.supplier || "",
    notes: m.notes || "",
    qtyOnHand: Number(m.qty_on_hand) || 0,
    reorderLevel: Number(m.reorder_level) || 0,
    location: m.location || "",
    createdAt: m.created_at,
    updatedAt: m.updated_at,
  }));

  const products = (prodRes.data || []).map((p) => ({
    id: p.id,
    sku: p.sku,
    name: p.name,
    category: p.category,
    description: p.description || "",
    sellPrice: Number(p.sell_price) || 0,
    unit: p.unit,
    status: p.status,
    notes: p.notes || "",
    qtyOnHand: Number(p.qty_on_hand) || 0,
    reorderLevel: Number(p.reorder_level) || 0,
    location: p.location || "",
    createdAt: p.created_at,
    updatedAt: p.updated_at,
  }));

  const variants = (varRes.data || []).map((v) => ({
    id: v.id,
    productId: v.product_id,
    sku: v.sku,
    name: v.name,
    finish: v.finish || "",
    size: v.size || "",
    colour: v.colour || "",
    attributes: v.attributes || "",
    sellPrice: Number(v.sell_price) || 0,
    status: v.status || "active",
    notes: v.notes || "",
    qtyOnHand: Number(v.qty_on_hand) || 0,
    reorderLevel: Number(v.reorder_level) || 0,
    location: v.location || "",
    createdAt: v.created_at,
    updatedAt: v.updated_at,
  }));

  const bomLines = (bomRes.data || []).map((b) => ({
    id: b.id,
    productId: b.product_id,
    materialId: b.material_id,
    variantId: b.variant_id || null,
    qty: Number(b.qty) || 0,
    wastePct: Number(b.waste_pct) || 0,
    notes: b.notes || "",
    sortOrder: Number(b.sort_order) || 0,
    createdAt: b.created_at,
    updatedAt: b.updated_at,
  }));

  const movements = (movRes.data || []).map((m) => ({
    id: m.id,
    itemType: m.item_type,
    itemId: m.item_id,
    itemKey: m.item_key,
    qtyChange: Number(m.qty_change) || 0,
    qtyAfter: Number(m.qty_after) || 0,
    reason: m.reason || "adjust",
    reference: m.reference || "",
    notes: m.notes || "",
    createdAt: m.created_at,
  }));

  const result = await importSnapshot({ materials, products, bomLines, variants, movements }, mode);
  await setSetting("lastCloudSyncAt", new Date().toISOString());
  await setSetting("lastCloudSyncDirection", "pull");
  return result;
}

export async function testCloudConnection() {
  const client = await getClient();
  const session = await getAuthSession();
  if (!session) {
    throw new Error("URL/key OK, but you are not signed in. Sign in below, then Test again.");
  }
  const { error } = await client.from("products").select("id").limit(1);
  if (error) throw new Error(error.message);
  return { email: session.user?.email || "" };
}
