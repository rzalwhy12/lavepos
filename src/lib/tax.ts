import type { DiscountType, TaxMode } from "@/types/database";

export interface TaxCalculationInput {
  subtotal: number;
  discountType: DiscountType | null;
  discountValue: number;
  taxEnabled: boolean;
  taxRate: number;
  taxMode: TaxMode;
}

export interface TaxCalculationResult {
  subtotal: number;
  discountAmount: number;
  netSubtotal: number;
  taxAmount: number;
  totalAmount: number;
}

/**
 * Kalkulasi preview di sisi client yang identik dengan logika PostgreSQL RPC
 * `create_pos_transaction`. Nilai final tetap selalu dihitung ulang di server.
 */
export function calculateCheckoutTotals(
  input: TaxCalculationInput
): TaxCalculationResult {
  const subtotal = Math.max(0, Math.round(input.subtotal || 0));
  const rawDiscVal = Math.max(0, Number(input.discountValue || 0));

  let discountAmount = 0;
  if (input.discountType === "percent") {
    const pct = Math.min(100, rawDiscVal);
    discountAmount = Math.round((subtotal * pct) / 100);
  } else if (input.discountType === "amount") {
    discountAmount = Math.min(subtotal, Math.round(rawDiscVal));
  }

  const netSubtotal = Math.max(0, subtotal - discountAmount);
  const taxRate = Math.max(0, Math.min(100, Number(input.taxRate || 0)));

  let taxAmount = 0;
  let totalAmount = netSubtotal;

  if (input.taxEnabled && taxRate > 0) {
    if (input.taxMode === "inclusive") {
      totalAmount = netSubtotal;
      taxAmount = Math.round(netSubtotal - netSubtotal / (1 + taxRate / 100));
    } else {
      taxAmount = Math.round((netSubtotal * taxRate) / 100);
      totalAmount = netSubtotal + taxAmount;
    }
  }

  return {
    subtotal,
    discountAmount,
    netSubtotal,
    taxAmount,
    totalAmount,
  };
}
