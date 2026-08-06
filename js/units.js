/**
 * Dimension unit conversion — inches, millimeters, centimeters.
 * Canonical storage for pricing math is millimeters unless a rules.unit overrides.
 */

export const UNITS = [
  { id: "in", label: "Inches (\")", short: '"' },
  { id: "mm", label: "Millimeters (mm)", short: "mm" },
  { id: "cm", label: "Centimeters (cm)", short: "cm" },
];

/** Convert any supported unit → millimeters */
export function toMm(value, fromUnit) {
  const v = Number(value) || 0;
  if (fromUnit === "mm") return v;
  if (fromUnit === "cm") return v * 10;
  if (fromUnit === "in") return v * 25.4;
  return v;
}

/** Convert millimeters → target unit */
export function fromMm(mm, toUnit) {
  const v = Number(mm) || 0;
  if (toUnit === "mm") return v;
  if (toUnit === "cm") return v / 10;
  if (toUnit === "in") return v / 25.4;
  return v;
}

/** Convert between any two units without losing precision (via mm) */
export function convertDim(value, fromUnit, toUnit) {
  if (fromUnit === toUnit) return Number(value) || 0;
  return fromMm(toMm(value, fromUnit), toUnit);
}

/** Round for display by unit */
export function roundForUnit(value, unit) {
  const v = Number(value) || 0;
  if (unit === "mm") return Math.round(v * 10) / 10;
  if (unit === "cm") return Math.round(v * 100) / 100;
  return Math.round(v * 1000) / 1000;
}

export function formatDim(value, unit) {
  const u = UNITS.find((x) => x.id === unit);
  return `${roundForUnit(value, unit)} ${u?.short || unit}`;
}

/**
 * Convert a full dimensions object when the user switches units.
 * @returns {{ width:number, height:number, depth:number, unit:string }}
 */
export function convertDimensions(dims, toUnit) {
  const from = dims.unit || "mm";
  const to = toUnit || from;
  return {
    width: roundForUnit(convertDim(dims.width, from, to), to),
    height: roundForUnit(convertDim(dims.height, from, to), to),
    depth: roundForUnit(convertDim(dims.depth, from, to), to),
    unit: to,
  };
}

/**
 * Convert component positions when unit changes (yFromBottom, xFromLeft, sizes).
 */
export function convertComponents(components, fromUnit, toUnit) {
  if (fromUnit === toUnit) return components;
  return (components || []).map((c) => {
    const next = { ...c };
    for (const key of ["yFromBottom", "xFromLeft", "thickness", "height", "width", "depth"]) {
      if (next[key] != null && Number.isFinite(Number(next[key]))) {
        next[key] = roundForUnit(convertDim(next[key], fromUnit, toUnit), toUnit);
      }
    }
    return next;
  });
}
