import type { PaymentMethod, ReceiptItemPayload, TaxMode } from "@/types/database";
import { formatDateTimeID, formatRupiah } from "@/lib/format";
import { PAYMENT_METHOD_LABELS } from "@/lib/constants";

/**
 * Normalisasi nomor WhatsApp Indonesia ke format internasional tanpa tanda +.
 * Contoh:
 *   "0812-3456-7890"  -> "6281234567890"
 *   "+62 812 3456 789" -> "628123456789"
 *   "6208123456789"   -> "628123456789"
 *   "81234567890"     -> "6281234567890"
 */
export function normalizeWhatsAppNumber(raw: string | null | undefined): string {
  if (!raw) return "";
  const digits = raw.replace(/\D/g, "");
  if (!digits) return "";

  if (digits.startsWith("0")) {
    return `62${digits.slice(1)}`;
  }
  if (digits.startsWith("620")) {
    return `62${digits.slice(3)}`;
  }
  if (digits.startsWith("62")) {
    return digits;
  }
  if (digits.startsWith("8")) {
    return `62${digits}`;
  }
  return digits;
}

/**
 * Format tampilan ramah baca dari nomor ternormalisasi (62812... -> +62 812-...).
 */
export function formatPhoneDisplay(raw: string | null | undefined): string {
  const norm = normalizeWhatsAppNumber(raw);
  if (!norm) return "-";
  if (norm.startsWith("62")) {
    return `+62 ${norm.slice(2)}`;
  }
  return `+${norm}`;
}

export interface ReceiptWhatsAppInput {
  businessName: string;
  businessAddress?: string | null;
  invoiceNumber: string;
  createdAt: string;
  cashierName?: string | null;
  customerName?: string | null;
  paymentMethod: PaymentMethod;
  items: ReceiptItemPayload[];
  subtotal: number;
  discountAmount: number;
  taxEnabled: boolean;
  taxName: string;
  taxRate: number;
  taxMode: TaxMode;
  taxAmount: number;
  totalAmount: number;
  cashReceived: number;
  changeAmount: number;
  receiptUrl: string;
  footer?: string | null;
}

export function formatReceiptWhatsAppText(input: ReceiptWhatsAppInput): string {
  const divider = "--------------------------------";
  const lines: string[] = [
    `*${input.businessName.toUpperCase()}*`,
  ];

  if (input.businessAddress) {
    lines.push(input.businessAddress);
  }

  lines.push(
    divider,
    `No. Nota: ${input.invoiceNumber}`,
    `Tanggal : ${formatDateTimeID(input.createdAt)}`
  );

  if (input.cashierName) {
    lines.push(`Kasir   : ${input.cashierName}`);
  }
  if (input.customerName) {
    lines.push(`Pelanggan: ${input.customerName}`);
  }

  lines.push(divider);

  for (const item of input.items) {
    lines.push(
      `${item.name}`,
      `  ${item.qty} x ${formatRupiah(item.unit_price)} = ${formatRupiah(item.line_total)}`
    );
  }

  lines.push(divider);
  lines.push(`Subtotal : ${formatRupiah(input.subtotal)}`);

  if (input.discountAmount > 0) {
    lines.push(`Diskon   : -${formatRupiah(input.discountAmount)}`);
  }

  if (input.taxEnabled && input.taxAmount > 0) {
    const modeNote = input.taxMode === "inclusive" ? " (termasuk)" : "";
    lines.push(
      `${input.taxName} ${input.taxRate}%${modeNote}: ${formatRupiah(input.taxAmount)}`
    );
  }

  lines.push(`*TOTAL   : ${formatRupiah(input.totalAmount)}*`);
  lines.push(
    `Bayar (${PAYMENT_METHOD_LABELS[input.paymentMethod]}): ${formatRupiah(input.cashReceived)}`
  );

  if (input.paymentMethod === "cash" && input.changeAmount > 0) {
    lines.push(`Kembali  : ${formatRupiah(input.changeAmount)}`);
  }

  lines.push(
    divider,
    `Lihat / cetak nota digital:`,
    input.receiptUrl,
    "",
    input.footer || "Terima kasih sudah berbelanja! Sampai jumpa kembali."
  );

  return lines.join("\n");
}

export function buildWhatsAppUrl(
  phone: string | null | undefined,
  message: string
): string {
  const normalized = normalizeWhatsAppNumber(phone);
  const encoded = encodeURIComponent(message);
  if (normalized) {
    return `https://wa.me/${normalized}?text=${encoded}`;
  }
  return `https://wa.me/?text=${encoded}`;
}
