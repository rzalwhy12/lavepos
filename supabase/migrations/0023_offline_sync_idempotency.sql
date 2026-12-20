-- =============================================================================
-- LavePOS — 0023: Idempotency Key untuk Sinkronisasi Transaksi Offline
-- =============================================================================
-- Menjamin transaksi yang dibuat saat offline lalu disinkronkan ulang (retry /
-- reconnect / double-tap) TIDAK pernah terduplikasi di server dan TIDAK memotong
-- stok dua kali.
-- =============================================================================

ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS client_offline_ref text;

CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_tenant_idempotency
  ON public.transactions (tenant_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL AND btrim(idempotency_key) <> '';

CREATE OR REPLACE FUNCTION public.sync_pos_transaction(
  p_tenant_id uuid,
  p_idempotency_key text,
  p_client_offline_ref text DEFAULT NULL,
  p_items jsonb DEFAULT '[]'::jsonb,
  p_payment_method text DEFAULT 'cash',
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
  v_key text := NULLIF(btrim(COALESCE(p_idempotency_key, '')), '');
  v_existing public.transactions%ROWTYPE;
  v_existing_items jsonb := '[]'::jsonb;
  v_result jsonb;
  v_new_tx_id uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Sesi berakhir. Silakan login kembali.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.tenant_members
    WHERE tenant_id = p_tenant_id
      AND user_id = v_user_id
      AND is_active = true
  ) THEN
    RAISE EXCEPTION 'Anda tidak memiliki akses ke usaha ini.';
  END IF;

  -- Jika idempotency_key sudah pernah masuk, kembalikan transaksi lama tanpa duplikasi
  IF v_key IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.transactions
    WHERE tenant_id = p_tenant_id
      AND idempotency_key = v_key
    LIMIT 1;

    IF FOUND THEN
      SELECT COALESCE(
        jsonb_agg(
          jsonb_build_object(
            'product_id', ti.product_id,
            'name', ti.product_name_snapshot,
            'sku', ti.product_sku_snapshot,
            'qty', ti.qty,
            'unit_price', ti.unit_price_snapshot,
            'line_total', ti.line_total
          )
          ORDER BY ti.created_at ASC, ti.id ASC
        ),
        '[]'::jsonb
      )
      INTO v_existing_items
      FROM public.transaction_items ti
      WHERE ti.transaction_id = v_existing.id;

      RETURN jsonb_build_object(
        'already_synced', true,
        'id', v_existing.id,
        'invoice_number', v_existing.invoice_number,
        'receipt_token', v_existing.receipt_token,
        'created_at', v_existing.created_at,
        'payment_method', v_existing.payment_method,
        'subtotal', v_existing.subtotal,
        'discount_type', v_existing.discount_type,
        'discount_value', v_existing.discount_value,
        'discount_amount', v_existing.discount_amount,
        'tax_enabled', v_existing.tax_enabled_snapshot,
        'tax_name', v_existing.tax_name_snapshot,
        'tax_rate', v_existing.tax_rate_snapshot,
        'tax_mode', v_existing.tax_mode_snapshot,
        'tax_amount', v_existing.tax_amount,
        'total_amount', v_existing.total_amount,
        'cash_received', v_existing.cash_received,
        'change_amount', v_existing.change_amount,
        'customer_name', v_existing.customer_name_snapshot,
        'customer_phone', v_existing.customer_phone_snapshot,
        'cashier_name', v_existing.cashier_name_snapshot,
        'items', v_existing_items
      );
    END IF;
  END IF;

  -- Jalankan transaksi atomik utama (memvalidasi langganan, stok, HPP, pajak & bahan baku)
  v_result := public.create_pos_transaction(
    p_tenant_id := p_tenant_id,
    p_items := p_items,
    p_payment_method := p_payment_method,
    p_cash_received := p_cash_received,
    p_discount_type := p_discount_type,
    p_discount_value := p_discount_value,
    p_customer_id := p_customer_id,
    p_customer_name := p_customer_name,
    p_customer_phone := p_customer_phone,
    p_shift_id := p_shift_id,
    p_notes := p_notes
  );

  v_new_tx_id := (v_result->>'id')::uuid;

  UPDATE public.transactions
  SET
    idempotency_key = v_key,
    client_offline_ref = NULLIF(btrim(COALESCE(p_client_offline_ref, '')), '')
  WHERE id = v_new_tx_id
    AND tenant_id = p_tenant_id;

  RETURN v_result || jsonb_build_object('already_synced', false);
END;
$$;

REVOKE ALL ON FUNCTION public.sync_pos_transaction(uuid, text, text, jsonb, text, bigint, text, numeric, uuid, text, text, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_pos_transaction(uuid, text, text, jsonb, text, bigint, text, numeric, uuid, text, text, uuid, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
