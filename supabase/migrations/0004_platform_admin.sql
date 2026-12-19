-- =============================================================================
-- LavePOS — 0004: Platform / Developer Admin Console (/admin)
-- =============================================================================
-- Membuat sistem admin developer yang aman tanpa mengekspos SERVICE_ROLE_KEY:
--   1. Tabel `platform_admins` (hanya user terdaftar yang dapat mengakses /admin)
--   2. Function `is_platform_admin()`
--   3. RPC `admin_get_overview()` — pantau statistik global, semua tenant & paket
--   4. RPC `admin_update_subscription(...)` — ubah paket, status & masa aktif tenant
--   5. RPC `admin_update_plan(...)` — edit harga, limit & status paket langganan
--   6. RPC `admin_update_tenant(...)` — edit profil & pajak tenant
--
-- Setelah menjalankan migrasi ini, daftarkan akun developer Anda:
--   INSERT INTO public.platform_admins (user_id, email, note)
--   SELECT id, email, 'Developer utama'
--   FROM auth.users
--   WHERE email = 'lavepos@gmail.com'
--   ON CONFLICT (user_id) DO NOTHING;
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.platform_admins (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.platform_admins ENABLE ROW LEVEL SECURITY;

-- User hanya bisa melihat status admin miliknya sendiri
DROP POLICY IF EXISTS "platform_admins_select_self" ON public.platform_admins;
CREATE POLICY "platform_admins_select_self" ON public.platform_admins
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.platform_admins pa
    WHERE pa.user_id = auth.uid()
  );
$$;

-- -----------------------------------------------------------------------------
-- RPC 1: Overview global & daftar lengkap tenant + paket
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_get_overview()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_stats jsonb;
  v_tenants jsonb;
  v_plans jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Akses ditolak: halaman ini khusus Admin Developer.';
  END IF;

  SELECT jsonb_build_object(
    'total_tenants', (SELECT count(*)::int FROM public.tenants),
    'total_users', (SELECT count(DISTINCT user_id)::int FROM public.tenant_members),
    'total_products', (SELECT count(*)::int FROM public.products),
    'total_transactions', (SELECT count(*)::int FROM public.transactions WHERE status = 'paid'),
    'total_gmv', COALESCE((SELECT sum(total_amount)::bigint FROM public.transactions WHERE status = 'paid'), 0),
    'total_tax', COALESCE((SELECT sum(tax_amount)::bigint FROM public.transactions WHERE status = 'paid'), 0),
    'total_expenses', COALESCE((SELECT sum(amount)::bigint FROM public.expenses), 0),
    'active_subs', (SELECT count(*)::int FROM public.subscriptions WHERE status = 'active'),
    'trialing_subs', (SELECT count(*)::int FROM public.subscriptions WHERE status = 'trialing'),
    'past_due_subs', (SELECT count(*)::int FROM public.subscriptions WHERE status = 'past_due'),
    'expired_subs', (SELECT count(*)::int FROM public.subscriptions WHERE status IN ('expired', 'canceled')),
    'estimated_mrr', COALESCE((
      SELECT sum(p.price_monthly)::bigint
      FROM public.subscriptions s
      JOIN public.plans p ON p.id = s.plan_id
      WHERE s.status = 'active'
    ), 0)
  ) INTO v_stats;

  SELECT COALESCE(
    jsonb_agg(row_data ORDER BY (row_data->>'created_at') DESC),
    '[]'::jsonb
  )
  INTO v_tenants
  FROM (
    SELECT jsonb_build_object(
      'id', t.id,
      'name', t.name,
      'slug', t.slug,
      'phone', t.phone,
      'address', t.address,
      'tax_enabled', t.tax_enabled,
      'tax_name', t.tax_name,
      'tax_rate', t.tax_rate,
      'tax_mode', t.tax_mode,
      'created_at', t.created_at,
      'member_count', (SELECT count(*)::int FROM public.tenant_members tm WHERE tm.tenant_id = t.id AND tm.is_active = true),
      'product_count', (SELECT count(*)::int FROM public.products pr WHERE pr.tenant_id = t.id),
      'customer_count', (SELECT count(*)::int FROM public.customers cu WHERE cu.tenant_id = t.id),
      'tx_count', (SELECT count(*)::int FROM public.transactions tx WHERE tx.tenant_id = t.id AND tx.status = 'paid'),
      'gmv', COALESCE((SELECT sum(tx.total_amount)::bigint FROM public.transactions tx WHERE tx.tenant_id = t.id AND tx.status = 'paid'), 0),
      'subscription', CASE
        WHEN s.id IS NULL THEN NULL
        ELSE jsonb_build_object(
          'id', s.id,
          'plan_id', s.plan_id,
          'plan_code', p.code,
          'plan_name', p.name,
          'price_monthly', p.price_monthly,
          'status', s.status,
          'trial_ends_at', s.trial_ends_at,
          'current_period_end', s.current_period_end,
          'grace_until', s.grace_until
        )
      END
    ) AS row_data
    FROM public.tenants t
    LEFT JOIN public.subscriptions s ON s.tenant_id = t.id
    LEFT JOIN public.plans p ON p.id = s.plan_id
  ) sub;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'code', p.code,
        'name', p.name,
        'description', p.description,
        'price_monthly', p.price_monthly,
        'max_products', p.max_products,
        'max_members', p.max_members,
        'features', p.features,
        'is_active', p.is_active,
        'sort_order', p.sort_order
      ) ORDER BY p.sort_order ASC, p.name ASC
    ),
    '[]'::jsonb
  )
  INTO v_plans
  FROM public.plans p;

  RETURN jsonb_build_object(
    'stats', v_stats,
    'tenants', v_tenants,
    'plans', v_plans
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- RPC 2: Update langganan tenant (paket, status, masa aktif)
-- -----------------------------------------------------------------------------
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

  RETURN jsonb_build_object('ok', true, 'tenant_id', p_tenant_id);
END;
$$;

-- -----------------------------------------------------------------------------
-- RPC 3: Edit paket langganan (harga, batas produk/anggota, status aktif)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_update_plan(
  p_plan_id uuid,
  p_name text,
  p_description text,
  p_price_monthly bigint,
  p_max_products integer DEFAULT NULL,
  p_max_members integer DEFAULT NULL,
  p_is_active boolean DEFAULT true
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

  IF p_price_monthly < 0 THEN
    RAISE EXCEPTION 'Harga paket tidak boleh negatif.';
  END IF;

  UPDATE public.plans
  SET
    name = btrim(p_name),
    description = COALESCE(p_description, ''),
    price_monthly = p_price_monthly,
    max_products = p_max_products,
    max_members = p_max_members,
    is_active = p_is_active
  WHERE id = p_plan_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Paket tidak ditemukan.';
  END IF;

  RETURN jsonb_build_object('ok', true, 'plan_id', p_plan_id);
END;
$$;

-- -----------------------------------------------------------------------------
-- RPC 4: Edit profil & pengaturan pajak tenant
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_update_tenant(
  p_tenant_id uuid,
  p_name text,
  p_phone text DEFAULT NULL,
  p_address text DEFAULT NULL,
  p_tax_enabled boolean DEFAULT false,
  p_tax_name text DEFAULT 'PB1',
  p_tax_rate numeric DEFAULT 10,
  p_tax_mode text DEFAULT 'exclusive'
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

  IF p_tax_mode NOT IN ('exclusive', 'inclusive') THEN
    RAISE EXCEPTION 'Mode pajak tidak valid.';
  END IF;

  UPDATE public.tenants
  SET
    name = btrim(p_name),
    phone = public.normalize_wa_phone(p_phone),
    address = NULLIF(btrim(COALESCE(p_address, '')), ''),
    tax_enabled = p_tax_enabled,
    tax_name = COALESCE(NULLIF(btrim(p_tax_name), ''), 'Pajak'),
    tax_rate = GREATEST(0, LEAST(100, COALESCE(p_tax_rate, 0))),
    tax_mode = p_tax_mode
  WHERE id = p_tenant_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Usaha tidak ditemukan.';
  END IF;

  RETURN jsonb_build_object('ok', true, 'tenant_id', p_tenant_id);
END;
$$;

-- Kunci hak akses hanya untuk user authenticated (dicek internal is_platform_admin)
REVOKE ALL ON FUNCTION public.is_platform_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_get_overview() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_update_subscription(uuid, uuid, text, timestamptz, timestamptz, timestamptz) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_update_plan(uuid, text, text, bigint, integer, integer, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_update_tenant(uuid, text, text, text, boolean, text, numeric, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.is_platform_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_overview() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_subscription(uuid, uuid, text, timestamptz, timestamptz, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_plan(uuid, text, text, bigint, integer, integer, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_tenant(uuid, text, text, text, boolean, text, numeric, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
