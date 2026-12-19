-- =============================================================================
-- LavePOS — 0006: Kalkulator HPP Berbasis Bahan Baku & Takaran per Produk
-- =============================================================================
-- Menambahkan 2 kolom pada tabel `products`:
--   - `hpp_mode`        : 'manual' (input langsung) | 'recipe' (hitung dari bahan)
--   - `hpp_ingredients` : daftar JSON bahan baku, harga beli, isi kemasan, & takaran
-- Nilai hasil akhir tetap disimpan di kolom `cost_price` agar RPC checkout
-- dan laporan laba bersih langsung menggunakan HPP paling akurat.
-- =============================================================================

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS hpp_mode text NOT NULL DEFAULT 'manual'
    CHECK (hpp_mode IN ('manual', 'recipe'));

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS hpp_ingredients jsonb NOT NULL DEFAULT '[]'::jsonb;

NOTIFY pgrst, 'reload schema';
