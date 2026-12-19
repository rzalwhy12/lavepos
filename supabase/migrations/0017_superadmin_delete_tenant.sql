-- =============================================================================
-- LavePOS — 0017: Hapus Usaha (Tenant) oleh Super Admin + Audit Log
-- =============================================================================
-- Membuat RPC `public.admin_delete_tenant(p_tenant_id, p_delete_orphan_owners)`:
--   - Hanya dapat dipanggil oleh Admin Developer dengan role `superadmin`.
--   - Menghapus `product_recipes` terlebih dahulu (mencegah konflik FK RESTRICT
--     terhadap `ingredients`), lalu menghapus `public.tenants` beserta seluruh
--     data turunan (anggota, produk, stok, bahan baku, pelanggan, transaksi,
--     pengeluaran, langganan, undangan) melalui ON DELETE CASCADE.
--   - Opsional: jika `p_delete_orphan_owners = true`, ikut menghapus akun
--     Pemilik (owner) yang tidak memiliki usaha lain dan bukan Admin Developer.
--   - Mencatat aktivitas penghapusan ke `public.platform_audit_logs`.
-- =============================================================================

-- Pastikan trigger last-owner mendukung bypass transaksi khusus RPC Super Admin
CREATE OR REPLACE FUNCTION public.prevent_last_owner_removal()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_other_owners integer;
BEGIN
  IF current_setting('lavepos.bypass_last_owner', true) = '1' THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.role = 'owner' AND OLD.is_active = true THEN
    IF TG_OP = 'DELETE' OR NEW.role <> 'owner' OR NEW.is_active = false THEN
      SELECT count(*)::int INTO v_other_owners
      FROM public.tenant_members
      WHERE tenant_id = OLD.tenant_id
        AND role = 'owner'
        AND is_active = true
        AND id <> OLD.id;

      IF v_other_owners = 0 THEN
        RAISE EXCEPTION 'Tidak dapat menghapus atau menurunkan role Pemilik (owner) terakhir di usaha ini.';
      END IF;
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

-- RPC khusus Super Admin untuk menghapus usaha (tenant) secara permanen
CREATE OR REPLACE FUNCTION public.admin_delete_tenant(
  p_tenant_id uuid,
  p_delete_orphan_owners boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_role text;
  v_tenant_name text;
  v_tenant_slug text;
  v_orphan_owner_ids uuid[] := ARRAY[]::uuid[];
  v_deleted_owners jsonb := '[]'::jsonb;
  v_owner_rec record;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sesi berakhir. Silakan login kembali.';
  END IF;

  v_caller_role := public.get_platform_admin_role();
  IF v_caller_role IS DISTINCT FROM 'superadmin' THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Super Admin yang dapat menghapus usaha.';
  END IF;

  SELECT name, slug
  INTO v_tenant_name, v_tenant_slug
  FROM public.tenants
  WHERE id = p_tenant_id;

  IF v_tenant_name IS NULL THEN
    RAISE EXCEPTION 'Usaha tidak ditemukan atau sudah dihapus.';
  END IF;

  -- Kumpulkan daftar owner yang hanya memiliki usaha ini (jika opsi diaktifkan)
  IF COALESCE(p_delete_orphan_owners, false) THEN
    SELECT COALESCE(array_agg(DISTINCT tm.user_id), ARRAY[]::uuid[])
    INTO v_orphan_owner_ids
    FROM public.tenant_members tm
    WHERE tm.tenant_id = p_tenant_id
      AND tm.role = 'owner'
      AND tm.user_id <> auth.uid()
      AND NOT EXISTS (
        SELECT 1 FROM public.platform_admins pa WHERE pa.user_id = tm.user_id
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public.tenant_members other_tm
        WHERE other_tm.user_id = tm.user_id
          AND other_tm.tenant_id <> p_tenant_id
      );
  END IF;

  -- Aktifkan bypass trigger last-owner hanya untuk transaksi ini
  PERFORM set_config('lavepos.bypass_last_owner', '1', true);

  -- Hapus komposisi resep lebih dulu agar tidak terhalang ON DELETE RESTRICT ingredients
  DELETE FROM public.product_recipes WHERE tenant_id = p_tenant_id;

  -- Hapus usaha (otomatis CASCADE ke seluruh tabel bisnis tenant_id ini)
  DELETE FROM public.tenants WHERE id = p_tenant_id;

  -- Opsional: hapus akun user owner yang tidak punya usaha lain
  IF array_length(v_orphan_owner_ids, 1) IS NOT NULL THEN
    FOR v_owner_rec IN
      SELECT id, email
      FROM auth.users
      WHERE id = ANY(v_orphan_owner_ids)
    LOOP
      v_deleted_owners := v_deleted_owners || jsonb_build_object(
        'user_id', v_owner_rec.id,
        'email', v_owner_rec.email
      );
      DELETE FROM auth.users WHERE id = v_owner_rec.id;
    END LOOP;
  END IF;

  -- Catat aktivitas di platform_audit_logs
  PERFORM public.log_platform_action(
    'delete_tenant',
    'tenant',
    p_tenant_id::text,
    jsonb_build_object(
      'tenant_name', v_tenant_name,
      'slug', v_tenant_slug,
      'deleted_orphan_owners', v_deleted_owners
    )
  );

  RETURN jsonb_build_object(
    'ok', true,
    'deleted_tenant_id', p_tenant_id,
    'deleted_tenant_name', v_tenant_name,
    'deleted_owners', v_deleted_owners
  );
END;
$$;

-- Perkuat juga admin_delete_user agar aman bila usaha punya product_recipes
CREATE OR REPLACE FUNCTION public.admin_delete_user(
  p_target_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_role text;
  v_target_email text;
  v_deleted_tenants jsonb := '[]'::jsonb;
  v_tenant_row record;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sesi berakhir. Silakan login kembali.';
  END IF;

  v_caller_role := public.get_platform_admin_role();
  IF v_caller_role IS DISTINCT FROM 'superadmin' THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Super Admin yang dapat menghapus akun user.';
  END IF;

  IF p_target_user_id = auth.uid() THEN
    RAISE EXCEPTION 'Anda tidak dapat menghapus akun Super Admin Anda sendiri.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.platform_admins WHERE user_id = p_target_user_id
  ) THEN
    RAISE EXCEPTION 'Tidak dapat menghapus sesama akun Admin Developer secara langsung.';
  END IF;

  SELECT email INTO v_target_email
  FROM auth.users
  WHERE id = p_target_user_id;

  IF v_target_email IS NULL THEN
    RAISE EXCEPTION 'Akun user tidak ditemukan.';
  END IF;

  PERFORM set_config('lavepos.bypass_last_owner', '1', true);

  FOR v_tenant_row IN
    SELECT t.id, t.name
    FROM public.tenants t
    JOIN public.tenant_members tm
      ON tm.tenant_id = t.id
     AND tm.user_id = p_target_user_id
     AND tm.role = 'owner'
     AND tm.is_active = true
    WHERE NOT EXISTS (
      SELECT 1
      FROM public.tenant_members other_owner
      WHERE other_owner.tenant_id = t.id
        AND other_owner.role = 'owner'
        AND other_owner.is_active = true
        AND other_owner.user_id <> p_target_user_id
    )
  LOOP
    v_deleted_tenants := v_deleted_tenants || jsonb_build_object(
      'id', v_tenant_row.id,
      'name', v_tenant_row.name
    );

    DELETE FROM public.product_recipes WHERE tenant_id = v_tenant_row.id;
    DELETE FROM public.tenants WHERE id = v_tenant_row.id;
  END LOOP;

  DELETE FROM auth.users WHERE id = p_target_user_id;

  PERFORM public.log_platform_action(
    'delete_user',
    'auth_user',
    p_target_user_id::text,
    jsonb_build_object(
      'deleted_email', v_target_email,
      'deleted_tenants', v_deleted_tenants
    )
  );

  RETURN jsonb_build_object(
    'ok', true,
    'deleted_user_id', p_target_user_id,
    'deleted_email', v_target_email,
    'deleted_tenants', v_deleted_tenants
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_delete_tenant(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_tenant(uuid, boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_delete_user(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_user(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
