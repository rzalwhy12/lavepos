-- =============================================================================
-- LavePOS — 0013: Hapus Usaha Jika Pemilik Tunggal (Sole Owner) Dihapus
-- =============================================================================
-- Memperbarui RPC `admin_delete_user(p_target_user_id uuid)`:
--   - Jika user adalah satu-satunya owner aktif pada suatu usaha (tenant),
--     usaha tersebut ikut dihapus beserta seluruh datanya (ON DELETE CASCADE).
--   - Jika user hanya cashier/admin (atau ada owner lain yang aktif),
--     usaha tetap aman dan hanya akun user tersebut yang dihapus.
--   - Semua penghapusan dicatat di `platform_audit_logs`.
-- =============================================================================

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

  -- Aktifkan bypass trigger last-owner hanya untuk transaksi ini
  PERFORM set_config('lavepos.bypass_last_owner', '1', true);

  -- Cari & hapus semua usaha (tenant) di mana user ini adalah satu-satunya owner aktif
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

    -- Menghapus tenant otomatis menghapus products, stock, ingredients,
    -- recipes, customers, transactions, expenses, subscriptions, dll (CASCADE)
    DELETE FROM public.tenants WHERE id = v_tenant_row.id;
  END LOOP;

  -- Hapus akun user dari auth.users
  DELETE FROM auth.users WHERE id = p_target_user_id;

  -- Catat di audit log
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

REVOKE ALL ON FUNCTION public.admin_delete_user(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_user(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
