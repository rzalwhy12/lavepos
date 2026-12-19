-- =============================================================================
-- LavePOS — 0008: Manajemen Bahan Baku (WAC) & Komposisi/Resep Produk
-- =============================================================================
-- Membuat skema relasional lengkap:
--   1. public.ingredients          — daftar bahan baku dalam satuan dasar (g/ml/pcs)
--   2. public.ingredient_movements — riwayat stok masuk/keluar/opname & jejak WAC
--   3. public.product_recipes      — relasi produk <-> bahan baku & takaran / porsi
--
-- RPC transaksional atomik:
--   - public.upsert_ingredient_stock : konversi kg->g / liter->ml + Weighted Avg Cost
--                                      + otomatis hitung ulang HPP produk terkait
--   - public.adjust_ingredient_stock : kurangi/opname stok bahan baku
--   - public.save_product_recipes    : simpan komposisi resep & update cost_price
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.ingredients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) >= 1),
  base_unit text NOT NULL CHECK (base_unit IN ('g', 'ml', 'pcs')),
  stock_qty numeric(14,3) NOT NULL DEFAULT 0 CHECK (stock_qty >= 0),
  unit_cost numeric(14,4) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  low_stock_threshold numeric(14,3) NOT NULL DEFAULT 0 CHECK (low_stock_threshold >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_ingredients_tenant_name
  ON public.ingredients (tenant_id, lower(btrim(name)));

CREATE TABLE IF NOT EXISTS public.ingredient_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  ingredient_id uuid NOT NULL REFERENCES public.ingredients(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('in', 'out', 'adjust')),
  purchase_qty numeric(14,3),
  purchase_unit text,
  total_price bigint,
  qty_delta numeric(14,3) NOT NULL,
  qty_before numeric(14,3) NOT NULL,
  qty_after numeric(14,3) NOT NULL,
  unit_cost_before numeric(14,4) NOT NULL DEFAULT 0,
  unit_cost_after numeric(14,4) NOT NULL DEFAULT 0,
  reason text,
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.product_recipes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  ingredient_id uuid NOT NULL REFERENCES public.ingredients(id) ON DELETE RESTRICT,
  qty_used numeric(14,3) NOT NULL CHECK (qty_used > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (product_id, ingredient_id)
);

CREATE INDEX IF NOT EXISTS idx_ingredients_tenant ON public.ingredients(tenant_id);
CREATE INDEX IF NOT EXISTS idx_ingredient_movements_tenant ON public.ingredient_movements(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ingredient_movements_ing ON public.ingredient_movements(ingredient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_product_recipes_tenant ON public.product_recipes(tenant_id);
CREATE INDEX IF NOT EXISTS idx_product_recipes_product ON public.product_recipes(product_id);
CREATE INDEX IF NOT EXISTS idx_product_recipes_ingredient ON public.product_recipes(ingredient_id);

DROP TRIGGER IF EXISTS trg_ingredients_updated_at ON public.ingredients;
CREATE TRIGGER trg_ingredients_updated_at BEFORE UPDATE ON public.ingredients
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_product_recipes_updated_at ON public.product_recipes;
CREATE TRIGGER trg_product_recipes_updated_at BEFORE UPDATE ON public.product_recipes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Enable RLS
ALTER TABLE public.ingredients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ingredient_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_recipes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ingredients_select_member" ON public.ingredients;
CREATE POLICY "ingredients_select_member" ON public.ingredients
  FOR SELECT TO authenticated
  USING (public.is_tenant_member(tenant_id));

DROP POLICY IF EXISTS "ingredient_movements_select_member" ON public.ingredient_movements;
CREATE POLICY "ingredient_movements_select_member" ON public.ingredient_movements
  FOR SELECT TO authenticated
  USING (public.is_tenant_member(tenant_id));

DROP POLICY IF EXISTS "product_recipes_select_member" ON public.product_recipes;
CREATE POLICY "product_recipes_select_member" ON public.product_recipes
  FOR SELECT TO authenticated
  USING (public.is_tenant_member(tenant_id));

-- -----------------------------------------------------------------------------
-- RPC 1: Tambah / Input Stok Bahan Baku + Konversi + Weighted Average Cost (WAC)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.upsert_ingredient_stock(
  p_tenant_id uuid,
  p_name text,
  p_purchase_qty numeric,
  p_purchase_unit text,
  p_total_price bigint,
  p_low_stock_threshold numeric DEFAULT NULL,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_name text := btrim(COALESCE(p_name, ''));
  v_unit text := lower(btrim(COALESCE(p_purchase_unit, '')));
  v_base_unit text;
  v_base_qty numeric(14,3);
  v_existing public.ingredients%ROWTYPE;
  v_qty_before numeric(14,3) := 0;
  v_qty_after numeric(14,3) := 0;
  v_cost_before numeric(14,4) := 0;
  v_cost_after numeric(14,4) := 0;
  v_ing_id uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Sesi berakhir. Silakan login kembali.';
  END IF;

  IF NOT public.has_tenant_role(p_tenant_id, ARRAY['owner', 'admin']) THEN
    RAISE EXCEPTION 'Hanya pemilik atau admin yang dapat menambah stok bahan baku.';
  END IF;

  IF v_name = '' THEN
    RAISE EXCEPTION 'Nama bahan baku tidak boleh kosong.';
  END IF;

  IF p_purchase_qty IS NULL OR p_purchase_qty <= 0 THEN
    RAISE EXCEPTION 'Berat/jumlah beli harus lebih dari 0.';
  END IF;

  IF p_total_price IS NULL OR p_total_price <= 0 THEN
    RAISE EXCEPTION 'Total harga beli harus lebih dari Rp 0.';
  END IF;

  -- Normalisasi & konversi ke satuan dasar
  IF v_unit IN ('kg') THEN
    v_base_unit := 'g';
    v_base_qty := p_purchase_qty * 1000.0;
  ELSIF v_unit IN ('g', 'gr') THEN
    v_unit := 'g';
    v_base_unit := 'g';
    v_base_qty := p_purchase_qty;
  ELSIF v_unit IN ('liter', 'l') THEN
    v_unit := 'liter';
    v_base_unit := 'ml';
    v_base_qty := p_purchase_qty * 1000.0;
  ELSIF v_unit IN ('ml') THEN
    v_base_unit := 'ml';
    v_base_qty := p_purchase_qty;
  ELSIF v_unit IN ('pcs') THEN
    v_base_unit := 'pcs';
    v_base_qty := p_purchase_qty;
  ELSE
    RAISE EXCEPTION 'Satuan beli tidak valid (gunakan kg, g, liter, ml, atau pcs).';
  END IF;

  SELECT * INTO v_existing
  FROM public.ingredients
  WHERE tenant_id = p_tenant_id
    AND lower(btrim(name)) = lower(v_name)
  FOR UPDATE;

  IF NOT FOUND THEN
    v_qty_before := 0;
    v_cost_before := 0;
    v_qty_after := v_base_qty;
    v_cost_after := ROUND((p_total_price::numeric / v_base_qty), 4);

    INSERT INTO public.ingredients (
      tenant_id, name, base_unit, stock_qty, unit_cost, low_stock_threshold
    )
    VALUES (
      p_tenant_id,
      v_name,
      v_base_unit,
      v_qty_after,
      v_cost_after,
      GREATEST(0, COALESCE(p_low_stock_threshold, 0))
    )
    RETURNING id INTO v_ing_id;
  ELSE
    IF v_existing.base_unit <> v_base_unit THEN
      RAISE EXCEPTION 'Bahan "%" sudah terdaftar dengan satuan dasar "%". Gunakan satuan sejenis.',
        v_existing.name, v_existing.base_unit;
    END IF;

    v_ing_id := v_existing.id;
    v_qty_before := v_existing.stock_qty;
    v_cost_before := v_existing.unit_cost;
    v_qty_after := v_qty_before + v_base_qty;

    -- Weighted Average Cost (rata-rata tertimbang)
    v_cost_after := ROUND(
      ((v_qty_before * v_cost_before) + p_total_price::numeric) / v_qty_after,
      4
    );

    UPDATE public.ingredients
    SET
      stock_qty = v_qty_after,
      unit_cost = v_cost_after,
      low_stock_threshold = COALESCE(p_low_stock_threshold, low_stock_threshold)
    WHERE id = v_ing_id;
  END IF;

  INSERT INTO public.ingredient_movements (
    tenant_id,
    ingredient_id,
    type,
    purchase_qty,
    purchase_unit,
    total_price,
    qty_delta,
    qty_before,
    qty_after,
    unit_cost_before,
    unit_cost_after,
    reason,
    created_by
  )
  VALUES (
    p_tenant_id,
    v_ing_id,
    'in',
    p_purchase_qty,
    v_unit,
    p_total_price,
    v_base_qty,
    v_qty_before,
    v_qty_after,
    v_cost_before,
    v_cost_after,
    NULLIF(btrim(COALESCE(p_reason, 'Pembelian bahan baku')), ''),
    v_user_id
  );

  -- Sinkronisasi otomatis HPP (cost_price) semua produk yang memakai bahan ini
  UPDATE public.products p
  SET cost_price = COALESCE((
    SELECT ROUND(SUM(pr.qty_used * i.unit_cost))::bigint
    FROM public.product_recipes pr
    JOIN public.ingredients i ON i.id = pr.ingredient_id
    WHERE pr.product_id = p.id
  ), p.cost_price)
  WHERE p.tenant_id = p_tenant_id
    AND p.id IN (
      SELECT DISTINCT product_id
      FROM public.product_recipes
      WHERE tenant_id = p_tenant_id AND ingredient_id = v_ing_id
    );

  RETURN jsonb_build_object(
    'ingredient_id', v_ing_id,
    'name', v_name,
    'base_unit', v_base_unit,
    'qty_before', v_qty_before,
    'qty_after', v_qty_after,
    'qty_delta', v_base_qty,
    'unit_cost_before', v_cost_before,
    'unit_cost_after', v_cost_after
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- RPC 2: Kurangi / Opname Stok Bahan Baku (dalam satuan dasar)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.adjust_ingredient_stock(
  p_tenant_id uuid,
  p_ingredient_id uuid,
  p_new_qty numeric,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_ing public.ingredients%ROWTYPE;
  v_delta numeric(14,3);
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Sesi berakhir. Silakan login kembali.';
  END IF;

  IF NOT public.has_tenant_role(p_tenant_id, ARRAY['owner', 'admin']) THEN
    RAISE EXCEPTION 'Hanya pemilik atau admin yang dapat mengubah stok bahan baku.';
  END IF;

  IF p_new_qty IS NULL OR p_new_qty < 0 THEN
    RAISE EXCEPTION 'Jumlah stok tidak boleh negatif.';
  END IF;

  SELECT * INTO v_ing
  FROM public.ingredients
  WHERE id = p_ingredient_id AND tenant_id = p_tenant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Bahan baku tidak ditemukan.';
  END IF;

  v_delta := p_new_qty - v_ing.stock_qty;

  UPDATE public.ingredients
  SET stock_qty = p_new_qty
  WHERE id = p_ingredient_id;

  INSERT INTO public.ingredient_movements (
    tenant_id,
    ingredient_id,
    type,
    qty_delta,
    qty_before,
    qty_after,
    unit_cost_before,
    unit_cost_after,
    reason,
    created_by
  )
  VALUES (
    p_tenant_id,
    p_ingredient_id,
    CASE WHEN v_delta < 0 THEN 'out' ELSE 'adjust' END,
    v_delta,
    v_ing.stock_qty,
    p_new_qty,
    v_ing.unit_cost,
    v_ing.unit_cost,
    NULLIF(btrim(COALESCE(p_reason, 'Penyesuaian stok bahan baku')), ''),
    v_user_id
  );

  RETURN jsonb_build_object(
    'ingredient_id', p_ingredient_id,
    'qty_before', v_ing.stock_qty,
    'qty_after', p_new_qty,
    'qty_delta', v_delta
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- RPC 3: Simpan Komposisi / Resep Produk + Hitung Ulang HPP Otomatis
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.save_product_recipes(
  p_tenant_id uuid,
  p_product_id uuid,
  p_items jsonb -- [{ ingredient_id, qty_used }]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_item record;
  v_ing public.ingredients%ROWTYPE;
  v_total_hpp bigint := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Sesi berakhir. Silakan login kembali.';
  END IF;

  IF NOT public.has_tenant_role(p_tenant_id, ARRAY['owner', 'admin']) THEN
    RAISE EXCEPTION 'Hanya pemilik atau admin yang dapat mengatur resep produk.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.products
    WHERE id = p_product_id AND tenant_id = p_tenant_id
  ) THEN
    RAISE EXCEPTION 'Produk tidak ditemukan.';
  END IF;

  DELETE FROM public.product_recipes
  WHERE tenant_id = p_tenant_id AND product_id = p_product_id;

  IF p_items IS NOT NULL AND jsonb_typeof(p_items) = 'array' AND jsonb_array_length(p_items) > 0 THEN
    FOR v_item IN
      SELECT
        (elem->>'ingredient_id')::uuid AS ingredient_id,
        SUM((elem->>'qty_used')::numeric)::numeric(14,3) AS qty_used
      FROM jsonb_array_elements(p_items) AS elem
      WHERE (elem->>'ingredient_id') IS NOT NULL
      GROUP BY (elem->>'ingredient_id')::uuid
    LOOP
      IF v_item.qty_used IS NULL OR v_item.qty_used <= 0 THEN
        RAISE EXCEPTION 'Jumlah pemakaian bahan per porsi harus lebih dari 0.';
      END IF;

      SELECT * INTO v_ing
      FROM public.ingredients
      WHERE id = v_item.ingredient_id AND tenant_id = p_tenant_id;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Salah satu bahan baku yang dipilih tidak ditemukan.';
      END IF;

      INSERT INTO public.product_recipes (
        tenant_id, product_id, ingredient_id, qty_used
      )
      VALUES (
        p_tenant_id, p_product_id, v_item.ingredient_id, v_item.qty_used
      );

      v_total_hpp := v_total_hpp + ROUND(v_item.qty_used * v_ing.unit_cost)::bigint;
    END LOOP;
  END IF;

  UPDATE public.products
  SET
    cost_price = v_total_hpp,
    hpp_mode = 'recipe'
  WHERE id = p_product_id AND tenant_id = p_tenant_id;

  RETURN jsonb_build_object(
    'product_id', p_product_id,
    'total_hpp', v_total_hpp
  );
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_ingredient_stock(uuid, text, numeric, text, bigint, numeric, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.adjust_ingredient_stock(uuid, uuid, numeric, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.save_product_recipes(uuid, uuid, jsonb) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.upsert_ingredient_stock(uuid, text, numeric, text, bigint, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.adjust_ingredient_stock(uuid, uuid, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_product_recipes(uuid, uuid, jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';
