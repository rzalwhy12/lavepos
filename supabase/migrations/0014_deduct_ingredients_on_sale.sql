-- =============================================================================
-- LavePOS — 0014: Pengurangan Stok Bahan Baku Otomatis Saat Transaksi Kasir
-- =============================================================================
-- Memperbarui RPC `create_pos_transaction` agar selain memotong stok produk,
-- setiap produk yang memiliki resep (`product_recipes`) juga otomatis memotong
-- stok bahan baku (`ingredients.stock_qty`) sesuai `qty_used * qty_terjual`
-- dan mencatat riwayat pemakaian di `ingredient_movements`.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.create_pos_transaction(
  p_tenant_id uuid,
  p_items jsonb,
  p_payment_method text,
  p_cash_received bigint DEFAULT 0,
  p_discount_type text DEFAULT NULL,
  p_discount_value numeric DEFAULT 0,
  p_customer_id uuid DEFAULT NULL,
  p_customer_name text DEFAULT NULL,
  p_customer_phone text DEFAULT NULL,
  p_shift_id uuid DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_tenant public.tenants%ROWTYPE;
  v_member public.tenant_members%ROWTYPE;
  v_customer public.customers%ROWTYPE;
  v_shift_id uuid := NULL;
  v_cashier_name text;

  v_item_row record;
  v_recipe_row record;
  v_ing public.ingredients%ROWTYPE;
  v_ing_needed numeric(14,3);
  v_ing_after numeric(14,3);
  v_ing_delta numeric(14,3);

  v_product public.products%ROWTYPE;
  v_product_id uuid;
  v_qty integer;
  v_line_total bigint;
  v_line_cogs bigint;

  v_subtotal bigint := 0;
  v_total_cogs bigint := 0;
  v_discount_type text := NULLIF(btrim(COALESCE(p_discount_type, '')), '');
  v_discount_value numeric := COALESCE(p_discount_value, 0);
  v_discount_amount bigint := 0;
  v_net_subtotal bigint := 0;
  v_tax_amount bigint := 0;
  v_total_amount bigint := 0;
  v_cash_received bigint := COALESCE(p_cash_received, 0);
  v_change_amount bigint := 0;

  v_cust_name_snap text := NULL;
  v_cust_phone_snap text := NULL;
  v_invoice_number text;
  v_receipt_token text;
  v_tx_id uuid;
  v_created_at timestamptz;
  v_items_snapshot jsonb := '[]'::jsonb;
  v_qty_after integer;
BEGIN
  -- 1. Validasi auth & keanggotaan tenant
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Sesi berakhir. Silakan login kembali.';
  END IF;

  SELECT * INTO v_member
  FROM public.tenant_members
  WHERE tenant_id = p_tenant_id
    AND user_id = v_user_id
    AND is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Anda tidak memiliki akses ke usaha ini.';
  END IF;

  v_cashier_name := v_member.display_name;

  IF NOT public.is_subscription_usable(p_tenant_id) THEN
    RAISE EXCEPTION 'Masa aktif langganan usaha sudah berakhir. Silakan perpanjang di menu Pengaturan untuk melanjutkan transaksi.';
  END IF;

  SELECT * INTO v_tenant FROM public.tenants WHERE id = p_tenant_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Data usaha tidak ditemukan.';
  END IF;

  IF p_payment_method NOT IN ('cash', 'qris', 'transfer', 'debit') THEN
    RAISE EXCEPTION 'Metode pembayaran tidak valid.';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Keranjang masih kosong. Tambahkan minimal 1 produk.';
  END IF;

  IF p_shift_id IS NOT NULL THEN
    SELECT id INTO v_shift_id
    FROM public.shifts
    WHERE id = p_shift_id AND tenant_id = p_tenant_id AND status = 'open';
  END IF;

  IF p_customer_id IS NOT NULL THEN
    SELECT * INTO v_customer
    FROM public.customers
    WHERE id = p_customer_id AND tenant_id = p_tenant_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Data pelanggan tidak ditemukan.';
    END IF;

    v_cust_name_snap := v_customer.name;
    v_cust_phone_snap := v_customer.phone_normalized;
  ELSE
    v_cust_name_snap := NULLIF(btrim(COALESCE(p_customer_name, '')), '');
    v_cust_phone_snap := public.normalize_wa_phone(p_customer_phone);
  END IF;

  -- 2. Hitung subtotal & kunci baris produk
  FOR v_item_row IN
    SELECT
      (elem->>'product_id')::uuid AS product_id,
      SUM((elem->>'qty')::integer)::integer AS qty
    FROM jsonb_array_elements(p_items) AS elem
    GROUP BY (elem->>'product_id')::uuid
    ORDER BY (elem->>'product_id')::uuid
  LOOP
    v_product_id := v_item_row.product_id;
    v_qty := v_item_row.qty;

    IF v_qty IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'Jumlah produk harus lebih dari 0.';
    END IF;

    SELECT * INTO v_product
    FROM public.products
    WHERE id = v_product_id
      AND tenant_id = p_tenant_id
      AND is_active = true
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Salah satu produk di keranjang sudah tidak aktif atau tidak ditemukan.';
    END IF;

    IF v_product.track_stock AND v_product.stock_qty < v_qty THEN
      RAISE EXCEPTION 'Stok "%" tidak cukup (tersisa %, dibutuhkan %).',
        v_product.name, v_product.stock_qty, v_qty;
    END IF;

    v_line_total := v_product.price * v_qty;
    v_line_cogs := v_product.cost_price * v_qty;
    v_subtotal := v_subtotal + v_line_total;
    v_total_cogs := v_total_cogs + v_line_cogs;
  END LOOP;

  -- Diskon
  IF v_discount_type IS NOT NULL THEN
    IF v_discount_type NOT IN ('amount', 'percent') THEN
      RAISE EXCEPTION 'Tipe diskon tidak valid.';
    END IF;
    IF v_discount_value < 0 THEN
      RAISE EXCEPTION 'Nilai diskon tidak boleh negatif.';
    END IF;
    IF v_discount_type = 'percent' THEN
      IF v_discount_value > 100 THEN
        RAISE EXCEPTION 'Diskon persen maksimal 100%%.';
      END IF;
      v_discount_amount := ROUND((v_subtotal::numeric * v_discount_value) / 100.0)::bigint;
    ELSE
      v_discount_amount := LEAST(v_subtotal, ROUND(v_discount_value)::bigint);
    END IF;
  ELSE
    v_discount_value := 0;
    v_discount_amount := 0;
  END IF;

  v_net_subtotal := GREATEST(0, v_subtotal - v_discount_amount);

  -- Pajak
  IF v_tenant.tax_enabled AND v_tenant.tax_rate > 0 THEN
    IF v_tenant.tax_mode = 'inclusive' THEN
      v_total_amount := v_net_subtotal;
      v_tax_amount := ROUND(
        v_net_subtotal::numeric - (v_net_subtotal::numeric / (1.0 + (v_tenant.tax_rate / 100.0)))
      )::bigint;
    ELSE
      v_tax_amount := ROUND((v_net_subtotal::numeric * v_tenant.tax_rate) / 100.0)::bigint;
      v_total_amount := v_net_subtotal + v_tax_amount;
    END IF;
  ELSE
    v_tax_amount := 0;
    v_total_amount := v_net_subtotal;
  END IF;

  IF p_payment_method = 'cash' THEN
    IF v_cash_received < v_total_amount THEN
      RAISE EXCEPTION 'Uang tunai yang diterima kurang dari total tagihan.';
    END IF;
    v_change_amount := v_cash_received - v_total_amount;
  ELSE
    v_cash_received := v_total_amount;
    v_change_amount := 0;
  END IF;

  -- 3. Simpan header transaksi
  v_invoice_number := 'LV-' || to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYMMDD') || '-' || upper(substr(encode(gen_random_bytes(3), 'hex'), 1, 5));
  v_receipt_token := encode(gen_random_bytes(16), 'hex');

  INSERT INTO public.transactions (
    tenant_id, shift_id, customer_id,
    customer_name_snapshot, customer_phone_snapshot,
    invoice_number, receipt_token, status, payment_method,
    subtotal, discount_type, discount_value, discount_amount,
    tax_enabled_snapshot, tax_name_snapshot, tax_rate_snapshot, tax_mode_snapshot, tax_amount,
    total_amount, total_cogs, cash_received, change_amount,
    notes, created_by, cashier_name_snapshot
  )
  VALUES (
    p_tenant_id, v_shift_id, p_customer_id,
    v_cust_name_snap, v_cust_phone_snap,
    v_invoice_number, v_receipt_token, 'paid', p_payment_method,
    v_subtotal, v_discount_type, v_discount_value, v_discount_amount,
    v_tenant.tax_enabled, v_tenant.tax_name, v_tenant.tax_rate, v_tenant.tax_mode, v_tax_amount,
    v_total_amount, v_total_cogs, v_cash_received, v_change_amount,
    NULLIF(btrim(COALESCE(p_notes, '')), ''), v_user_id, v_cashier_name
  )
  RETURNING id, created_at INTO v_tx_id, v_created_at;

  -- 4. Insert items + potong stok produk + potong stok BAHAN BAKU (product_recipes)
  FOR v_item_row IN
    SELECT
      (elem->>'product_id')::uuid AS product_id,
      SUM((elem->>'qty')::integer)::integer AS qty
    FROM jsonb_array_elements(p_items) AS elem
    GROUP BY (elem->>'product_id')::uuid
    ORDER BY (elem->>'product_id')::uuid
  LOOP
    SELECT * INTO v_product
    FROM public.products
    WHERE id = v_item_row.product_id AND tenant_id = p_tenant_id;

    v_line_total := v_product.price * v_item_row.qty;
    v_line_cogs := v_product.cost_price * v_item_row.qty;

    INSERT INTO public.transaction_items (
      tenant_id, transaction_id, product_id,
      product_name_snapshot, product_sku_snapshot,
      qty, unit_price_snapshot, unit_cost_snapshot,
      line_total, line_cogs
    )
    VALUES (
      p_tenant_id, v_tx_id, v_product.id,
      v_product.name, v_product.sku,
      v_item_row.qty, v_product.price, v_product.cost_price,
      v_line_total, v_line_cogs
    );

    -- Potong stok produk jadi (bila track_stock aktif)
    IF v_product.track_stock THEN
      v_qty_after := v_product.stock_qty - v_item_row.qty;

      UPDATE public.products
      SET stock_qty = v_qty_after
      WHERE id = v_product.id;

      INSERT INTO public.stock_movements (
        tenant_id, product_id, type,
        qty_delta, qty_before, qty_after,
        unit_cost, reference_type, reference_id,
        reason, created_by
      )
      VALUES (
        p_tenant_id, v_product.id, 'out_sale',
        -v_item_row.qty, v_product.stock_qty, v_qty_after,
        v_product.cost_price, 'transaction', v_tx_id,
        'Penjualan ' || v_invoice_number, v_user_id
      );
    END IF;

    -- OTOMATIS potong stok BAHAN BAKU sesuai resep (product_recipes)
    FOR v_recipe_row IN
      SELECT pr.ingredient_id, pr.qty_used
      FROM public.product_recipes pr
      WHERE pr.tenant_id = p_tenant_id
        AND pr.product_id = v_product.id
      ORDER BY pr.ingredient_id
    LOOP
      SELECT * INTO v_ing
      FROM public.ingredients
      WHERE id = v_recipe_row.ingredient_id
        AND tenant_id = p_tenant_id
      FOR UPDATE;

      IF FOUND THEN
        v_ing_needed := v_recipe_row.qty_used * v_item_row.qty;
        v_ing_after := GREATEST(0, v_ing.stock_qty - v_ing_needed);
        v_ing_delta := v_ing_after - v_ing.stock_qty;

        UPDATE public.ingredients
        SET stock_qty = v_ing_after
        WHERE id = v_ing.id;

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
          v_ing.id,
          'out',
          v_ing_delta,
          v_ing.stock_qty,
          v_ing_after,
          v_ing.unit_cost,
          v_ing.unit_cost,
          'Terjual: ' || v_product.name || ' (' || v_item_row.qty || 'x) · ' || v_invoice_number,
          v_user_id
        );
      END IF;
    END LOOP;

    v_items_snapshot := v_items_snapshot || jsonb_build_object(
      'product_id', v_product.id,
      'name', v_product.name,
      'sku', v_product.sku,
      'qty', v_item_row.qty,
      'unit_price', v_product.price,
      'line_total', v_line_total
    );
  END LOOP;

  -- 5. Update total penjualan tunai shift aktif
  IF v_shift_id IS NOT NULL AND p_payment_method = 'cash' THEN
    UPDATE public.shifts
    SET cash_sales_total = cash_sales_total + v_total_amount
    WHERE id = v_shift_id;
  END IF;

  -- 6. Update agregat customers
  IF p_customer_id IS NOT NULL THEN
    UPDATE public.customers
    SET
      total_orders = total_orders + 1,
      total_spent = total_spent + v_total_amount,
      last_visit_at = now()
    WHERE id = p_customer_id AND tenant_id = p_tenant_id;
  END IF;

  RETURN jsonb_build_object(
    'id', v_tx_id,
    'invoice_number', v_invoice_number,
    'receipt_token', v_receipt_token,
    'created_at', v_created_at,
    'payment_method', p_payment_method,
    'subtotal', v_subtotal,
    'discount_type', v_discount_type,
    'discount_value', v_discount_value,
    'discount_amount', v_discount_amount,
    'tax_enabled', v_tenant.tax_enabled,
    'tax_name', v_tenant.tax_name,
    'tax_rate', v_tenant.tax_rate,
    'tax_mode', v_tenant.tax_mode,
    'tax_amount', v_tax_amount,
    'total_amount', v_total_amount,
    'cash_received', v_cash_received,
    'change_amount', v_change_amount,
    'customer_name', v_cust_name_snap,
    'customer_phone', v_cust_phone_snap,
    'cashier_name', v_cashier_name,
    'items', v_items_snapshot
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_pos_transaction(uuid, jsonb, text, bigint, text, numeric, uuid, text, text, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_pos_transaction(uuid, jsonb, text, bigint, text, numeric, uuid, text, text, uuid, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
