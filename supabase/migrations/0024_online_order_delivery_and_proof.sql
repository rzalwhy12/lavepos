-- =============================================================================
-- LavePOS — 0024: Lokasi Pengantaran (Delivery) & Bukti Transfer QRIS
--                 pada Pesanan Katalog Online (`/menu/[slug]`)
-- =============================================================================
-- 1. Tambah kolom `delivery_address`, `delivery_maps_url`, dan `payment_proof_url`
--    pada `public.online_orders`.
-- 2. Buat Storage bucket `order-payment-proofs` (JPG/PNG/WebP maks. 4 MB) agar
--    pelanggan anonim dari link katalog dapat mengunggah bukti bayar QRIS.
-- 3. Perbarui RPC `public.create_public_order` dengan validasi wajib:
--    - Jika `order_type = 'delivery'` -> wajib isi lokasi/alamat pengantaran
--    - Jika `payment_method = 'qris'` -> wajib unggah bukti pembayaran QRIS
-- =============================================================================

ALTER TABLE public.online_orders
  ADD COLUMN IF NOT EXISTS delivery_address text,
  ADD COLUMN IF NOT EXISTS delivery_maps_url text,
  ADD COLUMN IF NOT EXISTS payment_proof_url text;

-- Bucket untuk bukti pembayaran pesanan online (nama file acak UUID)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'order-payment-proofs',
  'order-payment-proofs',
  true,
  4194304,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "order_payment_proofs_insert_public" ON storage.objects;
DROP POLICY IF EXISTS "order_payment_proofs_select_auth" ON storage.objects;

CREATE POLICY "order_payment_proofs_insert_public" ON storage.objects
  FOR INSERT TO anon, authenticated
  WITH CHECK (bucket_id = 'order-payment-proofs');

CREATE POLICY "order_payment_proofs_select_auth" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'order-payment-proofs');

-- Hapus overload lama 7 parameter agar tidak bentrok dengan 10 parameter
DROP FUNCTION IF EXISTS public.create_public_order(text, text, text, text, text, text, jsonb);

CREATE OR REPLACE FUNCTION public.create_public_order(
  p_slug text,
  p_customer_name text,
  p_customer_phone text,
  p_order_type text DEFAULT 'pickup',
  p_payment_method text DEFAULT 'qris',
  p_notes text DEFAULT NULL,
  p_items jsonb DEFAULT '[]'::jsonb,
  p_delivery_address text DEFAULT NULL,
  p_delivery_maps_url text DEFAULT NULL,
  p_payment_proof_url text DEFAULT NULL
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
  v_delivery_address text := NULLIF(btrim(COALESCE(p_delivery_address, '')), '');
  v_delivery_maps_url text := NULLIF(btrim(COALESCE(p_delivery_maps_url, '')), '');
  v_payment_proof_url text := NULLIF(btrim(COALESCE(p_payment_proof_url, '')), '');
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

  IF p_order_type = 'delivery' AND v_delivery_address IS NULL AND v_delivery_maps_url IS NULL THEN
    RAISE EXCEPTION 'Alamat atau lokasi pengantaran wajib diisi untuk pesanan Antar / Delivery.';
  END IF;

  IF p_payment_method = 'qris' AND v_payment_proof_url IS NULL THEN
    RAISE EXCEPTION 'Bukti transfer/pembayaran QRIS wajib diunggah sebelum mengirim pesanan.';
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
    delivery_address,
    delivery_maps_url,
    payment_proof_url,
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
    v_delivery_address,
    v_delivery_maps_url,
    v_payment_proof_url,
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
    'delivery_address', v_delivery_address,
    'delivery_maps_url', v_delivery_maps_url,
    'payment_proof_url', v_payment_proof_url,
    'items', v_items_snapshot
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_public_order(text, text, text, text, text, text, jsonb, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_public_order(text, text, text, text, text, text, jsonb, text, text, text) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
