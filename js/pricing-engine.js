/**
 * Dynamic Pricing Engine — base models, dimension matrices (bands + per-unit),
 * board materials, finishes, hardware brands. Real-time configurator formula:
 * Final = Base + Depth + Height + Width + Material + Finish + Hardware
 */

import { getBizSetting, setBizSetting } from "./biz-db.js";
import { toMm, convertDim } from "./units.js";

const PRICING_KEY = "pricingRules_v2";
const LEGACY_KEY = "pricingRules_v1";

/** @typedef {ReturnType<typeof defaultPricingRules>} PricingRules */

export function defaultPricingRules() {
  return {
    currency: "INR",
    /** Admin matrices are authored in this unit (default inches for shop floor) */
    unit: "in",
    /** Fallback when no base model selected (legacy Design Studio) */
    basePrice: 8500,

    baseModels: [
      {
        id: "wardrobe_2",
        label: "2-Door Wardrobe",
        basePrice: 6500,
        doors: 2,
        defaultW: 36,
        defaultH: 84,
        defaultD: 18,
        unit: "in",
      },
      {
        id: "wardrobe_3",
        label: "3-Door Wardrobe",
        basePrice: 8500,
        doors: 3,
        defaultW: 54,
        defaultH: 84,
        defaultD: 18,
        unit: "in",
      },
      {
        id: "wardrobe_4",
        label: "4-Door Wardrobe",
        basePrice: 11000,
        doors: 4,
        defaultW: 72,
        defaultH: 84,
        defaultD: 18,
        unit: "in",
      },
      {
        id: "kitchen_tall",
        label: "Kitchen Tall Unit",
        basePrice: 7200,
        doors: 2,
        defaultW: 24,
        defaultH: 84,
        defaultD: 22,
        unit: "in",
      },
      {
        id: "tv_unit",
        label: "TV Unit Base",
        basePrice: 5500,
        doors: 2,
        defaultW: 48,
        defaultH: 24,
        defaultD: 16,
        unit: "in",
      },
    ],

    /** Bracket rules (values in `unit`) */
    heightBands: [
      { min: 0, max: 70, add: 0, label: 'Up to 70"' },
      { min: 70, max: 80, add: 0, label: '70"–80" base' },
      { min: 80, max: 84, add: 1000, label: '80"–84" +₹1,000' },
      { min: 84, max: 99999, add: 2000, label: 'Above 84"' },
    ],
    widthBands: [
      { min: 0, max: 36, add: 0, label: '≤36"' },
      { min: 36, max: 48, add: 800, label: '36"–48"' },
      { min: 48, max: 60, add: 1500, label: '48"–60"' },
      { min: 60, max: 99999, add: 2800, label: '>60"' },
    ],
    depthBands: [
      { min: 0, max: 16, add: 0, label: '≤16"' },
      { min: 16, max: 18, add: 0, label: '16"–18"' },
      { min: 18, max: 20, add: 1500, label: '18" (example +₹1,500)' },
      { min: 20, max: 24, add: 2200, label: '20"–24"' },
      { min: 24, max: 99999, add: 3200, label: '>24"' },
    ],

    /** ₹ per unit increase over standard size (in `unit`) */
    depthPerUnit: { enabled: true, standard: 18, rate: 150, label: "Depth per inch over 18\"" },
    heightPerUnit: { enabled: true, standard: 80, rate: 80, label: "Height per inch over 80\"" },
    widthPerUnit: { enabled: true, standard: 36, rate: 100, label: "Width per inch over 36\"" },

    materials: [
      { id: "pb17", label: "17 mm Particle Board", add: 0, perSqFt: 42 },
      { id: "ply18", label: "18 mm Plywood", add: 2500, perSqFt: 95 },
      { id: "mw17", label: "17 mm Multiwood", add: 1800, perSqFt: 72 },
    ],

    finishes: [
      { id: "matte", label: "Matte laminate", add: 0 },
      { id: "glossy", label: "Glossy laminate", add: 2500 },
      { id: "uv", label: "UV finish", add: 4500 },
      { id: "thick_lam", label: "Thick laminate", add: 3200 },
      { id: "walnut", label: "Walnut wood", add: 5000 },
      { id: "oak", label: "Oak", add: 3500 },
      { id: "white", label: "White laminate", add: 800 },
      { id: "grey", label: "Grey laminate", add: 800 },
      { id: "teak", label: "Teak", add: 4200 },
    ],

    hardwareBrands: [
      {
        id: "hettich",
        label: "Hettich",
        hingeEach: 145,
        channelEach: 520,
        handleEach: 320,
        softCloseAdd: 750,
      },
      {
        id: "ebco",
        label: "Ebco",
        hingeEach: 95,
        channelEach: 380,
        handleEach: 220,
        softCloseAdd: 480,
      },
      {
        id: "godrej",
        label: "Godrej",
        hingeEach: 110,
        channelEach: 420,
        handleEach: 260,
        softCloseAdd: 550,
      },
      {
        id: "hafele",
        label: "Häfele",
        hingeEach: 160,
        channelEach: 580,
        handleEach: 350,
        softCloseAdd: 820,
      },
    ],

    /** Legacy Design Studio fields (still used when brand not selected) */
    handles: [
      { id: "profile", label: "Profile G", add: 180 },
      { id: "knob", label: "Knob", add: 120 },
      { id: "bar", label: "Bar handle", add: 220 },
      { id: "push", label: "Push-to-open", add: 350 },
      { id: "recessed", label: "Recessed", add: 260 },
    ],
    hinges: [
      { id: "overlay", label: "Overlay", add: 45 },
      { id: "inset", label: "Inset", add: 55 },
      { id: "softclose", label: "Soft-close hinge", add: 95 },
    ],
    softCloseAdd: 400,
    drawerSystems: [
      { id: "standard", label: "Standard runner", add: 350 },
      { id: "softclose", label: "Soft-close drawer", add: 850 },
      { id: "tandem", label: "Tandem box", add: 1400 },
    ],
  };
}

function migrateLegacy(saved) {
  const base = defaultPricingRules();
  if (!saved || typeof saved !== "object") return base;
  // If already v2-shaped
  if (Array.isArray(saved.baseModels) && Array.isArray(saved.materials)) {
    return {
      ...base,
      ...saved,
      baseModels: saved.baseModels?.length ? saved.baseModels : base.baseModels,
      materials: saved.materials?.length ? saved.materials : base.materials,
      hardwareBrands: saved.hardwareBrands?.length ? saved.hardwareBrands : base.hardwareBrands,
    };
  }
  // Legacy v1 (often mm bands)
  return {
    ...base,
    ...saved,
    unit: saved.unit || base.unit,
    basePrice: saved.basePrice ?? base.basePrice,
    heightBands: saved.heightBands || base.heightBands,
    widthBands: saved.widthBands || base.widthBands,
    depthBands: saved.depthBands || base.depthBands,
    finishes: saved.finishes || base.finishes,
    handles: saved.handles || base.handles,
    hinges: saved.hinges || base.hinges,
    softCloseAdd: saved.softCloseAdd ?? base.softCloseAdd,
    drawerSystems: saved.drawerSystems || base.drawerSystems,
  };
}

export async function getPricingRules() {
  let saved = await getBizSetting(PRICING_KEY, null);
  if (!saved) saved = await getBizSetting(LEGACY_KEY, null);
  return migrateLegacy(saved);
}

export async function savePricingRules(rules) {
  const merged = migrateLegacy(rules);
  await setBizSetting(PRICING_KEY, merged);
  return merged;
}

function bandAdd(bands, value) {
  const v = Number(value) || 0;
  const hit = (bands || []).find((b) => v >= Number(b.min) && v < Number(b.max));
  return hit ? Number(hit.add) || 0 : 0;
}

function findRow(list, id) {
  return (list || []).find((x) => x.id === id) || null;
}

function findAdd(list, id) {
  const row = findRow(list, id);
  return row ? Number(row.add) || 0 : 0;
}

/** Convert input dims into rules.unit for band/per-unit lookup */
export function toRuleUnit(value, inputUnit, ruleUnit) {
  return convertDim(value, inputUnit || "mm", ruleUnit || "mm");
}

function perUnitAdd(cfg, valueInRuleUnit) {
  if (!cfg?.enabled) return 0;
  const over = Math.max(0, Number(valueInRuleUnit) - Number(cfg.standard || 0));
  if (over <= 0) return 0;
  return Math.round(over * (Number(cfg.rate) || 0));
}

/** Face area in sq ft from W×H in any unit */
function faceSqFt(width, height, unit) {
  const wIn = convertDim(width, unit, "in");
  const hIn = convertDim(height, unit, "in");
  return (wIn * hIn) / 144;
}

/**
 * Primary configurator calculator.
 * Final = Base + Depth + Height + Width + Material + Finish + Hardware
 *
 * @param {object} input
 * @param {PricingRules} [rules]
 */
export function calculateFurniturePrice(input, rules) {
  const r = rules || defaultPricingRules();
  const unit = input.unit || "mm";
  const ruleUnit = r.unit || "in";

  const H = toRuleUnit(input.height, unit, ruleUnit);
  const W = toRuleUnit(input.width, unit, ruleUnit);
  const D = toRuleUnit(input.depth, unit, ruleUnit);

  const breakdown = [];
  let total = 0;

  const model = input.baseModelId ? findRow(r.baseModels, input.baseModelId) : null;
  const base = model ? Number(model.basePrice) || 0 : Number(r.basePrice) || 0;
  total += base;
  breakdown.push({
    label: model ? `Base model (${model.label})` : "Base price",
    amount: base,
    group: "base",
  });

  // Dimension: brackets + optional per-unit over standard
  const depthBracket = bandAdd(r.depthBands, D);
  const depthOver = perUnitAdd(r.depthPerUnit, D);
  const depthAdd = depthBracket + depthOver;
  if (depthAdd) {
    total += depthAdd;
    breakdown.push({ label: "Depth upgrade", amount: depthAdd, group: "dimension" });
  }

  const heightBracket = bandAdd(r.heightBands, H);
  const heightOver = perUnitAdd(r.heightPerUnit, H);
  const heightAdd = heightBracket + heightOver;
  if (heightAdd) {
    total += heightAdd;
    breakdown.push({ label: "Height upgrade", amount: heightAdd, group: "dimension" });
  }

  const widthBracket = bandAdd(r.widthBands, W);
  const widthOver = perUnitAdd(r.widthPerUnit, W);
  const widthAdd = widthBracket + widthOver;
  if (widthAdd) {
    total += widthAdd;
    breakdown.push({ label: "Width upgrade", amount: widthAdd, group: "dimension" });
  }

  // Material / board
  const material = findRow(r.materials, input.materialId);
  if (material) {
    let matCost = Number(material.add) || 0;
    const sqft = faceSqFt(input.width, input.height, unit);
    const per = Number(material.perSqFt) || 0;
    if (per) matCost += Math.round(sqft * per);
    if (matCost) {
      total += matCost;
      breakdown.push({
        label: `Material (${material.label})`,
        amount: matCost,
        group: "material",
      });
    }
  }

  // Finish / lamination
  const finishId = input.finishId || input.finish || "matte";
  const finish = findRow(r.finishes, finishId);
  const fAdd = finish ? Number(finish.add) || 0 : findAdd(r.finishes, finishId);
  if (fAdd) {
    total += fAdd;
    breakdown.push({
      label: `Finish (${finish?.label || finishId})`,
      amount: fAdd,
      group: "finish",
    });
  }

  // Hardware — brand matrix preferred
  const doors = Math.max(0, Number(input.doors) ?? Number(model?.doors) ?? 0);
  const drawerCount = Math.max(0, Number(input.drawerCount) || 0);
  const brand = findRow(r.hardwareBrands, input.hardwareBrandId);
  let hardwareCost = 0;

  if (brand) {
    const hingeQty = doors * 2;
    const handleQty = doors + drawerCount;
    const channelQty = drawerCount * 2;
    hardwareCost += (Number(brand.hingeEach) || 0) * hingeQty;
    hardwareCost += (Number(brand.handleEach) || 0) * handleQty;
    hardwareCost += (Number(brand.channelEach) || 0) * channelQty;
    if (input.softClose) hardwareCost += Number(brand.softCloseAdd) || 0;
    if (hardwareCost) {
      total += hardwareCost;
      breakdown.push({
        label: `Hardware (${brand.label})`,
        amount: hardwareCost,
        group: "hardware",
      });
    }
  } else {
    const handleId = input.handleType || "profile";
    const hingeId = input.hingeType || "overlay";
    const handleEach = findAdd(r.handles, handleId);
    const hingeEach = findAdd(r.hinges, hingeId);
    const handleQty = doors + drawerCount;
    const hingeQty = doors * 2;
    if (handleEach && handleQty) {
      const amt = handleEach * handleQty;
      total += amt;
      hardwareCost += amt;
      breakdown.push({ label: `Handles ×${handleQty}`, amount: amt, group: "hardware" });
    }
    if (hingeEach && hingeQty) {
      const amt = hingeEach * hingeQty;
      total += amt;
      hardwareCost += amt;
      breakdown.push({ label: `Hinges ×${hingeQty}`, amount: amt, group: "hardware" });
    }
    if (input.softClose) {
      const sc = Number(r.softCloseAdd) || 0;
      total += sc;
      hardwareCost += sc;
      breakdown.push({ label: "Soft-close package", amount: sc, group: "hardware" });
    }
    const drawerSys = input.drawerSystem || "standard";
    const drawerEach = findAdd(r.drawerSystems, drawerSys);
    if (drawerCount && drawerEach) {
      const amt = drawerEach * drawerCount;
      total += amt;
      hardwareCost += amt;
      breakdown.push({ label: `Drawer system ×${drawerCount}`, amount: amt, group: "hardware" });
    }
  }

  const libraryAddons = Array.isArray(input.libraryAddons) ? input.libraryAddons : [];
  for (const a of libraryAddons) {
    const amt = Number(a.amount) || 0;
    if (!amt) continue;
    total += amt;
    breakdown.push({ label: a.label || "Library material", amount: amt, group: "material" });
  }

  const discountPct = Number(input.discountPct) || 0;
  if (discountPct > 0) {
    const disc = Math.round(total * (discountPct / 100));
    total -= disc;
    breakdown.push({ label: `Dealer discount ${discountPct}%`, amount: -disc, group: "discount" });
  }

  return {
    total: Math.max(0, Math.round(total)),
    breakdown,
    currency: r.currency || "INR",
    groups: {
      base,
      dimension: depthAdd + heightAdd + widthAdd,
      material: breakdown.filter((b) => b.group === "material").reduce((s, b) => s + b.amount, 0),
      finish: fAdd,
      hardware: hardwareCost,
    },
  };
}

export function formatInr(n) {
  return `₹${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

export function getBaseModel(rules, id) {
  return findRow(rules?.baseModels, id);
}

/** Apply model defaults into display unit */
export function modelDefaultsInUnit(model, displayUnit) {
  if (!model) return null;
  const from = model.unit || "in";
  const to = displayUnit || from;
  return {
    width: convertDim(model.defaultW, from, to),
    height: convertDim(model.defaultH, from, to),
    depth: convertDim(model.defaultD, from, to),
    doors: model.doors,
    unit: to,
  };
}

export { toMm };
