-- =============================================================================
-- LavePOS — 0007: Satuan Stok & Harga Beli (Berat / Volume / Pcs)
-- =============================================================================
-- Menambahkan kolom `stock_unit` pada tabel `products` agar harga beli di
-- halaman Stok (mis. Rp 150.000 / kg) otomatis selaras dengan takaran bahan
-- baku di halaman Produk (mis. 18 gr -> otomatis terhitung Rp 2.700).
-- =============================================================================

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS stock_unit text NOT NULL DEFAULT 'pcs'
    CHECK (stock_unit IN ('gr', 'kg', 'ml', 'liter', 'pcs'));

-- Hapus overload lama bila ada lalu buat ulang dengan parameter opsional p_stock_unit
DROP FUNCTION IF EXISTS public.adjust_product_stock(uuid, uuid, text, integer, bigint, text);

CREATE OR REPLACE FUNCTION public.adjust_product_stock(
  p_tenant_id uuid,
  p_product_id uuid,
  p_type text, -- 'in' (tambah stok) | 'adjust' (set stok fisik hasil opname)
  p_qty integer,
  p_unit_cost bigint DEFAULT NULL,
  p_reason text DEFAULT NULL,
  p_stock_unit text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_product public.products%ROWTYPE;
  v_qty_before integer;
  v_qty_after integer;
  v_qty_delta integer;
  v_unit text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Sesi berakhir. Silakan login kembali.';
  END IF;

  IF NOT public.has_tenant_role(p_tenant_id, ARRAY['owner', 'admin']) THEN
    RAISE EXCEPTION 'Hanya pemilik atau admin yang dapat mengubah stok.';
  END IF;

  IF p_type NOT IN ('in', 'adjust') THEN
    RAISE EXCEPTION 'Tipe perubahan stok tidak valid.';
  END IF;

  IF p_stock_unit IS NOT NULL AND p_stock_unit NOT IN ('gr', 'kg', 'ml', 'liter', 'pcs') THEN
    RAISE EXCEPTION 'Satuan stok tidak valid.';
  END IF;

  SELECT * INTO v_product
  FROM public.products
  WHERE id = p_product_id AND tenant_id = p_tenant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Produk tidak ditemukan.';
  END IF;

  v_qty_before := v_product.stock_qty;
  v_unit := COALESCE(p_stock_unit, v_product.stock_unit, 'pcs');

  IF p_type = 'in' THEN
    IF p_qty IS NULL OR p_qty <= 0 THEN
      RAISE EXCEPTION 'Jumlah stok masuk harus lebih dari 0.';
    END IF;
    v_qty_after := v_qty_before + p_qty;
    v_qty_delta := p_qty;
  ELSE
    IF p_qty IS NULL OR p_qty < 0 THEN
      RAISE EXCEPTION 'Jumlah stok fisik tidak boleh negatif.';
    END IF;
    v_qty_after := p_qty;
    v_qty_delta := v_qty_after - v_qty_before;
  END IF;

  UPDATE public.products
  SET
    stock_qty = v_qty_after,
    stock_unit = v_unit,
    cost_price = CASE
      WHEN p_type = 'in' AND p_unit_cost IS NOT NULL AND p_unit_cost >= 0 THEN p_unit_cost
      ELSE cost_price
    END
  WHERE id = p_product_id;

  INSERT INTO public.stock_movements (
    tenant_id,
    product_id,
    type,
    qty_delta,
    qty_before,
    qty_after,
    unit_cost,
    reference_type,
    reason,
    created_by
  )
  VALUES (
    p_tenant_id,
    p_product_id,
    p_type,
    v_qty_delta,
    v_qty_before,
    v_qty_after,
    COALESCE(p_unit_cost, v_product.cost_price),
    CASE WHEN p_type = 'in' THEN 'restock' ELSE 'opname' END,
    NULLIF(btrim(COALESCE(p_reason, '')), ''),
    v_user_id
  );

  RETURN jsonb_build_object(
    'product_id', p_product_id,
    'qty_before', v_qty_before,
    'qty_after', v_qty_after,
    'qty_delta', v_qty_delta,
    'stock_unit', v_unit
  );
END;
$$;

REVOKE ALL ON FUNCTION public.adjust_product_stock(uuid, uuid, text, integer, bigint, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.adjust_product_stock(uuid, uuid, text, integer, bigint, text, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
