-- =============================================================================
-- LavePOS — 0009: Role Bertingkat (Platform vs Tenant) + Audit Logs
-- =============================================================================
-- 1. Menambah kolom `role` ('superadmin' | 'support') ke `platform_admins`
-- 2. Membuat tabel `platform_audit_logs` untuk mencatat aksi Admin Developer
-- 3. Membuat helper SQL terpisah:
--      - public.get_platform_admin_role()
--      - public.get_user_tenant_role(p_tenant_id uuid)
-- 4. Trigger pencegah penghapusan / penurunan role OWNER terakhir per tenant
-- 5. RPC khusus Owner untuk kelola anggota tenant (tenant_members)
-- 6. RPC khusus Admin Developer untuk melihat daftar user & system logs
-- =============================================================================

-- 1. Tambah role di platform_admins (terpisah tegas dari tenant_members)
ALTER TABLE public.platform_admins
  ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'superadmin'
    CHECK (role IN ('superadmin', 'support'));

-- 2. Tabel System / Audit Logs untuk Admin Developer
CREATE TABLE IF NOT EXISTS public.platform_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  admin_email text,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_platform_audit_logs_created
  ON public.platform_audit_logs(created_at DESC);

ALTER TABLE public.platform_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "platform_audit_logs_select_admin" ON public.platform_audit_logs;
CREATE POLICY "platform_audit_logs_select_admin" ON public.platform_audit_logs
  FOR SELECT TO authenticated
  USING (public.is_platform_admin());

-- 3. Helper SQL terpisah untuk Level Platform & Level Tenant
CREATE OR REPLACE FUNCTION public.get_platform_admin_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT pa.role
  FROM public.platform_admins pa
  WHERE pa.user_id = auth.uid()
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.get_user_tenant_role(p_tenant_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT tm.role
  FROM public.tenant_members tm
  WHERE tm.tenant_id = p_tenant_id
    AND tm.user_id = auth.uid()
    AND tm.is_active = true
  LIMIT 1;
$$;

-- Helper internal pencatat audit log
CREATE OR REPLACE FUNCTION public.log_platform_action(
  p_action text,
  p_target_type text,
  p_target_id text,
  p_details jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text;
BEGIN
  SELECT email INTO v_email FROM auth.users WHERE id = auth.uid();
  INSERT INTO public.platform_audit_logs (
    admin_user_id, admin_email, action, target_type, target_id, details
  )
  VALUES (
    auth.uid(), v_email, p_action, p_target_type, p_target_id, COALESCE(p_details, '{}'::jsonb)
  );
END;
$$;

-- 4. Trigger cegah penghapusan atau penurunan role OWNER terakhir
CREATE OR REPLACE FUNCTION public.prevent_last_owner_removal()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_other_owners integer;
BEGIN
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

DROP TRIGGER IF EXISTS trg_prevent_last_owner_removal ON public.tenant_members;
CREATE TRIGGER trg_prevent_last_owner_removal
  BEFORE UPDATE OR DELETE ON public.tenant_members
  FOR EACH ROW EXECUTE FUNCTION public.prevent_last_owner_removal();

-- Perketat RLS tenants: hanya OWNER yang boleh mengubah pengaturan usaha/pajak
DROP POLICY IF EXISTS "tenants_update_admin" ON public.tenants;
CREATE POLICY "tenants_update_owner" ON public.tenants
  FOR UPDATE TO authenticated
  USING (public.get_user_tenant_role(id) = 'owner')
  WITH CHECK (public.get_user_tenant_role(id) = 'owner');

-- Perketat RLS expenses: owner & admin boleh CRUD; cashier tidak boleh
DROP POLICY IF EXISTS "expenses_select_member" ON public.expenses;
CREATE POLICY "expenses_select_admin" ON public.expenses
  FOR SELECT TO authenticated
  USING (public.has_tenant_role(tenant_id, ARRAY['owner', 'admin']));

-- 5. RPC khusus Owner untuk kelola anggota tenant
CREATE OR REPLACE FUNCTION public.owner_update_member(
  p_tenant_id uuid,
  p_member_id uuid,
  p_role text,
  p_is_active boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR public.get_user_tenant_role(p_tenant_id) <> 'owner' THEN
    RAISE EXCEPTION 'Hanya Pemilik (owner) yang dapat mengelola anggota tim.';
  END IF;

  IF p_role NOT IN ('owner', 'admin', 'cashier') THEN
    RAISE EXCEPTION 'Role anggota tidak valid.';
  END IF;

  UPDATE public.tenant_members
  SET
    role = p_role,
    is_active = p_is_active
  WHERE id = p_member_id
    AND tenant_id = p_tenant_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Anggota tidak ditemukan.';
  END IF;

  RETURN jsonb_build_object('ok', true, 'member_id', p_member_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.owner_delete_member(
  p_tenant_id uuid,
  p_member_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_target_user uuid;
BEGIN
  IF auth.uid() IS NULL OR public.get_user_tenant_role(p_tenant_id) <> 'owner' THEN
    RAISE EXCEPTION 'Hanya Pemilik (owner) yang dapat menghapus anggota tim.';
  END IF;

  SELECT user_id INTO v_target_user
  FROM public.tenant_members
  WHERE id = p_member_id AND tenant_id = p_tenant_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Anggota tidak ditemukan.';
  END IF;

  IF v_target_user = auth.uid() THEN
    RAISE EXCEPTION 'Anda tidak dapat menghapus akun Anda sendiri.';
  END IF;

  DELETE FROM public.tenant_members
  WHERE id = p_member_id AND tenant_id = p_tenant_id;

  RETURN jsonb_build_object('ok', true, 'member_id', p_member_id);
END;
$$;

-- 6. RPC Admin Developer: daftar semua user & system audit logs
CREATE OR REPLACE FUNCTION public.admin_get_users_and_logs()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_users jsonb;
  v_logs jsonb;
  v_role text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Akses ditolak: khusus Admin Developer.';
  END IF;

  v_role := public.get_platform_admin_role();

  SELECT COALESCE(
    jsonb_agg(u_row ORDER BY (u_row->>'created_at') DESC),
    '[]'::jsonb
  )
  INTO v_users
  FROM (
    SELECT jsonb_build_object(
      'user_id', u.id,
      'email', u.email,
      'created_at', u.created_at,
      'last_sign_in_at', u.last_sign_in_at,
      'is_platform_admin', (pa.user_id IS NOT NULL),
      'platform_role', pa.role,
      'memberships', COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'tenant_id', tm.tenant_id,
            'tenant_name', t.name,
            'role', tm.role,
            'is_active', tm.is_active
          )
        )
        FROM public.tenant_members tm
        JOIN public.tenants t ON t.id = tm.tenant_id
        WHERE tm.user_id = u.id
      ), '[]'::jsonb)
    ) AS u_row
    FROM auth.users u
    LEFT JOIN public.platform_admins pa ON pa.user_id = u.id
    LIMIT 200
  ) s;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', l.id,
        'admin_email', l.admin_email,
        'action', l.action,
        'target_type', l.target_type,
        'target_id', l.target_id,
        'details', l.details,
        'created_at', l.created_at
      ) ORDER BY l.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_logs
  FROM (
    SELECT * FROM public.platform_audit_logs
    ORDER BY created_at DESC
    LIMIT 100
  ) l;

  RETURN jsonb_build_object(
    'admin_role', v_role,
    'users', v_users,
    'logs', v_logs
  );
END;
$$;

-- Perbarui admin_update_subscription agar otomatis mencatat audit log
CREATE OR REPLACE FUNCTION public.admin_update_subscription(
  p_tenant_id uuid,
  p_plan_id uuid,
  p_status text,
  p_trial_ends_at timestamptz DEFAULT NULL,
  p_current_period_end timestamptz DEFAULT NULL,
  p_grace_until timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Akses ditolak: khusus Admin Developer.';
  END IF;

  IF p_status NOT IN ('trialing', 'active', 'past_due', 'canceled', 'expired') THEN
    RAISE EXCEPTION 'Status langganan tidak valid.';
  END IF;

  INSERT INTO public.subscriptions (
    tenant_id, plan_id, status, trial_ends_at, current_period_end, grace_until, canceled_at
  )
  VALUES (
    p_tenant_id,
    p_plan_id,
    p_status,
    p_trial_ends_at,
    p_current_period_end,
    p_grace_until,
    CASE WHEN p_status = 'canceled' THEN now() ELSE NULL END
  )
  ON CONFLICT (tenant_id) DO UPDATE SET
    plan_id = EXCLUDED.plan_id,
    status = EXCLUDED.status,
    trial_ends_at = EXCLUDED.trial_ends_at,
    current_period_end = EXCLUDED.current_period_end,
    grace_until = EXCLUDED.grace_until,
    canceled_at = CASE WHEN EXCLUDED.status = 'canceled' THEN now() ELSE NULL END,
    updated_at = now();

  PERFORM public.log_platform_action(
    'update_subscription',
    'tenant',
    p_tenant_id::text,
    jsonb_build_object('plan_id', p_plan_id, 'status', p_status, 'current_period_end', p_current_period_end)
  );

  RETURN jsonb_build_object('ok', true, 'tenant_id', p_tenant_id);
END;
$$;

-- Hak akses ketat
REVOKE ALL ON FUNCTION public.get_platform_admin_role() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_user_tenant_role(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.log_platform_action(text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.owner_update_member(uuid, uuid, text, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.owner_delete_member(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_get_users_and_logs() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_platform_admin_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_user_tenant_role(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_update_member(uuid, uuid, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_delete_member(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_users_and_logs() TO authenticated;

NOTIFY pgrst, 'reload schema';
