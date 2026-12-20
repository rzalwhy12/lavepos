"use client";

import { createClient } from "@/lib/supabase/client";
import type { Category, Customer, Product, Tenant } from "@/types/database";
import {
  getTenantCatalog,
  saveTenantCatalog,
  type OfflineCatalogRecord,
} from "@/lib/offline/db";

export function buildBarcodeMap(
  products: Product[]
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const p of products) {
    if (p.barcode && p.barcode.trim()) {
      map[p.barcode.trim().toLowerCase()] = p.id;
    }
    if (p.sku && p.sku.trim()) {
      const key = p.sku.trim().toLowerCase();
      if (!map[key]) map[key] = p.id;
    }
  }
  return map;
}

export async function cachePosCatalog(params: {
  tenant: Tenant;
  categories: Category[];
  products: Product[];
  customers: Customer[];
}): Promise<OfflineCatalogRecord> {
  const record: OfflineCatalogRecord = {
    tenant_id: params.tenant.id,
    tenant: params.tenant,
    categories: params.categories,
    products: params.products,
    customers: params.customers,
    barcode_map: buildBarcodeMap(params.products),
    updated_at: new Date().toISOString(),
  };
  await saveTenantCatalog(record);
  return record;
}

/**
 * Mengurangi proyeksi stok lokal saat transaksi offline disimpan, agar kasir
 * tidak menjual stok yang sama berulang kali pada perangkat yang sama.
 */
export async function applyLocalStockDelta(
  tenantId: string,
  soldItems: Array<{ product_id: string; qty: number }>
): Promise<void> {
  const cached = await getTenantCatalog(tenantId);
  if (!cached) return;

  const deltaMap = new Map<string, number>();
  for (const item of soldItems) {
    deltaMap.set(
      item.product_id,
      (deltaMap.get(item.product_id) ?? 0) + item.qty
    );
  }

  const nextProducts = cached.products.map((p) => {
    const soldQty = deltaMap.get(p.id);
    if (!soldQty || !p.track_stock) return p;
    return { ...p, stock_qty: Math.max(0, p.stock_qty - soldQty) };
  });

  await saveTenantCatalog({
    ...cached,
    products: nextProducts,
    updated_at: new Date().toISOString(),
  });
}

export async function applyLocalBarcodeUpdate(
  tenantId: string,
  productId: string,
  barcode: string
): Promise<void> {
  const cached = await getTenantCatalog(tenantId);
  if (!cached) return;

  const nextProducts = cached.products.map((p) =>
    p.id === productId ? { ...p, barcode } : p
  );

  await saveTenantCatalog({
    ...cached,
    products: nextProducts,
    barcode_map: buildBarcodeMap(nextProducts),
    updated_at: new Date().toISOString(),
  });
}

/**
 * Mengambil ulang katalog terbaru dari Supabase dan menyimpannya ke IndexedDB.
 */
export async function refreshTenantCatalogFromSupabase(
  tenantId: string
): Promise<OfflineCatalogRecord | null> {
  const supabase = createClient();

  const [
    { data: tenantRow, error: tenantErr },
    { data: categories },
    { data: products },
    { data: customers },
  ] = await Promise.all([
    supabase.from("tenants").select("*").eq("id", tenantId).maybeSingle(),
    supabase
      .from("categories")
      .select("*")
      .eq("tenant_id", tenantId)
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true }),
    supabase
      .from("products")
      .select("*, categories(id, name, color)")
      .eq("tenant_id", tenantId)
      .eq("is_active", true)
      .order("name", { ascending: true }),
    supabase
      .from("customers")
      .select("*")
      .eq("tenant_id", tenantId)
      .order("last_visit_at", { ascending: false, nullsFirst: false })
      .order("name", { ascending: true }),
  ]);

  if (tenantErr || !tenantRow) {
    throw tenantErr || new Error("Gagal memuat data usaha untuk cache offline.");
  }

  return cachePosCatalog({
    tenant: tenantRow as Tenant,
    categories: (categories ?? []) as Category[],
    products: (products ?? []) as Product[],
    customers: (customers ?? []) as Customer[],
  });
}
