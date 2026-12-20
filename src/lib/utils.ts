export function cn(...classes: (string | undefined | null | false)[]): string {
  return classes.filter(Boolean).join(" ");
}

export function getReadableErrorMessage(
  err: unknown,
  fallback = "Terjadi kesalahan. Silakan coba lagi."
): string {
  if (!err) return fallback;
  if (typeof err === "string") return err;
  if (typeof err === "object" && "message" in err && typeof err.message === "string") {
    const msg = err.message;
    if (msg.includes("Invalid login credentials")) {
      return "Email atau kata sandi tidak sesuai.";
    }
    if (msg.includes("User already registered")) {
      return "Email ini sudah terdaftar. Silakan masuk.";
    }
    if (msg.includes("duplicate key") && msg.includes("idx_customers_tenant_phone")) {
      return "Nomor WhatsApp ini sudah terdaftar di pelanggan lain.";
    }
    if (msg.includes("duplicate key") && msg.includes("idx_products_tenant_sku")) {
      return "Kode SKU ini sudah dipakai oleh produk lain.";
    }
    if (msg.includes("duplicate key") && msg.includes("idx_products_tenant_barcode")) {
      return "Kode barcode ini sudah dipakai oleh produk lain di usaha Anda.";
    }
    if (msg.includes("column") && msg.includes("barcode") && msg.includes("products")) {
      return "Kolom barcode belum tersedia di database. Jalankan migrasi 0022_product_barcodes.sql di Supabase SQL Editor terlebih dahulu.";
    }
    if (msg.includes("duplicate key") && msg.includes("categories")) {
      return "Nama kategori tersebut sudah ada.";
    }
    if (msg.includes("onboarding_completed")) {
      return "Kolom onboarding belum tersedia. Jalankan migrasi 0016_tenant_onboarding_completed.sql di Supabase SQL Editor terlebih dahulu.";
    }
    if (msg.includes("admin_delete_tenant")) {
      return "Fungsi hapus usaha belum tersedia di database. Jalankan migrasi 0017_superadmin_delete_tenant.sql di Supabase SQL Editor terlebih dahulu.";
    }
    if (
      msg.includes("submit_subscription_payment") ||
      msg.includes("subscription_payments") ||
      msg.includes("admin_review_subscription_payment")
    ) {
      return "Fitur konfirmasi pembayaran belum aktif di database. Jalankan migrasi 0019_subscription_payments.sql di Supabase SQL Editor terlebih dahulu.";
    }
    if (
      msg.includes("payment_qris_url") ||
      msg.includes("payment_account_number") ||
      msg.includes("storefront_enabled") ||
      msg.includes("online_orders") ||
      msg.includes("create_public_order") ||
      msg.includes("get_public_storefront")
    ) {
      return "Fitur QRIS/rekening usaha & link menu online belum aktif di database. Jalankan migrasi 0021_tenant_payment_and_storefront.sql di Supabase SQL Editor terlebih dahulu.";
    }
    return msg;
  }
  return fallback;
}

export function getAppBaseUrl(): string {
  if (typeof window !== "undefined") {
    return window.location.origin;
  }
  return (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(
    /\/+$/,
    ""
  );
}

/**
 * Menghasilkan kode barcode internal EAN-13 valid (prefix 200 + 9 digit acak + check digit)
 * untuk produk buatan sendiri / tanpa barcode pabrik.
 */
export function generateInternalBarcode(): string {
  const randomDigits = Array.from({ length: 9 }, () =>
    Math.floor(Math.random() * 10)
  ).join("");
  const base12 = `200${randomDigits}`;
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const digit = Number(base12[i]);
    sum += i % 2 === 0 ? digit : digit * 3;
  }
  const checkDigit = (10 - (sum % 10)) % 10;
  return `${base12}${checkDigit}`;
}
