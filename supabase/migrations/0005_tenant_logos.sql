-- =============================================================================
-- LavePOS — 0005: Tenant / Business Logo Upload (Supabase Storage + Receipt)
-- =============================================================================
-- Kolom `tenants.logo_url` sudah tersedia sejak 0001_initial_schema.sql.
-- Migrasi ini:
--   1. Membuat bucket publik `tenant-logos` (maks. 2MB, JPG/PNG/WebP)
--   2. Memasang RLS berbasis folder `<tenant_id>/...` (khusus owner/admin)
--   3. Memperbarui RPC `get_public_receipt` agar menyertakan `logo_url` usaha
-- =============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'tenant-logos',
  'tenant-logos',
  true,
  2097152,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "tenant_logos_public_select" ON storage.objects;
DROP POLICY IF EXISTS "tenant_logos_insert_admin" ON storage.objects;
DROP POLICY IF EXISTS "tenant_logos_update_admin" ON storage.objects;
DROP POLICY IF EXISTS "tenant_logos_delete_admin" ON storage.objects;

CREATE POLICY "tenant_logos_public_select" ON storage.objects
  FOR SELECT
  USING (bucket_id = 'tenant-logos');

CREATE POLICY "tenant_logos_insert_admin" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'tenant-logos'
    AND (storage.foldername(name))[1] IS NOT NULL
    AND public.has_tenant_role(
      ((storage.foldername(name))[1])::uuid,
      ARRAY['owner', 'admin']
    )
  );

CREATE POLICY "tenant_logos_update_admin" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'tenant-logos'
    AND (storage.foldername(name))[1] IS NOT NULL
    AND public.has_tenant_role(
      ((storage.foldername(name))[1])::uuid,
      ARRAY['owner', 'admin']
    )
  )
  WITH CHECK (
    bucket_id = 'tenant-logos'
    AND (storage.foldername(name))[1] IS NOT NULL
    AND public.has_tenant_role(
      ((storage.foldername(name))[1])::uuid,
      ARRAY['owner', 'admin']
    )
  );

CREATE POLICY "tenant_logos_delete_admin" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'tenant-logos'
    AND (storage.foldername(name))[1] IS NOT NULL
    AND public.has_tenant_role(
      ((storage.foldername(name))[1])::uuid,
      ARRAY['owner', 'admin']
    )
  );

-- Perbarui get_public_receipt agar menyertakan logo_url usaha
CREATE OR REPLACE FUNCTION public.get_public_receipt(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tx public.transactions%ROWTYPE;
  v_tenant public.tenants%ROWTYPE;
  v_items jsonb;
BEGIN
  IF p_token IS NULL OR char_length(btrim(p_token)) < 16 THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_tx
  FROM public.transactions
  WHERE receipt_token = btrim(p_token)
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_tenant
  FROM public.tenants
  WHERE id = v_tx.tenant_id
  LIMIT 1;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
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
  INTO v_items
  FROM public.transaction_items ti
  WHERE ti.transaction_id = v_tx.id;

  RETURN jsonb_build_object(
    'invoice_number', v_tx.invoice_number,
    'receipt_token', v_tx.receipt_token,
    'status', v_tx.status,
    'created_at', v_tx.created_at,
    'payment_method', v_tx.payment_method,
    'subtotal', v_tx.subtotal,
    'discount_type', v_tx.discount_type,
    'discount_value', v_tx.discount_value,
    'discount_amount', v_tx.discount_amount,
    'tax_enabled', v_tx.tax_enabled_snapshot,
    'tax_name', v_tx.tax_name_snapshot,
    'tax_rate', v_tx.tax_rate_snapshot,
    'tax_mode', v_tx.tax_mode_snapshot,
    'tax_amount', v_tx.tax_amount,
    'total_amount', v_tx.total_amount,
    'cash_received', v_tx.cash_received,
    'change_amount', v_tx.change_amount,
    'customer_name', v_tx.customer_name_snapshot,
    'customer_phone', v_tx.customer_phone_snapshot,
    'cashier_name', v_tx.cashier_name_snapshot,
    'notes', v_tx.notes,
    'business', jsonb_build_object(
      'name', v_tenant.name,
      'phone', v_tenant.phone,
      'address', v_tenant.address,
      'logo_url', v_tenant.logo_url,
      'receipt_footer', v_tenant.receipt_footer
    ),
    'items', v_items
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_public_receipt(text) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
