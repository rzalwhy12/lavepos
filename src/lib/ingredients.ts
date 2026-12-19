import type { BaseUnit, PurchaseUnit } from "@/types/database";

export const PURCHASE_UNITS: { value: PurchaseUnit; label: string; baseUnit: BaseUnit }[] = [
  { value: "kg", label: "kg", baseUnit: "g" },
  { value: "g", label: "g", baseUnit: "g" },
  { value: "liter", label: "liter", baseUnit: "ml" },
  { value: "ml", label: "ml", baseUnit: "ml" },
  { value: "pcs", label: "pcs", baseUnit: "pcs" },
];

export function convertToBaseUnit(
  purchaseQty: number,
  purchaseUnit: PurchaseUnit
): { baseUnit: BaseUnit; baseQty: number } {
  const qty = Math.max(0, Number(purchaseQty) || 0);
  switch (purchaseUnit) {
    case "kg":
      return { baseUnit: "g", baseQty: qty * 1000 };
    case "g":
      return { baseUnit: "g", baseQty: qty };
    case "liter":
      return { baseUnit: "ml", baseQty: qty * 1000 };
    case "ml":
      return { baseUnit: "ml", baseQty: qty };
    case "pcs":
    default:
      return { baseUnit: "pcs", baseQty: qty };
  }
}

export function previewWeightedAverageCost(params: {
  existingQty: number;
  existingUnitCost: number;
  addedBaseQty: number;
  totalPrice: number;
}): { newQty: number; newUnitCost: number; incomingUnitCost: number } {
  const oldQty = Math.max(0, Number(params.existingQty) || 0);
  const oldCost = Math.max(0, Number(params.existingUnitCost) || 0);
  const addQty = Math.max(0, Number(params.addedBaseQty) || 0);
  const price = Math.max(0, Number(params.totalPrice) || 0);

  const incomingUnitCost = addQty > 0 ? price / addQty : 0;
  const newQty = oldQty + addQty;
  const newUnitCost =
    newQty > 0 ? (oldQty * oldCost + price) / newQty : 0;

  return { newQty, newUnitCost, incomingUnitCost };
}

export function formatBaseQty(qty: number, unit: BaseUnit): string {
  const num = Number(qty || 0);
  const formatted = new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 2,
  }).format(num);

  if (unit === "g" && num >= 1000) {
    const kg = new Intl.NumberFormat("id-ID", {
      maximumFractionDigits: 2,
    }).format(num / 1000);
    return `${formatted} g (${kg} kg)`;
  }
  if (unit === "ml" && num >= 1000) {
    const l = new Intl.NumberFormat("id-ID", {
      maximumFractionDigits: 2,
    }).format(num / 1000);
    return `${formatted} ml (${l} L)`;
  }
  return `${formatted} ${unit}`;
}

export function formatUnitCost(unitCost: number, baseUnit: BaseUnit): string {
  const num = Number(unitCost || 0);
  const formatted = new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: num > 0 && num < 10 ? 2 : 0,
    maximumFractionDigits: num > 0 && num < 100 ? 2 : 0,
  }).format(num);
  return `Rp ${formatted} / ${baseUnit}`;
}
