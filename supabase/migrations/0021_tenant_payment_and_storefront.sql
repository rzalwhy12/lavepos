-- =============================================================================
-- LavePOS — 0021: Metode Pembayaran Tenant (QRIS & No. Rekening) +
--                 Katalog Menu Publik & Pesan Online (`/menu/[slug]`)
-- =============================================================================
-- Mencakup:
--   1. Kolom metode pembayaran & storefront pada `public.tenants`:
--        - payment_bank_name, payment_account_number, payment_account_holder
--        - payment_qris_url
--        - storefront_enabled (default true)
--   2. Storage Bucket publik `tenant-qris` (JPG/PNG/WebP maks. 4 MB)
--      Upload/update/hapus dibatasi khusus OWNER tenant terkait.
--   3. Tabel `public.online_orders` untuk menampung pesanan pelanggan dari link
--      publik `/menu/[slug]` agar langsung masuk ke antrian kasir `/pos`.
--   4. RPC publik:
--        - `public.get_public_storefront(p_slug text)` (TANPA expose cost_price)
--        - `public.create_public_order(...)` (validasi stok & hitung pajak di server)
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. Extend public.tenants
-- -----------------------------------------------------------------------------
ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS payment_bank_name text,
  ADD COLUMN IF NOT EXISTS payment_account_number text,
  ADD COLUMN IF NOT EXISTS payment_account_holder text,
  ADD COLUMN IF NOT EXISTS payment_qris_url text,
  ADD COLUMN IF NOT EXISTS storefront_enabled boolean NOT NULL DEFAULT true;

-- -----------------------------------------------------------------------------
-- 2. Storage Bucket: tenant-qris (publik baca, owner tulis)
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'tenant-qris',
  'tenant-qris',
  true,
  4194304,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "tenant_qris_public_select" ON storage.objects;
DROP POLICY IF EXISTS "tenant_qris_insert_owner" ON storage.objects;
DROP POLICY IF EXISTS "tenant_qris_update_owner" ON storage.objects;
DROP POLICY IF EXISTS "tenant_qris_delete_owner" ON storage.objects;

CREATE POLICY "tenant_qris_public_select" ON storage.objects
  FOR SELECT
  USING (bucket_id = 'tenant-qris');

CREATE POLICY "tenant_qris_insert_owner" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'tenant-qris'
    AND (storage.foldername(name))[1] IS NOT NULL
    AND public.get_user_tenant_role(((storage.foldername(name))[1])::uuid) = 'owner'
  );

CREATE POLICY "tenant_qris_update_owner" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'tenant-qris'
    AND (storage.foldername(name))[1] IS NOT NULL
    AND public.get_user_tenant_role(((storage.foldername(name))[1])::uuid) = 'owner'
  )
  WITH CHECK (
    bucket_id = 'tenant-qris'
    AND (storage.foldername(name))[1] IS NOT NULL
    AND public.get_user_tenant_role(((storage.foldername(name))[1])::uuid) = 'owner'
  );

CREATE POLICY "tenant_qris_delete_owner" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'tenant-qris'
    AND (storage.foldername(name))[1] IS NOT NULL
    AND public.get_user_tenant_role(((storage.foldername(name))[1])::uuid) = 'owner'
  );

-- -----------------------------------------------------------------------------
-- 3. Tabel Pesanan Online Pelanggan: public.online_orders
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.online_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  order_code text NOT NULL,
  customer_name text NOT NULL CHECK (char_length(btrim(customer_name)) >= 1),
  customer_phone text NOT NULL,
  order_type text NOT NULL DEFAULT 'pickup' CHECK (order_type IN ('pickup', 'dine_in', 'delivery')),
  payment_method text NOT NULL DEFAULT 'qris' CHECK (payment_method IN ('cash', 'qris', 'transfer')),
  notes text,
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  subtotal bigint NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  tax_enabled_snapshot boolean NOT NULL DEFAULT false,
  tax_name_snapshot text NOT NULL DEFAULT 'Pajak',
  tax_rate_snapshot numeric(5,2) NOT NULL DEFAULT 0 CHECK (tax_rate_snapshot >= 0 AND tax_rate_snapshot <= 100),
  tax_mode_snapshot text NOT NULL DEFAULT 'exclusive' CHECK (tax_mode_snapshot IN ('exclusive', 'inclusive')),
  tax_amount bigint NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  total_amount bigint NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'canceled')),
  transaction_id uuid REFERENCES public.transactions(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, order_code)
);

CREATE INDEX IF NOT EXISTS idx_online_orders_tenant_status
  ON public.online_orders(tenant_id, status, created_at DESC);

DROP TRIGGER IF EXISTS trg_online_orders_updated_at ON public.online_orders;
CREATE TRIGGER trg_online_orders_updated_at BEFORE UPDATE ON public.online_orders
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.online_orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "online_orders_select_member" ON public.online_orders;
DROP POLICY IF EXISTS "online_orders_update_member" ON public.online_orders;

CREATE POLICY "online_orders_select_member" ON public.online_orders
  FOR SELECT TO authenticated
  USING (public.is_tenant_member(tenant_id));

CREATE POLICY "online_orders_update_member" ON public.online_orders
  FOR UPDATE TO authenticated
  USING (public.is_tenant_member(tenant_id))
  WITH CHECK (public.is_tenant_member(tenant_id));

-- Tidak ada policy INSERT langsung untuk anon; pesanan publik wajib via RPC create_public_order

-- -----------------------------------------------------------------------------
-- 4. RPC Publik: get_public_storefront(p_slug)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_public_storefront(p_slug text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant public.tenants%ROWTYPE;
  v_sub public.subscriptions%ROWTYPE;
  v_accepting boolean := false;
  v_categories jsonb;
  v_products jsonb;
BEGIN
  IF p_slug IS NULL OR char_length(btrim(p_slug)) < 1 THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_tenant
  FROM public.tenants
  WHERE lower(slug) = lower(btrim(p_slug))
  LIMIT 1;

  IF NOT FOUND OR v_tenant.storefront_enabled IS NOT TRUE THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_sub
  FROM public.subscriptions
  WHERE tenant_id = v_tenant.id
  LIMIT 1;

  IF FOUND THEN
    IF v_sub.status = 'trialing' AND (v_sub.trial_ends_at IS NULL OR v_sub.trial_ends_at >= now()) THEN
      v_accepting := true;
    ELSIF v_sub.status = 'active' AND (v_sub.current_period_end IS NULL OR v_sub.current_period_end >= now()) THEN
      v_accepting := true;
    ELSIF v_sub.grace_until IS NOT NULL AND v_sub.grace_until >= now() THEN
      v_accepting := true;
    END IF;
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', c.id,
        'name', c.name,
        'color', c.color
      )
      ORDER BY c.sort_order ASC, c.name ASC
    ),
    '[]'::jsonb
  )
  INTO v_categories
  FROM public.categories c
  WHERE c.tenant_id = v_tenant.id;

  -- PENTING: Jangan pernah menyertakan cost_price / HPP ke payload publik
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'category_id', p.category_id,
        'sku', p.sku,
        'name', p.name,
        'price', p.price,
        'stock_qty', p.stock_qty,
        'low_stock_threshold', p.low_stock_threshold,
        'track_stock', p.track_stock,
        'color_tag', p.color_tag,
        'image_url', p.image_url
      )
      ORDER BY p.name ASC
    ),
    '[]'::jsonb
  )
  INTO v_products
  FROM public.products p
  WHERE p.tenant_id = v_tenant.id
    AND p.is_active = true;

  RETURN jsonb_build_object(
    'tenant', jsonb_build_object(
      'id', v_tenant.id,
      'name', v_tenant.name,
      'slug', v_tenant.slug,
      'phone', v_tenant.phone,
      'address', v_tenant.address,
      'logo_url', v_tenant.logo_url,
      'receipt_footer', v_tenant.receipt_footer,
      'tax_enabled', v_tenant.tax_enabled,
      'tax_name', v_tenant.tax_name,
      'tax_rate', v_tenant.tax_rate,
      'tax_mode', v_tenant.tax_mode,
      'payment_bank_name', v_tenant.payment_bank_name,
      'payment_account_number', v_tenant.payment_account_number,
      'payment_account_holder', v_tenant.payment_account_holder,
      'payment_qris_url', v_tenant.payment_qris_url
    ),
    'accepting_orders', v_accepting,
    'categories', v_categories,
    'products', v_products
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. RPC Publik: create_public_order(...)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_public_order(
  p_slug text,
  p_customer_name text,
  p_customer_phone text,
  p_order_type text DEFAULT 'pickup',
  p_payment_method text DEFAULT 'qris',
  p_notes text DEFAULT NULL,
  p_items jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_tenant public.tenants%ROWTYPE;
  v_sub public.subscriptions%ROWTYPE;
  v_accepting boolean := false;
  v_customer_name text := btrim(COALESCE(p_customer_name, ''));
  v_customer_phone text := public.normalize_wa_phone(p_customer_phone);
  v_items_count integer;
  v_item jsonb;
  v_product_id uuid;
  v_qty integer;
  v_product public.products%ROWTYPE;
  v_line_total bigint;
  v_subtotal bigint := 0;
  v_tax_amount bigint := 0;
  v_total_amount bigint := 0;
  v_items_snapshot jsonb := '[]'::jsonb;
  v_order_code text;
  v_order_id uuid;
  v_created_at timestamptz;
BEGIN
  IF p_slug IS NULL OR char_length(btrim(p_slug)) < 1 THEN
    RAISE EXCEPTION 'Toko tidak ditemukan.';
  END IF;

  SELECT * INTO v_tenant
  FROM public.tenants
  WHERE lower(slug) = lower(btrim(p_slug))
  LIMIT 1;

  IF NOT FOUND OR v_tenant.storefront_enabled IS NOT TRUE THEN
    RAISE EXCEPTION 'Toko tidak ditemukan atau pemesanan online sedang dinonaktifkan.';
  END IF;

  SELECT * INTO v_sub
  FROM public.subscriptions
  WHERE tenant_id = v_tenant.id
  LIMIT 1;

  IF FOUND THEN
    IF v_sub.status = 'trialing' AND (v_sub.trial_ends_at IS NULL OR v_sub.trial_ends_at >= now()) THEN
      v_accepting := true;
    ELSIF v_sub.status = 'active' AND (v_sub.current_period_end IS NULL OR v_sub.current_period_end >= now()) THEN
      v_accepting := true;
    ELSIF v_sub.grace_until IS NOT NULL AND v_sub.grace_until >= now() THEN
      v_accepting := true;
    END IF;
  END IF;

  IF NOT v_accepting THEN
    RAISE EXCEPTION 'Toko sedang tidak dapat menerima pesanan online saat ini.';
  END IF;

  IF char_length(v_customer_name) < 1 THEN
    RAISE EXCEPTION 'Nama pemesan wajib diisi.';
  END IF;

  IF v_customer_phone IS NULL OR char_length(v_customer_phone) < 8 THEN
    RAISE EXCEPTION 'Nomor WhatsApp pemesan tidak valid.';
  END IF;

  IF p_order_type NOT IN ('pickup', 'dine_in', 'delivery') THEN
    RAISE EXCEPTION 'Tipe pesanan tidak valid.';
  END IF;

  IF p_payment_method NOT IN ('cash', 'qris', 'transfer') THEN
    RAISE EXCEPTION 'Metode pembayaran tidak valid.';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'Daftar pesanan tidak valid.';
  END IF;

  v_items_count := jsonb_array_length(p_items);
  IF v_items_count < 1 OR v_items_count > 50 THEN
    RAISE EXCEPTION 'Pilih minimal 1 dan maksimal 50 jenis produk.';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    BEGIN
      v_product_id := (v_item->>'product_id')::uuid;
      v_qty := (v_item->>'qty')::integer;
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'Format item pesanan tidak valid.';
    END;

    IF v_qty IS NULL OR v_qty < 1 OR v_qty > 999 THEN
      RAISE EXCEPTION 'Jumlah pesanan per item harus antara 1 sampai 999.';
    END IF;

    SELECT * INTO v_product
    FROM public.products
    WHERE id = v_product_id
      AND tenant_id = v_tenant.id
      AND is_active = true
    LIMIT 1;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Salah satu produk sudah tidak tersedia.';
    END IF;

    IF v_product.track_stock AND v_product.stock_qty < v_qty THEN
      RAISE EXCEPTION 'Stok "%" tidak mencukupi (sisa %).', v_product.name, GREATEST(v_product.stock_qty, 0);
    END IF;

    v_line_total := v_product.price * v_qty;
    v_subtotal := v_subtotal + v_line_total;

    v_items_snapshot := v_items_snapshot || jsonb_build_object(
      'product_id', v_product.id,
      'name', v_product.name,
      'sku', v_product.sku,
      'qty', v_qty,
      'unit_price', v_product.price,
      'line_total', v_line_total
    );
  END LOOP;

  -- Hitung pajak di server sesuai konfigurasi usaha
  IF v_tenant.tax_enabled AND COALESCE(v_tenant.tax_rate, 0) > 0 THEN
    IF v_tenant.tax_mode = 'inclusive' THEN
      v_tax_amount := round(
        v_subtotal::numeric - (v_subtotal::numeric / (1 + (v_tenant.tax_rate::numeric / 100)))
      )::bigint;
      v_total_amount := v_subtotal;
    ELSE
      v_tax_amount := round(v_subtotal::numeric * (v_tenant.tax_rate::numeric / 100))::bigint;
      v_total_amount := v_subtotal + v_tax_amount;
    END IF;
  ELSE
    v_tax_amount := 0;
    v_total_amount := v_subtotal;
  END IF;

  v_order_code := 'ORD-'
    || to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYMMDD')
    || '-'
    || upper(substring(encode(gen_random_bytes(3), 'hex') FROM 1 FOR 4));

  INSERT INTO public.online_orders (
    tenant_id,
    order_code,
    customer_name,
    customer_phone,
    order_type,
    payment_method,
    notes,
    items,
    subtotal,
    tax_enabled_snapshot,
    tax_name_snapshot,
    tax_rate_snapshot,
    tax_mode_snapshot,
    tax_amount,
    total_amount,
    status
  )
  VALUES (
    v_tenant.id,
    v_order_code,
    v_customer_name,
    v_customer_phone,
    p_order_type,
    p_payment_method,
    NULLIF(btrim(COALESCE(p_notes, '')), ''),
    v_items_snapshot,
    v_subtotal,
    v_tenant.tax_enabled,
    v_tenant.tax_name,
    v_tenant.tax_rate,
    v_tenant.tax_mode,
    v_tax_amount,
    v_total_amount,
    'pending'
  )
  RETURNING id, created_at INTO v_order_id, v_created_at;

  RETURN jsonb_build_object(
    'ok', true,
    'id', v_order_id,
    'order_code', v_order_code,
    'created_at', v_created_at,
    'subtotal', v_subtotal,
    'tax_amount', v_tax_amount,
    'total_amount', v_total_amount,
    'payment_method', p_payment_method,
    'order_type', p_order_type,
    'items', v_items_snapshot
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_storefront(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_public_order(text, text, text, text, text, text, jsonb) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.get_public_storefront(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_public_order(text, text, text, text, text, text, jsonb) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
