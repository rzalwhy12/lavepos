-- =============================================================================
-- LavePOS — 0011: Hapus Akun User oleh Super Admin (dengan Audit Log)
-- =============================================================================
-- 1. Mengubah FK user pada tabel transaksi/shift/pengeluaran menjadi ON DELETE SET NULL
--    agar penghapusan akun user TIDAK merusak riwayat transaksi usaha.
-- 2. RPC `admin_delete_user(p_target_user_id uuid)` khusus `superadmin`:
--    - Menolak role `support` dan user biasa
--    - Tidak bisa menghapus diri sendiri atau sesama platform_admin
--    - Mencatat penghapusan ke `platform_audit_logs`
-- =============================================================================

-- Izinkan nilai NULL pada jejak user agar laporan transaksi lama tetap utuh
ALTER TABLE public.shifts
  ALTER COLUMN opened_by DROP NOT NULL;

ALTER TABLE public.shifts
  DROP CONSTRAINT IF EXISTS shifts_opened_by_fkey,
  ADD CONSTRAINT shifts_opened_by_fkey
    FOREIGN KEY (opened_by) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.shifts
  DROP CONSTRAINT IF EXISTS shifts_closed_by_fkey,
  ADD CONSTRAINT shifts_closed_by_fkey
    FOREIGN KEY (closed_by) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.transactions
  ALTER COLUMN created_by DROP NOT NULL;

ALTER TABLE public.transactions
  DROP CONSTRAINT IF EXISTS transactions_created_by_fkey,
  ADD CONSTRAINT transactions_created_by_fkey
    FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.expenses
  ALTER COLUMN created_by DROP NOT NULL;

ALTER TABLE public.expenses
  DROP CONSTRAINT IF EXISTS expenses_created_by_fkey,
  ADD CONSTRAINT expenses_created_by_fkey
    FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.stock_movements
  DROP CONSTRAINT IF EXISTS stock_movements_created_by_fkey,
  ADD CONSTRAINT stock_movements_created_by_fkey
    FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.ingredient_movements
  DROP CONSTRAINT IF EXISTS ingredient_movements_created_by_fkey,
  ADD CONSTRAINT ingredient_movements_created_by_fkey
    FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;

-- Pastikan trigger last-owner mengizinkan cascade delete saat superadmin menghapus user
CREATE OR REPLACE FUNCTION public.prevent_last_owner_removal()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_other_owners integer;
BEGIN
  -- Izinkan penghapusan penuh saat dijalankan oleh RPC superadmin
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

-- RPC khusus Super Admin untuk menghapus akun user secara permanen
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

  DELETE FROM auth.users WHERE id = p_target_user_id;

  -- Catat audit log
  PERFORM public.log_platform_action(
    'delete_user',
    'auth_user',
    p_target_user_id::text,
    jsonb_build_object('deleted_email', v_target_email)
  );

  RETURN jsonb_build_object(
    'ok', true,
    'deleted_user_id', p_target_user_id,
    'deleted_email', v_target_email
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_delete_user(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_user(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
