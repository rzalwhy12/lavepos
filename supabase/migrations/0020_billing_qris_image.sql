-- =============================================================================
-- LavePOS — 0020: Upload Gambar QRIS Pembayaran oleh Super Admin
-- =============================================================================
-- 1. Menambah kolom `qris_image_url` pada `public.platform_billing_settings`.
-- 2. Membuat bucket publik `platform-assets` (JPG/PNG/WebP maks. 4 MB) agar
--    gambar QRIS dapat dilihat oleh semua tenant, sedangkan upload/update/hapus
--    hanya diizinkan untuk `superadmin`.
-- 3. Memperbarui RPC `admin_update_billing_settings` agar mendukung
--    `p_qris_image_url`.
-- =============================================================================

ALTER TABLE public.platform_billing_settings
  ADD COLUMN IF NOT EXISTS qris_image_url text;

-- Bucket publik khusus aset platform (termasuk QRIS pembayaran)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'platform-assets',
  'platform-assets',
  true,
  4194304,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "platform_assets_public_select" ON storage.objects;
DROP POLICY IF EXISTS "platform_assets_insert_superadmin" ON storage.objects;
DROP POLICY IF EXISTS "platform_assets_update_superadmin" ON storage.objects;
DROP POLICY IF EXISTS "platform_assets_delete_superadmin" ON storage.objects;

CREATE POLICY "platform_assets_public_select" ON storage.objects
  FOR SELECT
  USING (bucket_id = 'platform-assets');

CREATE POLICY "platform_assets_insert_superadmin" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'platform-assets'
    AND public.get_platform_admin_role() = 'superadmin'
  );

CREATE POLICY "platform_assets_update_superadmin" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'platform-assets'
    AND public.get_platform_admin_role() = 'superadmin'
  )
  WITH CHECK (
    bucket_id = 'platform-assets'
    AND public.get_platform_admin_role() = 'superadmin'
  );

CREATE POLICY "platform_assets_delete_superadmin" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'platform-assets'
    AND public.get_platform_admin_role() = 'superadmin'
  );

-- Hapus overload lama 4 argumen agar tidak bentrok dengan versi 5 argumen
DROP FUNCTION IF EXISTS public.admin_update_billing_settings(text, text, text, text);

CREATE OR REPLACE FUNCTION public.admin_update_billing_settings(
  p_bank_name text,
  p_account_number text,
  p_account_holder text,
  p_instructions text,
  p_qris_image_url text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR public.get_platform_admin_role() IS DISTINCT FROM 'superadmin' THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Super Admin yang dapat mengubah info pembayaran.';
  END IF;

  INSERT INTO public.platform_billing_settings (
    id,
    bank_name,
    account_number,
    account_holder,
    instructions,
    qris_image_url,
    updated_at
  )
  VALUES (
    1,
    COALESCE(NULLIF(btrim(p_bank_name), ''), 'Transfer Bank / QRIS'),
    COALESCE(NULLIF(btrim(p_account_number), ''), '-'),
    COALESCE(NULLIF(btrim(p_account_holder), ''), 'Admin LavePOS'),
    COALESCE(NULLIF(btrim(p_instructions), ''), ''),
    NULLIF(btrim(COALESCE(p_qris_image_url, '')), ''),
    now()
  )
  ON CONFLICT (id) DO UPDATE SET
    bank_name = EXCLUDED.bank_name,
    account_number = EXCLUDED.account_number,
    account_holder = EXCLUDED.account_holder,
    instructions = EXCLUDED.instructions,
    qris_image_url = EXCLUDED.qris_image_url,
    updated_at = now();

  PERFORM public.log_platform_action(
    'update_billing_settings',
    'platform_billing',
    '1',
    jsonb_build_object(
      'bank_name', p_bank_name,
      'account_number', p_account_number,
      'account_holder', p_account_holder,
      'has_qris', (NULLIF(btrim(COALESCE(p_qris_image_url, '')), '') IS NOT NULL)
    )
  );

  RETURN jsonb_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_billing_settings(text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_billing_settings(text, text, text, text, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
