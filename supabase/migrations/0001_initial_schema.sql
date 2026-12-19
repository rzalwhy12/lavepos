-- =============================================================================
-- LavePOS — Initial Multi-Tenant SaaS Schema (PostgreSQL + Supabase RLS)
-- =============================================================================
-- Covers:
--   1. tenants, tenant_members, plans, subscriptions
--   2. categories, products, customers, shifts
--   3. transactions, transaction_items, stock_movements, expenses
--   4. Helper functions & Row-Level Security (RLS) on every business table
--   5. Transactional RPCs:
--        - create_tenant_onboarding
--        - create_pos_transaction
--        - adjust_product_stock
--        - get_public_receipt
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- Utility Functions
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.normalize_wa_phone(p_phone text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_digits text;
BEGIN
  IF p_phone IS NULL OR btrim(p_phone) = '' THEN
    RETURN NULL;
  END IF;

  v_digits := regexp_replace(p_phone, '[^0-9]', '', 'g');

  IF v_digits = '' THEN
    RETURN NULL;
  END IF;

  IF v_digits LIKE '0%' THEN
    RETURN '62' || substring(v_digits FROM 2);
  ELSIF v_digits LIKE '620%' THEN
    RETURN '62' || substring(v_digits FROM 4);
  ELSIF v_digits LIKE '62%' THEN
    RETURN v_digits;
  ELSIF v_digits LIKE '8%' THEN
    RETURN '62' || v_digits;
  END IF;

  RETURN v_digits;
END;
$$;

-- -----------------------------------------------------------------------------
-- 1. Core SaaS Tables: plans, tenants, tenant_members, subscriptions
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  price_monthly bigint NOT NULL CHECK (price_monthly >= 0),
  max_products integer,
  max_members integer,
  features jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.tenants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(btrim(name)) >= 2),
  slug text NOT NULL UNIQUE,
  phone text,
  address text,
  logo_url text,
  receipt_footer text NOT NULL DEFAULT 'Terima kasih sudah berbelanja! Simpan nota ini sebagai bukti pembayaran.',
  -- Pengaturan pajak sederhana per usaha
  tax_enabled boolean NOT NULL DEFAULT false,
  tax_name text NOT NULL DEFAULT 'PB1',
  tax_rate numeric(5,2) NOT NULL DEFAULT 10.00 CHECK (tax_rate >= 0 AND tax_rate <= 100),
  tax_mode text NOT NULL DEFAULT 'exclusive' CHECK (tax_mode IN ('exclusive', 'inclusive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.tenant_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL DEFAULT 'Anggota',
  role text NOT NULL CHECK (role IN ('owner', 'admin', 'cashier')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL UNIQUE REFERENCES public.tenants(id) ON DELETE CASCADE,
  plan_id uuid NOT NULL REFERENCES public.plans(id),
  status text NOT NULL CHECK (status IN ('trialing', 'active', 'past_due', 'canceled', 'expired')),
  trial_ends_at timestamptz,
  current_period_start timestamptz NOT NULL DEFAULT now(),
  current_period_end timestamptz,
  grace_until timestamptz,
  canceled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 2. Operational Tables: categories, products, customers, shifts
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) >= 1),
  color text NOT NULL DEFAULT 'emerald',
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, name)
);

CREATE TABLE IF NOT EXISTS public.products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  category_id uuid REFERENCES public.categories(id) ON DELETE SET NULL,
  sku text,
  name text NOT NULL CHECK (char_length(btrim(name)) >= 1),
  price bigint NOT NULL CHECK (price >= 0),
  cost_price bigint NOT NULL DEFAULT 0 CHECK (cost_price >= 0),
  stock_qty integer NOT NULL DEFAULT 0,
  low_stock_threshold integer NOT NULL DEFAULT 5 CHECK (low_stock_threshold >= 0),
  track_stock boolean NOT NULL DEFAULT true,
  is_active boolean NOT NULL DEFAULT true,
  color_tag text NOT NULL DEFAULT 'emerald',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_products_tenant_sku
  ON public.products (tenant_id, lower(sku))
  WHERE sku IS NOT NULL AND btrim(sku) <> '';

CREATE TABLE IF NOT EXISTS public.customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) >= 1),
  phone_raw text,
  phone_normalized text,
  email text,
  tags text[] NOT NULL DEFAULT '{}'::text[],
  notes text,
  total_orders integer NOT NULL DEFAULT 0 CHECK (total_orders >= 0),
  total_spent bigint NOT NULL DEFAULT 0 CHECK (total_spent >= 0),
  last_visit_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_tenant_phone
  ON public.customers (tenant_id, phone_normalized)
  WHERE phone_normalized IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  opened_by uuid NOT NULL REFERENCES auth.users(id),
  closed_by uuid REFERENCES auth.users(id),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  opening_cash bigint NOT NULL DEFAULT 0 CHECK (opening_cash >= 0),
  closing_cash bigint CHECK (closing_cash IS NULL OR closing_cash >= 0),
  expected_cash bigint,
  cash_sales_total bigint NOT NULL DEFAULT 0,
  notes text,
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 3. Ledger Tables: transactions, transaction_items, stock_movements, expenses
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  shift_id uuid REFERENCES public.shifts(id) ON DELETE SET NULL,
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  -- Snapshot identitas customer (tetap utuh walau data customer berubah/dihapus)
  customer_name_snapshot text,
  customer_phone_snapshot text,
  -- Identitas transaksi & token nota publik
  invoice_number text NOT NULL,
  receipt_token text NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(16), 'hex'),
  status text NOT NULL DEFAULT 'paid' CHECK (status IN ('paid', 'void')),
  payment_method text NOT NULL CHECK (payment_method IN ('cash', 'qris', 'transfer', 'debit')),
  -- Nominal (semua dalam Rupiah bulat / BIGINT, dihitung di server)
  subtotal bigint NOT NULL CHECK (subtotal >= 0),
  discount_type text CHECK (discount_type IS NULL OR discount_type IN ('amount', 'percent')),
  discount_value numeric(12,2) NOT NULL DEFAULT 0 CHECK (discount_value >= 0),
  discount_amount bigint NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  -- Snapshot pajak saat transaksi
  tax_enabled_snapshot boolean NOT NULL DEFAULT false,
  tax_name_snapshot text NOT NULL DEFAULT 'Pajak',
  tax_rate_snapshot numeric(5,2) NOT NULL DEFAULT 0 CHECK (tax_rate_snapshot >= 0 AND tax_rate_snapshot <= 100),
  tax_mode_snapshot text NOT NULL DEFAULT 'exclusive' CHECK (tax_mode_snapshot IN ('exclusive', 'inclusive')),
  tax_amount bigint NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  total_amount bigint NOT NULL CHECK (total_amount >= 0),
  total_cogs bigint NOT NULL DEFAULT 0 CHECK (total_cogs >= 0),
  cash_received bigint NOT NULL DEFAULT 0 CHECK (cash_received >= 0),
  change_amount bigint NOT NULL DEFAULT 0 CHECK (change_amount >= 0),
  notes text,
  created_by uuid NOT NULL REFERENCES auth.users(id),
  cashier_name_snapshot text NOT NULL DEFAULT 'Kasir',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.transaction_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  transaction_id uuid NOT NULL REFERENCES public.transactions(id) ON DELETE CASCADE,
  product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
  product_name_snapshot text NOT NULL,
  product_sku_snapshot text,
  qty integer NOT NULL CHECK (qty > 0),
  unit_price_snapshot bigint NOT NULL CHECK (unit_price_snapshot >= 0),
  unit_cost_snapshot bigint NOT NULL DEFAULT 0 CHECK (unit_cost_snapshot >= 0),
  line_total bigint NOT NULL CHECK (line_total >= 0),
  line_cogs bigint NOT NULL DEFAULT 0 CHECK (line_cogs >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.stock_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('in', 'out_sale', 'adjust', 'void_restore')),
  qty_delta integer NOT NULL,
  qty_before integer NOT NULL,
  qty_after integer NOT NULL,
  unit_cost bigint,
  reference_type text,
  reference_id uuid,
  reason text,
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  category text NOT NULL CHECK (char_length(btrim(category)) >= 1),
  title text NOT NULL CHECK (char_length(btrim(title)) >= 1),
  amount bigint NOT NULL CHECK (amount > 0),
  expense_date date NOT NULL DEFAULT CURRENT_DATE,
  payment_method text NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash', 'qris', 'transfer', 'debit')),
  notes text,
  created_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- Indexes for Multi-Tenant Performance
-- -----------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_tenant_members_user ON public.tenant_members(user_id);
CREATE INDEX IF NOT EXISTS idx_tenant_members_tenant ON public.tenant_members(tenant_id);
CREATE INDEX IF NOT EXISTS idx_subscriptions_tenant ON public.subscriptions(tenant_id);
CREATE INDEX IF NOT EXISTS idx_categories_tenant ON public.categories(tenant_id);
CREATE INDEX IF NOT EXISTS idx_products_tenant_active ON public.products(tenant_id, is_active);
CREATE INDEX IF NOT EXISTS idx_products_tenant_category ON public.products(tenant_id, category_id);
CREATE INDEX IF NOT EXISTS idx_customers_tenant_name ON public.customers(tenant_id, name);
CREATE INDEX IF NOT EXISTS idx_shifts_tenant_status ON public.shifts(tenant_id, status, opened_at DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_tenant_created ON public.transactions(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_tenant_customer ON public.transactions(tenant_id, customer_id);
CREATE INDEX IF NOT EXISTS idx_transactions_receipt_token ON public.transactions(receipt_token);
CREATE INDEX IF NOT EXISTS idx_transaction_items_tx ON public.transaction_items(transaction_id);
CREATE INDEX IF NOT EXISTS idx_transaction_items_tenant ON public.transaction_items(tenant_id);
CREATE INDEX IF NOT EXISTS idx_stock_movements_tenant_created ON public.stock_movements(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_movements_product ON public.stock_movements(product_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_tenant_date ON public.expenses(tenant_id, expense_date DESC);

-- -----------------------------------------------------------------------------
-- Triggers: updated_at & automatic customer phone normalization
-- -----------------------------------------------------------------------------

DROP TRIGGER IF EXISTS trg_tenants_updated_at ON public.tenants;
CREATE TRIGGER trg_tenants_updated_at BEFORE UPDATE ON public.tenants
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_tenant_members_updated_at ON public.tenant_members;
CREATE TRIGGER trg_tenant_members_updated_at BEFORE UPDATE ON public.tenant_members
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_subscriptions_updated_at ON public.subscriptions;
CREATE TRIGGER trg_subscriptions_updated_at BEFORE UPDATE ON public.subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_categories_updated_at ON public.categories;
CREATE TRIGGER trg_categories_updated_at BEFORE UPDATE ON public.categories
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_products_updated_at ON public.products;
CREATE TRIGGER trg_products_updated_at BEFORE UPDATE ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_customers_updated_at ON public.customers;
CREATE TRIGGER trg_customers_updated_at BEFORE UPDATE ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_shifts_updated_at ON public.shifts;
CREATE TRIGGER trg_shifts_updated_at BEFORE UPDATE ON public.shifts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_expenses_updated_at ON public.expenses;
CREATE TRIGGER trg_expenses_updated_at BEFORE UPDATE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.sync_customer_phone_normalized()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.phone_normalized := public.normalize_wa_phone(COALESCE(NEW.phone_raw, NEW.phone_normalized));
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_customers_normalize_phone ON public.customers;
CREATE TRIGGER trg_customers_normalize_phone
  BEFORE INSERT OR UPDATE OF phone_raw, phone_normalized ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.sync_customer_phone_normalized();

-- -----------------------------------------------------------------------------
-- Seed Subscription Plans
-- -----------------------------------------------------------------------------

INSERT INTO public.plans (code, name, description, price_monthly, max_products, max_members, features, sort_order)
VALUES
  (
    'starter',
    'Starter',
    'Cocok untuk UMKM, kedai kopi, laundry, atau toko baru.',
    49000,
    200,
    3,
    '["Kasir 3-tap checkout","Nota digital & Kirim WA","Manajemen stok dasar","Pajak sederhana","Laporan laba rugi & ekspor CSV"]'::jsonb,
    1
  ),
  (
    'pro',
    'Pro',
    'Untuk usaha berkembang dengan produk dan tim lebih banyak.',
    99000,
    NULL,
    15,
    '["Produk tanpa batas","Hingga 15 akun kasir/admin","CRM customer & tag lengkap","Rekap pajak & laporan harian","Dukungan prioritas"]'::jsonb,
    2
  )
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  price_monthly = EXCLUDED.price_monthly,
  max_products = EXCLUDED.max_products,
  max_members = EXCLUDED.max_members,
  features = EXCLUDED.features,
  sort_order = EXCLUDED.sort_order;

-- -----------------------------------------------------------------------------
-- RLS Helper Functions (SECURITY DEFINER to avoid recursion)
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.is_tenant_member(p_tenant_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.tenant_members tm
    WHERE tm.tenant_id = p_tenant_id
      AND tm.user_id = auth.uid()
      AND tm.is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.has_tenant_role(p_tenant_id uuid, p_roles text[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.tenant_members tm
    WHERE tm.tenant_id = p_tenant_id
      AND tm.user_id = auth.uid()
      AND tm.is_active = true
      AND tm.role = ANY(p_roles)
  );
$$;

CREATE OR REPLACE FUNCTION public.is_subscription_usable(p_tenant_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.subscriptions s
    WHERE s.tenant_id = p_tenant_id
      AND (
        (s.status = 'trialing' AND (s.trial_ends_at IS NULL OR s.trial_ends_at >= now()))
        OR (s.status = 'active' AND (s.current_period_end IS NULL OR s.current_period_end >= now()))
        OR (s.grace_until IS NOT NULL AND s.grace_until >= now())
      )
  );
$$;

-- -----------------------------------------------------------------------------
-- Enable Row-Level Security (RLS) on ALL tables
-- -----------------------------------------------------------------------------

ALTER TABLE public.plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transaction_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;

-- plans: readable by authenticated & anon (for pricing display)
CREATE POLICY "plans_select_all" ON public.plans
  FOR SELECT USING (is_active = true);

-- tenants: member can read; owner/admin can update
CREATE POLICY "tenants_select_member" ON public.tenants
  FOR SELECT TO authenticated
  USING (public.is_tenant_member(id));

CREATE POLICY "tenants_update_admin" ON public.tenants
  FOR UPDATE TO authenticated
  USING (public.has_tenant_role(id, ARRAY['owner', 'admin']))
  WITH CHECK (public.has_tenant_role(id, ARRAY['owner', 'admin']));

-- tenant_members: member can read same tenant; owner can manage members
CREATE POLICY "tenant_members_select_member" ON public.tenant_members
  FOR SELECT TO authenticated
  USING (public.is_tenant_member(tenant_id));

CREATE POLICY "tenant_members_insert_owner" ON public.tenant_members
  FOR INSERT TO authenticated
  WITH CHECK (public.has_tenant_role(tenant_id, ARRAY['owner']));

CREATE POLICY "tenant_members_update_owner" ON public.tenant_members
  FOR UPDATE TO authenticated
  USING (public.has_tenant_role(tenant_id, ARRAY['owner']))
  WITH CHECK (public.has_tenant_role(tenant_id, ARRAY['owner']));

CREATE POLICY "tenant_members_delete_owner" ON public.tenant_members
  FOR DELETE TO authenticated
  USING (public.has_tenant_role(tenant_id, ARRAY['owner']) AND user_id <> auth.uid());

-- subscriptions: member can read only; updates happen server-side/service_role
CREATE POLICY "subscriptions_select_member" ON public.subscriptions
  FOR SELECT TO authenticated
  USING (public.is_tenant_member(tenant_id));

-- categories: member can read; owner/admin can manage
CREATE POLICY "categories_select_member" ON public.categories
  FOR SELECT TO authenticated
  USING (public.is_tenant_member(tenant_id));

CREATE POLICY "categories_insert_admin" ON public.categories
  FOR INSERT TO authenticated
  WITH CHECK (public.has_tenant_role(tenant_id, ARRAY['owner', 'admin']));

CREATE POLICY "categories_update_admin" ON public.categories
  FOR UPDATE TO authenticated
  USING (public.has_tenant_role(tenant_id, ARRAY['owner', 'admin']))
  WITH CHECK (public.has_tenant_role(tenant_id, ARRAY['owner', 'admin']));

CREATE POLICY "categories_delete_admin" ON public.categories
  FOR DELETE TO authenticated
  USING (public.has_tenant_role(tenant_id, ARRAY['owner', 'admin']));

-- products: member can read; owner/admin can manage
CREATE POLICY "products_select_member" ON public.products
  FOR SELECT TO authenticated
  USING (public.is_tenant_member(tenant_id));

CREATE POLICY "products_insert_admin" ON public.products
  FOR INSERT TO authenticated
  WITH CHECK (public.has_tenant_role(tenant_id, ARRAY['owner', 'admin']));

CREATE POLICY "products_update_admin" ON public.products
  FOR UPDATE TO authenticated
  USING (public.has_tenant_role(tenant_id, ARRAY['owner', 'admin']))
  WITH CHECK (public.has_tenant_role(tenant_id, ARRAY['owner', 'admin']));

CREATE POLICY "products_delete_admin" ON public.products
  FOR DELETE TO authenticated
  USING (public.has_tenant_role(tenant_id, ARRAY['owner', 'admin']));

-- customers: any member can read/add/update (quick-add kasir); owner/admin can delete
CREATE POLICY "customers_select_member" ON public.customers
  FOR SELECT TO authenticated
  USING (public.is_tenant_member(tenant_id));

CREATE POLICY "customers_insert_member" ON public.customers
  FOR INSERT TO authenticated
  WITH CHECK (public.is_tenant_member(tenant_id));

CREATE POLICY "customers_update_member" ON public.customers
  FOR UPDATE TO authenticated
  USING (public.is_tenant_member(tenant_id))
  WITH CHECK (public.is_tenant_member(tenant_id));

CREATE POLICY "customers_delete_admin" ON public.customers
  FOR DELETE TO authenticated
  USING (public.has_tenant_role(tenant_id, ARRAY['owner', 'admin']));

-- shifts: member can read, open, and close shifts
CREATE POLICY "shifts_select_member" ON public.shifts
  FOR SELECT TO authenticated
  USING (public.is_tenant_member(tenant_id));

CREATE POLICY "shifts_insert_member" ON public.shifts
  FOR INSERT TO authenticated
  WITH CHECK (public.is_tenant_member(tenant_id) AND opened_by = auth.uid());

CREATE POLICY "shifts_update_member" ON public.shifts
  FOR UPDATE TO authenticated
  USING (
    public.is_tenant_member(tenant_id)
    AND (opened_by = auth.uid() OR public.has_tenant_role(tenant_id, ARRAY['owner', 'admin']))
  )
  WITH CHECK (public.is_tenant_member(tenant_id));

-- transactions: member can read only (writes ONLY via create_pos_transaction RPC)
CREATE POLICY "transactions_select_member" ON public.transactions
  FOR SELECT TO authenticated
  USING (public.is_tenant_member(tenant_id));

-- transaction_items: member can read only (writes ONLY via create_pos_transaction RPC)
CREATE POLICY "transaction_items_select_member" ON public.transaction_items
  FOR SELECT TO authenticated
  USING (public.is_tenant_member(tenant_id));

-- stock_movements: member can read only (writes ONLY via RPCs)
CREATE POLICY "stock_movements_select_member" ON public.stock_movements
  FOR SELECT TO authenticated
  USING (public.is_tenant_member(tenant_id));

-- expenses: member can read; owner/admin can manage
CREATE POLICY "expenses_select_member" ON public.expenses
  FOR SELECT TO authenticated
  USING (public.is_tenant_member(tenant_id));

CREATE POLICY "expenses_insert_admin" ON public.expenses
  FOR INSERT TO authenticated
  WITH CHECK (public.has_tenant_role(tenant_id, ARRAY['owner', 'admin']) AND created_by = auth.uid());

CREATE POLICY "expenses_update_admin" ON public.expenses
  FOR UPDATE TO authenticated
  USING (public.has_tenant_role(tenant_id, ARRAY['owner', 'admin']))
  WITH CHECK (public.has_tenant_role(tenant_id, ARRAY['owner', 'admin']));

CREATE POLICY "expenses_delete_admin" ON public.expenses
  FOR DELETE TO authenticated
  USING (public.has_tenant_role(tenant_id, ARRAY['owner', 'admin']));

-- -----------------------------------------------------------------------------
-- RPC 1: Onboarding Buat Usaha + Trial 14 Hari + Optional Seed Produk
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.create_tenant_onboarding(
  p_business_name text,
  p_owner_name text DEFAULT 'Pemilik',
  p_business_phone text DEFAULT NULL,
  p_business_address text DEFAULT NULL,
  p_seed_sample boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_slug text;
  v_tenant_id uuid;
  v_plan_id uuid;
  v_cat_minuman uuid;
  v_cat_makanan uuid;
  v_cat_snack uuid;
  v_phone_norm text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Silakan masuk terlebih dahulu.';
  END IF;

  IF p_business_name IS NULL OR char_length(btrim(p_business_name)) < 2 THEN
    RAISE EXCEPTION 'Nama usaha minimal 2 karakter.';
  END IF;

  -- Ambil paket starter sebagai default trial 14 hari
  SELECT id INTO v_plan_id FROM public.plans WHERE code = 'starter' LIMIT 1;
  IF v_plan_id IS NULL THEN
    RAISE EXCEPTION 'Paket langganan starter belum tersedia. Hubungi admin.';
  END IF;

  -- Buat slug unik
  v_slug := lower(regexp_replace(btrim(p_business_name), '[^a-zA-Z0-9]+', '-', 'g'));
  v_slug := trim(both '-' from v_slug);
  IF v_slug = '' THEN
    v_slug := 'usaha';
  END IF;
  v_slug := v_slug || '-' || substr(encode(gen_random_bytes(3), 'hex'), 1, 6);

  v_phone_norm := public.normalize_wa_phone(p_business_phone);

  INSERT INTO public.tenants (name, slug, phone, address)
  VALUES (btrim(p_business_name), v_slug, v_phone_norm, NULLIF(btrim(COALESCE(p_business_address, '')), ''))
  RETURNING id INTO v_tenant_id;

  INSERT INTO public.tenant_members (tenant_id, user_id, display_name, role)
  VALUES (v_tenant_id, v_user_id, COALESCE(NULLIF(btrim(p_owner_name), ''), 'Pemilik'), 'owner');

  INSERT INTO public.subscriptions (
    tenant_id,
    plan_id,
    status,
    trial_ends_at,
    current_period_start,
    current_period_end,
    grace_until
  )
  VALUES (
    v_tenant_id,
    v_plan_id,
    'trialing',
    now() + interval '14 days',
    now(),
    now() + interval '14 days',
    now() + interval '17 days'
  );

  IF p_seed_sample THEN
    INSERT INTO public.categories (tenant_id, name, color, sort_order)
    VALUES (v_tenant_id, 'Minuman', 'emerald', 1)
    RETURNING id INTO v_cat_minuman;

    INSERT INTO public.categories (tenant_id, name, color, sort_order)
    VALUES (v_tenant_id, 'Makanan', 'amber', 2)
    RETURNING id INTO v_cat_makanan;

    INSERT INTO public.categories (tenant_id, name, color, sort_order)
    VALUES (v_tenant_id, 'Snack', 'teal', 3)
    RETURNING id INTO v_cat_snack;

    INSERT INTO public.products (tenant_id, category_id, sku, name, price, cost_price, stock_qty, low_stock_threshold, color_tag)
    VALUES
      (v_tenant_id, v_cat_minuman, 'MNM-001', 'Es Kopi Susu Gula Aren', 18000, 8000, 45, 10, 'emerald'),
      (v_tenant_id, v_cat_minuman, 'MNM-002', 'Matcha Latte Dingin', 24000, 11000, 8, 10, 'teal'),
      (v_tenant_id, v_cat_minuman, 'MNM-003', 'Es Teh Lemon Madu', 12000, 4000, 60, 10, 'amber'),
      (v_tenant_id, v_cat_minuman, 'MNM-004', 'Americano Iced', 15000, 5500, 30, 8, 'slate'),
      (v_tenant_id, v_cat_makanan, 'MKN-001', 'Nasi Ayam Geprek Sambal Matah', 25000, 13000, 22, 8, 'amber'),
      (v_tenant_id, v_cat_makanan, 'MKN-002', 'Rice Bowl Beef Teriyaki', 32000, 17500, 4, 6, 'rose'),
      (v_tenant_id, v_cat_makanan, 'MKN-003', 'Mie Goreng Spesial', 20000, 9500, 0, 5, 'amber'),
      (v_tenant_id, v_cat_snack,   'SNK-001', 'Kentang Goreng Crispy', 16000, 7000, 28, 8, 'teal'),
      (v_tenant_id, v_cat_snack,   'SNK-002', 'Croissant Butter', 22000, 10500, 12, 5, 'emerald');

    INSERT INTO public.customers (tenant_id, name, phone_raw, tags, notes)
    VALUES
      (v_tenant_id, 'Rina Kusuma', '081234567890', ARRAY['Langganan'], 'Suka less sugar'),
      (v_tenant_id, 'Budi Santoso', '085678901234', ARRAY['VIP'], 'Sering pesan untuk kantor');
  END IF;

  RETURN jsonb_build_object(
    'tenant_id', v_tenant_id,
    'slug', v_slug,
    'seeded', p_seed_sample
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_tenant_onboarding(text, text, text, text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_tenant_onboarding(text, text, text, text, boolean) TO authenticated;

-- -----------------------------------------------------------------------------
-- RPC 2: Atomic POS Checkout (create_pos_transaction)
-- -----------------------------------------------------------------------------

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

  -- Validasi status langganan (trialing / active / grace_until)
  IF NOT public.is_subscription_usable(p_tenant_id) THEN
    RAISE EXCEPTION 'Masa aktif langganan usaha sudah berakhir. Silakan perpanjang di menu Pengaturan untuk melanjutkan transaksi.';
  END IF;

  -- Ambil konfigurasi tenant (termasuk pengaturan pajak)
  SELECT * INTO v_tenant FROM public.tenants WHERE id = p_tenant_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Data usaha tidak ditemukan.';
  END IF;

  -- Validasi metode pembayaran
  IF p_payment_method NOT IN ('cash', 'qris', 'transfer', 'debit') THEN
    RAISE EXCEPTION 'Metode pembayaran tidak valid.';
  END IF;

  -- Validasi keranjang tidak kosong
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Keranjang masih kosong. Tambahkan minimal 1 produk.';
  END IF;

  -- Validasi shift bila disertakan
  IF p_shift_id IS NOT NULL THEN
    SELECT id INTO v_shift_id
    FROM public.shifts
    WHERE id = p_shift_id AND tenant_id = p_tenant_id AND status = 'open';
  END IF;

  -- Validasi & snapshot customer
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

  -- 2. Hitung subtotal & kunci baris produk (urut berdasarkan product_id cegah deadlock)
  -- Agregasi jika product_id duplikat di array input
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

  -- Validasi & hitung diskon di server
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

  -- Hitung pajak di server berdasarkan snapshot pengaturan tenant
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

  -- Validasi uang diterima & kembalian
  IF p_payment_method = 'cash' THEN
    IF v_cash_received < v_total_amount THEN
      RAISE EXCEPTION 'Uang tunai yang diterima kurang dari total tagihan.';
    END IF;
    v_change_amount := v_cash_received - v_total_amount;
  ELSE
    v_cash_received := v_total_amount;
    v_change_amount := 0;
  END IF;

  -- 3. Generate nomor invoice ramah-baca & receipt_token acak
  v_invoice_number := 'LV-' || to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYMMDD') || '-' || upper(substr(encode(gen_random_bytes(3), 'hex'), 1, 5));
  v_receipt_token := encode(gen_random_bytes(16), 'hex');

  INSERT INTO public.transactions (
    tenant_id,
    shift_id,
    customer_id,
    customer_name_snapshot,
    customer_phone_snapshot,
    invoice_number,
    receipt_token,
    status,
    payment_method,
    subtotal,
    discount_type,
    discount_value,
    discount_amount,
    tax_enabled_snapshot,
    tax_name_snapshot,
    tax_rate_snapshot,
    tax_mode_snapshot,
    tax_amount,
    total_amount,
    total_cogs,
    cash_received,
    change_amount,
    notes,
    created_by,
    cashier_name_snapshot
  )
  VALUES (
    p_tenant_id,
    v_shift_id,
    p_customer_id,
    v_cust_name_snap,
    v_cust_phone_snap,
    v_invoice_number,
    v_receipt_token,
    'paid',
    p_payment_method,
    v_subtotal,
    v_discount_type,
    v_discount_value,
    v_discount_amount,
    v_tenant.tax_enabled,
    v_tenant.tax_name,
    v_tenant.tax_rate,
    v_tenant.tax_mode,
    v_tax_amount,
    v_total_amount,
    v_total_cogs,
    v_cash_received,
    v_change_amount,
    NULLIF(btrim(COALESCE(p_notes, '')), ''),
    v_user_id,
    v_cashier_name
  )
  RETURNING id, created_at INTO v_tx_id, v_created_at;

  -- 4. Insert transaction_items + potong stok + catat stock_movements secara atomik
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
      tenant_id,
      transaction_id,
      product_id,
      product_name_snapshot,
      product_sku_snapshot,
      qty,
      unit_price_snapshot,
      unit_cost_snapshot,
      line_total,
      line_cogs
    )
    VALUES (
      p_tenant_id,
      v_tx_id,
      v_product.id,
      v_product.name,
      v_product.sku,
      v_item_row.qty,
      v_product.price,
      v_product.cost_price,
      v_line_total,
      v_line_cogs
    );

    IF v_product.track_stock THEN
      v_qty_after := v_product.stock_qty - v_item_row.qty;

      UPDATE public.products
      SET stock_qty = v_qty_after
      WHERE id = v_product.id;

      INSERT INTO public.stock_movements (
        tenant_id,
        product_id,
        type,
        qty_delta,
        qty_before,
        qty_after,
        unit_cost,
        reference_type,
        reference_id,
        reason,
        created_by
      )
      VALUES (
        p_tenant_id,
        v_product.id,
        'out_sale',
        -v_item_row.qty,
        v_product.stock_qty,
        v_qty_after,
        v_product.cost_price,
        'transaction',
        v_tx_id,
        'Penjualan ' || v_invoice_number,
        v_user_id
      );
    END IF;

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

REVOKE ALL ON FUNCTION public.create_pos_transaction(uuid, jsonb, text, bigint, text, numeric, uuid, text, text, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_pos_transaction(uuid, jsonb, text, bigint, text, numeric, uuid, text, text, uuid, text) TO authenticated;

-- -----------------------------------------------------------------------------
-- RPC 3: Atomic Stock-In (Kulakan) & Stock Opname Adjustment
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.adjust_product_stock(
  p_tenant_id uuid,
  p_product_id uuid,
  p_type text, -- 'in' (tambah stok) | 'adjust' (set stok fisik hasil opname)
  p_qty integer,
  p_unit_cost bigint DEFAULT NULL,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_product public.products%ROWTYPE;
  v_qty_before integer;
  v_qty_after integer;
  v_qty_delta integer;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Sesi berakhir. Silakan login kembali.';
  END IF;

  IF NOT public.has_tenant_role(p_tenant_id, ARRAY['owner', 'admin']) THEN
    RAISE EXCEPTION 'Hanya pemilik atau admin yang dapat mengubah stok.';
  END IF;

  IF p_type NOT IN ('in', 'adjust') THEN
    RAISE EXCEPTION 'Tipe perubahan stok tidak valid.';
  END IF;

  SELECT * INTO v_product
  FROM public.products
  WHERE id = p_product_id AND tenant_id = p_tenant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Produk tidak ditemukan.';
  END IF;

  v_qty_before := v_product.stock_qty;

  IF p_type = 'in' THEN
    IF p_qty IS NULL OR p_qty <= 0 THEN
      RAISE EXCEPTION 'Jumlah stok masuk harus lebih dari 0.';
    END IF;
    v_qty_after := v_qty_before + p_qty;
    v_qty_delta := p_qty;
  ELSE
    IF p_qty IS NULL OR p_qty < 0 THEN
      RAISE EXCEPTION 'Jumlah stok fisik tidak boleh negatif.';
    END IF;
    v_qty_after := p_qty;
    v_qty_delta := v_qty_after - v_qty_before;
  END IF;

  UPDATE public.products
  SET
    stock_qty = v_qty_after,
    cost_price = CASE
      WHEN p_type = 'in' AND p_unit_cost IS NOT NULL AND p_unit_cost >= 0 THEN p_unit_cost
      ELSE cost_price
    END
  WHERE id = p_product_id;

  INSERT INTO public.stock_movements (
    tenant_id,
    product_id,
    type,
    qty_delta,
    qty_before,
    qty_after,
    unit_cost,
    reference_type,
    reason,
    created_by
  )
  VALUES (
    p_tenant_id,
    p_product_id,
    p_type,
    v_qty_delta,
    v_qty_before,
    v_qty_after,
    COALESCE(p_unit_cost, v_product.cost_price),
    CASE WHEN p_type = 'in' THEN 'restock' ELSE 'opname' END,
    NULLIF(btrim(COALESCE(p_reason, '')), ''),
    v_user_id
  );

  RETURN jsonb_build_object(
    'product_id', p_product_id,
    'qty_before', v_qty_before,
    'qty_after', v_qty_after,
    'qty_delta', v_qty_delta
  );
END;
$$;

REVOKE ALL ON FUNCTION public.adjust_product_stock(uuid, uuid, text, integer, bigint, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.adjust_product_stock(uuid, uuid, text, integer, bigint, text) TO authenticated;

-- -----------------------------------------------------------------------------
-- RPC 4: Public Digital Receipt (/r/[token]) — Read-only safe projection
-- -----------------------------------------------------------------------------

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
      'receipt_footer', v_tenant.receipt_footer
    ),
    'items', v_items
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_receipt(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_receipt(text) TO anon, authenticated;
