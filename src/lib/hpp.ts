import type { HppIngredient, HppUnit } from "@/types/database";

export const HPP_UNITS: { value: HppUnit; label: string; group: "weight" | "volume" | "count" }[] = [
  { value: "gr", label: "gr", group: "weight" },
  { value: "kg", label: "kg", group: "weight" },
  { value: "ml", label: "ml", group: "volume" },
  { value: "liter", label: "liter", group: "volume" },
  { value: "pcs", label: "pcs", group: "count" },
];

function unitMultiplierToBase(unit: HppUnit): { group: "weight" | "volume" | "count"; factor: number } {
  switch (unit) {
    case "kg":
      return { group: "weight", factor: 1000 };
    case "gr":
      return { group: "weight", factor: 1 };
    case "liter":
      return { group: "volume", factor: 1000 };
    case "ml":
      return { group: "volume", factor: 1 };
    case "pcs":
    default:
      return { group: "count", factor: 1 };
  }
}

/**
 * Menghitung biaya satu bahan baku per produk dengan konversi satuan otomatis
 * (misal: beli dalam kg, takaran dalam gr; beli dalam liter, takaran dalam ml).
 */
export function calculateIngredientCost(ing: HppIngredient): number {
  const price = Math.max(0, Number(ing.purchase_price) || 0);
  const packQty = Number(ing.pack_qty) || 0;
  const usageQty = Math.max(0, Number(ing.usage_qty) || 0);

  if (price <= 0 || packQty <= 0 || usageQty <= 0) return 0;

  const packUnit = unitMultiplierToBase(ing.pack_unit);
  const usageUnit = unitMultiplierToBase(ing.usage_unit);

  // Jika grup berbeda (mis. kg vs ml), gunakan rasio langsung tanpa konversi
  if (packUnit.group !== usageUnit.group) {
    return (price / packQty) * usageQty;
  }

  const packInBase = packQty * packUnit.factor;
  const usageInBase = usageQty * usageUnit.factor;
  if (packInBase <= 0) return 0;

  return (price / packInBase) * usageInBase;
}

export function calculateTotalRecipeHpp(ingredients: HppIngredient[]): number {
  const sum = ingredients.reduce(
    (total, ing) => total + calculateIngredientCost(ing),
    0
  );
  return Math.round(sum);
}

export function createEmptyIngredient(): HppIngredient {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: "",
    purchase_price: 0,
    pack_qty: 1000,
    pack_unit: "gr",
    usage_qty: 10,
    usage_unit: "gr",
  };
}
