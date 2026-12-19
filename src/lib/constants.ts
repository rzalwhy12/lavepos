import type { PaymentMethod } from "@/types/database";

/**
 * Nomor WhatsApp resmi Technical Support & Admin LavePOS (082327142922 -> 6282327142922)
 */
export const SUPPORT_WA_RAW = "082327142922";
export const SUPPORT_WA_DISPLAY = "0823-2714-2922";
export const SUPPORT_WA_E164 = "6282327142922";

export function buildSupportWhatsAppUrl(message?: string): string {
  const base = `https://wa.me/${SUPPORT_WA_E164}`;
  if (!message || !message.trim()) return base;
  return `${base}?text=${encodeURIComponent(message.trim())}`;
}

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: "Tunai",
  qris: "QRIS",
  transfer: "Transfer Bank",
  debit: "Kartu Debit",
};

export const PAYMENT_METHODS: { value: PaymentMethod; label: string }[] = [
  { value: "cash", label: "Tunai" },
  { value: "qris", label: "QRIS" },
  { value: "transfer", label: "Transfer" },
  { value: "debit", label: "Debit" },
];

export const EXPENSE_CATEGORIES = [
  "Bahan Baku",
  "Operasional",
  "Listrik & Air",
  "Sewa Tempat",
  "Gaji Karyawan",
  "Kemasan",
  "Internet & Pulsa",
  "Pemasaran",
  "Perawatan",
  "Lain-lain",
];

export const STOCK_OPNAME_REASONS = [
  "Stok opname rutin",
  "Barang rusak / kedaluwarsa",
  "Selisih hitung fisik",
  "Pemakaian internal / tester",
  "Retur ke supplier",
  "Koreksi input sebelumnya",
];

export const PRODUCT_COLOR_TAGS = [
  { value: "emerald", label: "Hijau Emerald", bg: "bg-emerald-50", text: "text-emerald-700", dot: "bg-emerald-500" },
  { value: "teal", label: "Teal", bg: "bg-teal-50", text: "text-teal-700", dot: "bg-teal-500" },
  { value: "amber", label: "Kuning Hangat", bg: "bg-amber-50", text: "text-amber-700", dot: "bg-amber-500" },
  { value: "sky", label: "Biru Langit", bg: "bg-sky-50", text: "text-sky-700", dot: "bg-sky-500" },
  { value: "rose", label: "Merah Muda", bg: "bg-rose-50", text: "text-rose-700", dot: "bg-rose-500" },
  { value: "slate", label: "Abu Netral", bg: "bg-slate-100", text: "text-slate-700", dot: "bg-slate-500" },
] as const;

export function getColorTagStyle(colorTag: string | null | undefined) {
  return (
    PRODUCT_COLOR_TAGS.find((c) => c.value === colorTag) ??
    PRODUCT_COLOR_TAGS[0]
  );
}

/**
 * Menghasilkan daftar tombol pecahan uang tunai cepat yang cerdas & relevan
 * berdasarkan total tagihan.
 */
export function getQuickCashSuggestions(total: number): number[] {
  if (total <= 0) return [10000, 20000, 50000, 100000];

  const candidates = new Set<number>();
  const roundUpTo = (val: number, step: number) => Math.ceil(val / step) * step;

  for (const step of [5000, 10000, 20000, 50000, 100000]) {
    const rounded = roundUpTo(total, step);
    if (rounded > total) candidates.add(rounded);
  }

  for (const note of [10000, 20000, 50000, 100000, 150000, 200000, 500000]) {
    if (note > total) candidates.add(note);
  }

  return Array.from(candidates)
    .sort((a, b) => a - b)
    .slice(0, 4);
}
