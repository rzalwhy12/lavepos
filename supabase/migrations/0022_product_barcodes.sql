-- =============================================================================
-- LavePOS — 0022: Barcode Produk Multi-Tenant (Unique per Tenant)
-- =============================================================================
-- Menambahkan kolom `barcode` pada `public.products` agar setiap produk dapat
-- dicari & discan melalui USB/Bluetooth HID scanner maupun kamera HP/tablet/laptop.
--
-- Index unik parsial `idx_products_tenant_barcode`:
--   - Mencegah dua produk dalam TENANT yang sama memiliki barcode duplikat.
--   - Mengizinkan tenant berbeda menggunakan barcode pabrikan (EAN-13/UPC-A)
--     yang sama tanpa bentrok.
--   - RLS tetap mengikuti policy `public.products` berbasis `tenant_id`.
-- =============================================================================

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS barcode text;

CREATE UNIQUE INDEX IF NOT EXISTS idx_products_tenant_barcode
  ON public.products (tenant_id, lower(btrim(barcode)))
  WHERE barcode IS NOT NULL AND btrim(barcode) <> '';

CREATE INDEX IF NOT EXISTS idx_products_barcode_lookup
  ON public.products (tenant_id, barcode)
  WHERE barcode IS NOT NULL AND btrim(barcode) <> '';

NOTIFY pgrst, 'reload schema';
