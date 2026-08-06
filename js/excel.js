/**
 * Excel import / export for Product Master, Variants, BOM & Stock (SheetJS).
 */

import {
  exportAllData,
  importSnapshot,
  normalizeSku,
  listMaterials,
  listProducts,
  listVariants,
} from "./master-db.js";

function ensureXlsx() {
  if (typeof XLSX === "undefined") {
    throw new Error("Excel library not loaded. Check your network connection.");
  }
  return XLSX;
}

function num(v, fallback = 0) {
  if (v === "" || v == null) return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function str(v) {
  return v == null ? "" : String(v).trim();
}

export async function buildWorkbook() {
  const XLSX = ensureXlsx();
  const { materials, products, bomLines, variants, movements } = await exportAllData();
  const matById = new Map(materials.map((m) => [m.id, m]));
  const prodById = new Map(products.map((p) => [p.id, p]));
  const varById = new Map(variants.map((v) => [v.id, v]));

  const materialsSheet = materials.map((m) => ({
    SKU: m.sku,
    Name: m.name,
    Category: m.category,
    Unit: m.unit,
    UnitCost: m.unitCost,
    Width: m.width ?? "",
    Height: m.height ?? "",
    Thickness: m.thickness ?? "",
    Supplier: m.supplier,
    QtyOnHand: m.qtyOnHand || 0,
    ReorderLevel: m.reorderLevel || 0,
    Location: m.location || "",
    Notes: m.notes,
  }));

  const productsSheet = products.map((p) => ({
    SKU: p.sku,
    Name: p.name,
    Category: p.category,
    Description: p.description,
    SellPrice: p.sellPrice,
    Unit: p.unit,
    Status: p.status,
    QtyOnHand: p.qtyOnHand || 0,
    ReorderLevel: p.reorderLevel || 0,
    Location: p.location || "",
    Notes: p.notes,
  }));

  const variantsSheet = variants.map((v) => {
    const parent = prodById.get(v.productId);
    return {
      ProductSKU: parent?.sku || "",
      VariantSKU: v.sku,
      Name: v.name,
      Finish: v.finish || "",
      Size: v.size || "",
      Colour: v.colour || "",
      Attributes: v.attributes || "",
      SellPrice: v.sellPrice || 0,
      Status: v.status || "active",
      QtyOnHand: v.qtyOnHand || 0,
      ReorderLevel: v.reorderLevel || 0,
      Location: v.location || "",
      Notes: v.notes || "",
    };
  });

  const bomSheet = bomLines.map((line) => {
    const product = prodById.get(line.productId);
    const material = matById.get(line.materialId);
    const variant = line.variantId ? varById.get(line.variantId) : null;
    return {
      ProductSKU: product?.sku || "",
      ProductName: product?.name || "",
      VariantSKU: variant?.sku || "",
      MaterialSKU: material?.sku || "",
      MaterialName: material?.name || "",
      Qty: line.qty,
      WastePct: line.wastePct,
      Notes: line.notes,
      SortOrder: line.sortOrder,
    };
  });

  const movementsSheet = movements.map((m) => ({
    ItemType: m.itemType,
    ItemSKU: lookupSku(m, matById, prodById, varById),
    QtyChange: m.qtyChange,
    QtyAfter: m.qtyAfter,
    Reason: m.reason,
    Reference: m.reference || "",
    Notes: m.notes || "",
    CreatedAt: m.createdAt,
  }));

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(materialsSheet.length ? materialsSheet : [{ SKU: "", Name: "" }]), "Materials");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(productsSheet.length ? productsSheet : [{ SKU: "", Name: "" }]), "Products");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(variantsSheet.length ? variantsSheet : [{ ProductSKU: "", VariantSKU: "", Name: "" }]), "Variants");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(bomSheet.length ? bomSheet : [{ ProductSKU: "", MaterialSKU: "", Qty: 1 }]), "BOM");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(movementsSheet.length ? movementsSheet : [{ ItemType: "", ItemSKU: "", QtyChange: 0 }]), "StockMovements");

  const guide = [
    { Sheet: "Materials", Column: "SKU", Required: "Yes", Notes: "Unique material code" },
    { Sheet: "Materials", Column: "QtyOnHand / ReorderLevel", Required: "No", Notes: "Stock control for raw materials" },
    { Sheet: "Products", Column: "SKU", Required: "Yes", Notes: "Parent product / family code" },
    { Sheet: "Variants", Column: "ProductSKU + VariantSKU", Required: "Yes", Notes: "Custom finish/size/colour SKUs under a product" },
    { Sheet: "BOM", Column: "ProductSKU + MaterialSKU", Required: "Yes", Notes: "Optional VariantSKU for variant-only extras" },
    { Sheet: "StockMovements", Column: "—", Required: "Export only", Notes: "History is exported; import ignores this sheet" },
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(guide), "Import Guide");

  return wb;
}

function lookupSku(m, matById, prodById, varById) {
  if (m.itemType === "material") return matById.get(m.itemId)?.sku || "";
  if (m.itemType === "product") return prodById.get(m.itemId)?.sku || "";
  if (m.itemType === "variant") return varById.get(m.itemId)?.sku || "";
  return "";
}

export async function downloadExcel(filename = "MA-Furniture-Master.xlsx") {
  const XLSX = ensureXlsx();
  const wb = await buildWorkbook();
  XLSX.writeFile(wb, filename);
}

export async function downloadExcelTemplate() {
  const XLSX = ensureXlsx();
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet([
      {
        SKU: "PLY-18-8X4",
        Name: "Plywood 18mm 8x4",
        Category: "sheet",
        Unit: "sheet",
        UnitCost: 2800,
        Width: 96,
        Height: 48,
        Thickness: 0.75,
        Supplier: "",
        QtyOnHand: 40,
        ReorderLevel: 10,
        Location: "Yard-A",
        Notes: "",
      },
      {
        SKU: "HNG-SOFT",
        Name: "Soft-close hinge",
        Category: "hardware",
        Unit: "pcs",
        UnitCost: 45,
        Width: "",
        Height: "",
        Thickness: "",
        Supplier: "",
        QtyOnHand: 200,
        ReorderLevel: 50,
        Location: "Store-1",
        Notes: "",
      },
    ]),
    "Materials"
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet([
      {
        SKU: "WRD-2D-210",
        Name: "2-Door Wardrobe 2100",
        Category: "wardrobe",
        Description: "Standard 2-door wardrobe",
        SellPrice: 45000,
        Unit: "pcs",
        Status: "active",
        QtyOnHand: 0,
        ReorderLevel: 2,
        Location: "Showroom",
        Notes: "Use Variants sheet for finish options",
      },
    ]),
    "Products"
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet([
      {
        ProductSKU: "WRD-2D-210",
        VariantSKU: "WRD-2D-210-WAL",
        Name: "Walnut",
        Finish: "Walnut laminate",
        Size: "2100",
        Colour: "Walnut",
        Attributes: "",
        SellPrice: 46000,
        Status: "active",
        QtyOnHand: 3,
        ReorderLevel: 1,
        Location: "Showroom",
        Notes: "",
      },
      {
        ProductSKU: "WRD-2D-210",
        VariantSKU: "WRD-2D-210-WHT",
        Name: "White",
        Finish: "White laminate",
        Size: "2100",
        Colour: "White",
        Attributes: "",
        SellPrice: 45000,
        Status: "active",
        QtyOnHand: 5,
        ReorderLevel: 1,
        Location: "Showroom",
        Notes: "",
      },
    ]),
    "Variants"
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet([
      {
        ProductSKU: "WRD-2D-210",
        ProductName: "2-Door Wardrobe 2100",
        VariantSKU: "",
        MaterialSKU: "PLY-18-8X4",
        MaterialName: "Plywood 18mm 8x4",
        Qty: 3,
        WastePct: 8,
        Notes: "Carcass panels (shared BOM)",
        SortOrder: 1,
      },
      {
        ProductSKU: "WRD-2D-210",
        ProductName: "2-Door Wardrobe 2100",
        VariantSKU: "",
        MaterialSKU: "HNG-SOFT",
        MaterialName: "Soft-close hinge",
        Qty: 4,
        WastePct: 0,
        Notes: "",
        SortOrder: 2,
      },
    ]),
    "BOM"
  );
  XLSX.writeFile(wb, "MA-Furniture-Import-Template.xlsx");
}

function sheetToJson(wb, name) {
  const XLSX = ensureXlsx();
  const sheet = wb.Sheets[name];
  if (!sheet) return [];
  return XLSX.utils.sheet_to_json(sheet, { defval: "" });
}

export function parseExcelBuffer(buffer) {
  const XLSX = ensureXlsx();
  const wb = XLSX.read(buffer, { type: "array" });
  const sheetNames = wb.SheetNames.map((n) => n.toLowerCase());

  const findSheet = (...candidates) => {
    for (const c of candidates) {
      const idx = sheetNames.indexOf(c.toLowerCase());
      if (idx >= 0) return wb.SheetNames[idx];
    }
    return null;
  };

  const matName = findSheet("Materials", "Material", "materials");
  const prodName = findSheet("Products", "Product", "products");
  const varName = findSheet("Variants", "Variant", "variants");
  const bomName = findSheet("BOM", "Bom", "Bill of Materials", "bill of materials");

  const matRows = matName ? sheetToJson(wb, matName) : [];
  const prodRows = prodName ? sheetToJson(wb, prodName) : [];
  const varRows = varName ? sheetToJson(wb, varName) : [];
  const bomRows = bomName ? sheetToJson(wb, bomName) : [];

  const now = new Date().toISOString();
  const materials = [];
  const products = [];
  const variants = [];
  const bomLines = [];
  const matIdBySku = new Map();
  const prodIdBySku = new Map();
  const varIdBySku = new Map();

  for (const row of matRows) {
    const sku = normalizeSku(row.SKU || row.Sku || row.sku || row.Code || row.code);
    const name = str(row.Name || row.name || row.Material || row.material);
    if (!sku && !name) continue;
    const id = crypto.randomUUID();
    const finalSku = sku || `MAT-${id.slice(0, 6).toUpperCase()}`;
    matIdBySku.set(finalSku, id);
    materials.push({
      id,
      sku: finalSku,
      name: name || finalSku,
      category: str(row.Category || row.category || "other").toLowerCase() || "other",
      unit: str(row.Unit || row.unit || "pcs").toLowerCase() || "pcs",
      unitCost: num(row.UnitCost ?? row.Cost ?? row.unitCost),
      width: row.Width === "" || row.Width == null ? null : num(row.Width ?? row.width, null),
      height: row.Height === "" || row.Height == null ? null : num(row.Height ?? row.height, null),
      thickness: row.Thickness === "" || row.Thickness == null ? null : num(row.Thickness ?? row.thickness, null),
      supplier: str(row.Supplier || row.supplier),
      qtyOnHand: num(row.QtyOnHand ?? row.Stock ?? row.qtyOnHand),
      reorderLevel: num(row.ReorderLevel ?? row.Reorder ?? row.reorderLevel),
      location: str(row.Location || row.Bin || row.location),
      notes: str(row.Notes || row.notes),
      createdAt: now,
      updatedAt: now,
    });
  }

  for (const row of prodRows) {
    const sku = normalizeSku(row.SKU || row.Sku || row.sku || row.Code || row.code);
    const name = str(row.Name || row.name || row.Product || row.product);
    if (!sku && !name) continue;
    const id = crypto.randomUUID();
    const finalSku = sku || `PRD-${id.slice(0, 6).toUpperCase()}`;
    prodIdBySku.set(finalSku, id);
    products.push({
      id,
      sku: finalSku,
      name: name || finalSku,
      category: str(row.Category || row.category || "furniture").toLowerCase() || "furniture",
      description: str(row.Description || row.description),
      sellPrice: num(row.SellPrice ?? row.Price ?? row.sellPrice),
      unit: str(row.Unit || row.unit || "pcs").toLowerCase() || "pcs",
      status: str(row.Status || row.status || "active").toLowerCase() || "active",
      qtyOnHand: num(row.QtyOnHand ?? row.Stock ?? row.qtyOnHand),
      reorderLevel: num(row.ReorderLevel ?? row.Reorder ?? row.reorderLevel),
      location: str(row.Location || row.Bin || row.location),
      notes: str(row.Notes || row.notes),
      createdAt: now,
      updatedAt: now,
    });
  }

  for (const row of varRows) {
    const productSku = normalizeSku(row.ProductSKU || row.ProductSku || row["Product SKU"] || row.product_sku);
    const sku = normalizeSku(row.VariantSKU || row.SKU || row.Sku || row.sku || row.Code);
    const name = str(row.Name || row.name || row.Variant || row.variant);
    if (!productSku || (!sku && !name)) continue;
    const id = crypto.randomUUID();
    const finalSku = sku || `VAR-${id.slice(0, 6).toUpperCase()}`;
    varIdBySku.set(finalSku, id);
    const productId = prodIdBySku.get(productSku) || `sku:${productSku}`;
    variants.push({
      id,
      productId,
      sku: finalSku,
      name: name || finalSku,
      finish: str(row.Finish || row.finish),
      size: str(row.Size || row.size),
      colour: str(row.Colour || row.Color || row.colour || row.color),
      attributes: str(row.Attributes || row.attributes),
      sellPrice: num(row.SellPrice ?? row.Price ?? row.sellPrice),
      status: str(row.Status || row.status || "active").toLowerCase() || "active",
      qtyOnHand: num(row.QtyOnHand ?? row.Stock ?? row.qtyOnHand),
      reorderLevel: num(row.ReorderLevel ?? row.Reorder ?? row.reorderLevel),
      location: str(row.Location || row.location),
      notes: str(row.Notes || row.notes),
      createdAt: now,
      updatedAt: now,
      _productSku: productSku,
    });
  }

  for (const row of bomRows) {
    const productSku = normalizeSku(row.ProductSKU || row.ProductSku || row["Product SKU"] || row.product_sku);
    const materialSku = normalizeSku(row.MaterialSKU || row.MaterialSku || row["Material SKU"] || row.material_sku);
    const variantSku = normalizeSku(row.VariantSKU || row.VariantSku || row["Variant SKU"] || row.variant_sku);
    if (!productSku || !materialSku) continue;

    let productId = prodIdBySku.get(productSku) || `sku:${productSku}`;
    let materialId = matIdBySku.get(materialSku) || `sku:${materialSku}`;
    let variantId = variantSku ? varIdBySku.get(variantSku) || `sku:${variantSku}` : null;

    bomLines.push({
      id: crypto.randomUUID(),
      productId,
      materialId,
      variantId,
      qty: num(row.Qty ?? row.Quantity ?? row.qty, 1),
      wastePct: num(row.WastePct ?? row.Waste ?? row.wastePct),
      notes: str(row.Notes || row.notes),
      sortOrder: num(row.SortOrder ?? row.Order ?? row.sortOrder),
      createdAt: now,
      updatedAt: now,
      _productSku: productSku,
      _materialSku: materialSku,
      _variantSku: variantSku || "",
    });
  }

  return { materials, products, variants, bomLines, matIdBySku, prodIdBySku, varIdBySku };
}

export async function importExcelBuffer(buffer, mode = "merge") {
  const parsed = parseExcelBuffer(buffer);
  const [existingMats, existingProds, existingVars] = await Promise.all([
    listMaterials(),
    listProducts(),
    listVariants(),
  ]);
  const matBySku = new Map(existingMats.map((m) => [normalizeSku(m.sku), m]));
  const prodBySku = new Map(existingProds.map((p) => [normalizeSku(p.sku), p]));
  const varBySku = new Map(existingVars.map((v) => [normalizeSku(v.sku), v]));

  for (const m of parsed.materials) matBySku.set(normalizeSku(m.sku), m);
  for (const p of parsed.products) prodBySku.set(normalizeSku(p.sku), p);
  for (const v of parsed.variants) varBySku.set(normalizeSku(v.sku), v);

  for (const line of parsed.bomLines) {
    const mSku = line._materialSku;
    if (mSku && String(line.materialId).startsWith("sku:")) {
      const local = matBySku.get(mSku);
      if (!local && !parsed.materials.find((m) => normalizeSku(m.sku) === mSku)) {
        throw new Error(`BOM references unknown material SKU: ${mSku}`);
      }
    }
    const pSku = line._productSku;
    if (pSku && String(line.productId).startsWith("sku:") && !prodBySku.get(pSku)) {
      throw new Error(`BOM references unknown product SKU: ${pSku}`);
    }
  }

  const resolvedVariants = parsed.variants.map((v) => {
    const { _productSku, ...rest } = v;
    const product = prodBySku.get(_productSku);
    return {
      ...rest,
      productId: product?.id || v.productId,
      _productSku,
    };
  });

  const resolvedBom = parsed.bomLines.map((line) => {
    const product = prodBySku.get(line._productSku);
    const material = matBySku.get(line._materialSku);
    const variant = line._variantSku ? varBySku.get(line._variantSku) : null;
    const { _productSku, _materialSku, _variantSku, ...rest } = line;
    return {
      ...rest,
      productId: product?.id || line.productId,
      materialId: material?.id || line.materialId,
      variantId: _variantSku ? variant?.id || line.variantId : null,
    };
  });

  if (mode === "replace") {
    const matMap = new Map(parsed.materials.map((m) => [normalizeSku(m.sku), m.id]));
    const prodMap = new Map(parsed.products.map((p) => [normalizeSku(p.sku), p.id]));
    const varMap = new Map(parsed.variants.map((v) => [normalizeSku(v.sku), v.id]));
    for (const v of resolvedVariants) {
      if (v._productSku) v.productId = prodMap.get(v._productSku) || v.productId;
    }
    for (const line of resolvedBom) {
      const original = parsed.bomLines.find((b) => b.id === line.id);
      if (original?._productSku) line.productId = prodMap.get(original._productSku) || line.productId;
      if (original?._materialSku) line.materialId = matMap.get(original._materialSku) || line.materialId;
      if (original?._variantSku) line.variantId = varMap.get(original._variantSku) || null;
    }
  }

  const cleanVariants = resolvedVariants.map(({ _productSku, ...rest }) => rest);

  return importSnapshot(
    {
      materials: parsed.materials,
      products: parsed.products,
      variants: cleanVariants,
      bomLines: resolvedBom,
    },
    mode
  );
}
