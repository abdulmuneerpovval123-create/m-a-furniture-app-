/**
 * Master Dynamic Pricing Engine — dimension bands, finishes, hardware add-ons.
 */

import { getBizSetting, setBizSetting } from "./biz-db.js";

const PRICING_KEY = "pricingRules_v1";

/** @typedef {{
 *  basePrice: number,
 *  currency: string,
 *  unit: 'mm'|'in',
 *  heightBands: Array<{min:number,max:number,add:number,label?:string}>,
 *  widthBands: Array<{min:number,max:number,add:number,label?:string}>,
 *  depthBands: Array<{min:number,max:number,add:number,label?:string}>,
 *  finishes: Array<{id:string,label:string,add:number}>,
 *  handles: Array<{id:string,label:string,add:number}>,
 *  hinges: Array<{id:string,label:string,add:number}>,
 *  softCloseAdd: number,
 *  drawerSystems: Array<{id:string,label:string,add:number}>,
 * }} PricingRules */

/** Default rules (mm). Height 70–80" ≈ 1778–2032 mm base band examples included as inches converted. */
export function defaultPricingRules() {
  return {
    basePrice: 45000,
    currency: "INR",
    unit: "mm",
    heightBands: [
      { min: 0, max: 1778, add: 0, label: 'Up to 70"' },
      { min: 1778, max: 2032, add: 0, label: '70"–80" base' },
      { min: 2032, max: 2134, add: 800, label: '80"–84" +₹800' },
      { min: 2134, max: 99999, add: 1600, label: 'Above 84"' },
    ],
    widthBands: [
      { min: 0, max: 600, add: 0, label: "≤600" },
      { min: 600, max: 900, add: 1200, label: "600–900" },
      { min: 900, max: 1200, add: 2500, label: "900–1200" },
      { min: 1200, max: 99999, add: 4000, label: ">1200" },
    ],
    depthBands: [
      { min: 0, max: 400, add: 0, label: "≤400" },
      { min: 400, max: 457, add: 600, label: '≈18"' },
      { min: 457, max: 600, add: 1200, label: "457–600" },
      { min: 600, max: 99999, add: 2000, label: ">600" },
    ],
    finishes: [
      { id: "matte", label: "Matte laminate", add: 0 },
      { id: "glossy", label: "Glossy", add: 2500 },
      { id: "uv", label: "UV finish", add: 4500 },
      { id: "thick_lam", label: "Thick laminate", add: 3200 },
      { id: "walnut", label: "Walnut wood", add: 5000 },
      { id: "oak", label: "Oak", add: 3500 },
      { id: "white", label: "White laminate", add: 800 },
      { id: "grey", label: "Grey laminate", add: 800 },
      { id: "teak", label: "Teak", add: 4200 },
    ],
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

export async function getPricingRules() {
  const saved = await getBizSetting(PRICING_KEY, null);
  if (!saved || typeof saved !== "object") return defaultPricingRules();
  return { ...defaultPricingRules(), ...saved };
}

export async function savePricingRules(rules) {
  const merged = { ...defaultPricingRules(), ...rules };
  await setBizSetting(PRICING_KEY, merged);
  return merged;
}

function bandAdd(bands, value) {
  const v = Number(value) || 0;
  const hit = (bands || []).find((b) => v >= Number(b.min) && v < Number(b.max));
  return hit ? Number(hit.add) || 0 : 0;
}

function findAdd(list, id) {
  const row = (list || []).find((x) => x.id === id);
  return row ? Number(row.add) || 0 : 0;
}

/**
 * Convert inches → mm when rules.unit is mm and inputUnit is in.
 */
export function toRuleUnit(value, inputUnit, ruleUnit) {
  const v = Number(value) || 0;
  if (inputUnit === ruleUnit) return v;
  if (inputUnit === "in" && ruleUnit === "mm") return v * 25.4;
  if (inputUnit === "mm" && ruleUnit === "in") return v / 25.4;
  if (inputUnit === "cm" && ruleUnit === "mm") return v * 10;
  return v;
}

/**
 * @param {object} input
 * @param {PricingRules} [rules]
 * @returns {{ total: number, breakdown: Array<{label:string,amount:number}>, currency: string }}
 */
export function calculateFurniturePrice(input, rules) {
  const r = rules || defaultPricingRules();
  const unit = input.unit || "mm";
  const H = toRuleUnit(input.height, unit, r.unit);
  const W = toRuleUnit(input.width, unit, r.unit);
  const D = toRuleUnit(input.depth, unit, r.unit);

  const breakdown = [];
  let total = Number(r.basePrice) || 0;
  breakdown.push({ label: "Base price", amount: total });

  const hAdd = bandAdd(r.heightBands, H);
  if (hAdd) {
    total += hAdd;
    breakdown.push({ label: "Height range", amount: hAdd });
  }
  const wAdd = bandAdd(r.widthBands, W);
  if (wAdd) {
    total += wAdd;
    breakdown.push({ label: "Width range", amount: wAdd });
  }
  const dAdd = bandAdd(r.depthBands, D);
  if (dAdd) {
    total += dAdd;
    breakdown.push({ label: "Depth range", amount: dAdd });
  }

  const finishId = input.finishId || input.finish || "matte";
  const fAdd = findAdd(r.finishes, finishId);
  if (fAdd) {
    total += fAdd;
    breakdown.push({ label: `Finish (${finishId})`, amount: fAdd });
  }

  const doors = Math.max(0, Number(input.doors) || 0);
  const handleId = input.handleType || "profile";
  const hingeId = input.hingeType || "overlay";
  const handleEach = findAdd(r.handles, handleId);
  const hingeEach = findAdd(r.hinges, hingeId);
  const handleQty = doors + Math.max(0, Number(input.drawerCount) || 0);
  const hingeQty = doors * 2;
  if (handleEach && handleQty) {
    const amt = handleEach * handleQty;
    total += amt;
    breakdown.push({ label: `Handles ×${handleQty}`, amount: amt });
  }
  if (hingeEach && hingeQty) {
    const amt = hingeEach * hingeQty;
    total += amt;
    breakdown.push({ label: `Hinges ×${hingeQty}`, amount: amt });
  }

  if (input.softClose) {
    total += Number(r.softCloseAdd) || 0;
    breakdown.push({ label: "Soft-close package", amount: Number(r.softCloseAdd) || 0 });
  }

  const drawerCount = Math.max(0, Number(input.drawerCount) || 0);
  const drawerSys = input.drawerSystem || "standard";
  const drawerEach = findAdd(r.drawerSystems, drawerSys);
  if (drawerCount && drawerEach) {
    const amt = drawerEach * drawerCount;
    total += amt;
    breakdown.push({ label: `Drawer system ×${drawerCount}`, amount: amt });
  }

  const libraryAddons = Array.isArray(input.libraryAddons) ? input.libraryAddons : [];
  for (const a of libraryAddons) {
    const amt = Number(a.amount) || 0;
    if (!amt) continue;
    total += amt;
    breakdown.push({ label: a.label || "Library material", amount: amt });
  }

  const discountPct = Number(input.discountPct) || 0;
  if (discountPct > 0) {
    const disc = Math.round(total * (discountPct / 100));
    total -= disc;
    breakdown.push({ label: `Dealer discount ${discountPct}%`, amount: -disc });
  }

  return {
    total: Math.max(0, Math.round(total)),
    breakdown,
    currency: r.currency || "INR",
  };
}

export function formatInr(n) {
  return `₹${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}
