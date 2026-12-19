-- =============================================================================
-- LavePOS — 0019: Konfirmasi Pembayaran Langganan (Upload Bukti Transfer)
--                 & Verifikasi oleh Super Admin + Pengaturan Rekening Tujuan
-- =============================================================================
-- Mencakup:
--   1. Private Storage Bucket `payment-proofs` (JPG/PNG/WebP maks. 4 MB)
--      Hanya Owner tenant terkait & Platform Admin yang dapat melihat bukti.
--   2. Tabel `public.platform_billing_settings` (info rekening tujuan transfer,
--      dapat diubah langsung oleh Super Admin dari panel `/admin`).
--   3. Tabel `public.subscription_payments` (antrian konfirmasi pembayaran).
--   4. RPC:
--        - `submit_subscription_payment` (Owner mengirim bukti transfer)
--        - `admin_get_subscription_payments` (Admin Developer memantau daftar)
--        - `admin_review_subscription_payment` (Super Admin approve/reject &
--          otomatis mengaktifkan/memperpanjang masa aktif `subscriptions`)
--        - `admin_update_billing_settings` (Super Admin ubah rekening tujuan)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Storage Bucket Privat: payment-proofs
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'payment-proofs',
  'payment-proofs',
  false,
  4194304,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "payment_proofs_select_authorized" ON storage.objects;
DROP POLICY IF EXISTS "payment_proofs_insert_owner" ON storage.objects;
DROP POLICY IF EXISTS "payment_proofs_delete_owner_or_admin" ON storage.objects;

CREATE POLICY "payment_proofs_select_authorized" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'payment-proofs'
    AND (
      public.is_platform_admin()
      OR (
        (storage.foldername(name))[1] IS NOT NULL
        AND public.has_tenant_role(
          ((storage.foldername(name))[1])::uuid,
          ARRAY['owner', 'admin']
        )
      )
    )
  );

CREATE POLICY "payment_proofs_insert_owner" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'payment-proofs'
    AND (storage.foldername(name))[1] IS NOT NULL
    AND public.get_user_tenant_role(((storage.foldername(name))[1])::uuid) = 'owner'
  );

CREATE POLICY "payment_proofs_delete_owner_or_admin" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'payment-proofs'
    AND (
      public.get_platform_admin_role() = 'superadmin'
      OR (
        (storage.foldername(name))[1] IS NOT NULL
        AND public.get_user_tenant_role(((storage.foldername(name))[1])::uuid) = 'owner'
      )
    )
  );

-- -----------------------------------------------------------------------------
-- 2. Tabel Info Rekening Tujuan Pembayaran Platform (Singleton id = 1)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_billing_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  bank_name text NOT NULL DEFAULT 'Transfer Bank / QRIS',
  account_number text NOT NULL DEFAULT '082327142922 (Konfirmasi Rekening via Admin)',
  account_holder text NOT NULL DEFAULT 'Admin LavePOS',
  instructions text NOT NULL DEFAULT 'Silakan transfer sesuai total tagihan paket, lalu unggah foto/screenshot bukti transfer pada formulir di bawah ini. Verifikasi diproses oleh Super Admin.',
  support_whatsapp text NOT NULL DEFAULT '6282327142922',
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.platform_billing_settings (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.platform_billing_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "platform_billing_settings_select_auth" ON public.platform_billing_settings;
CREATE POLICY "platform_billing_settings_select_auth" ON public.platform_billing_settings
  FOR SELECT TO authenticated
  USING (true);

-- -----------------------------------------------------------------------------
-- 3. Tabel Konfirmasi Pembayaran Langganan
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.subscription_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  plan_id uuid NOT NULL REFERENCES public.plans(id),
  duration_months integer NOT NULL DEFAULT 1 CHECK (duration_months IN (1, 3, 6, 12)),
  amount bigint NOT NULL CHECK (amount >= 0),
  sender_name text NOT NULL CHECK (char_length(btrim(sender_name)) >= 2),
  sender_bank text,
  proof_path text NOT NULL CHECK (char_length(btrim(proof_path)) >= 5),
  notes text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  submitted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  submitted_email text,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  admin_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_subscription_payments_tenant
  ON public.subscription_payments(tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_subscription_payments_status
  ON public.subscription_payments(status, created_at DESC);

DROP TRIGGER IF EXISTS trg_subscription_payments_updated_at ON public.subscription_payments;
CREATE TRIGGER trg_subscription_payments_updated_at BEFORE UPDATE ON public.subscription_payments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.subscription_payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "subscription_payments_select_member_or_admin" ON public.subscription_payments;
CREATE POLICY "subscription_payments_select_member_or_admin" ON public.subscription_payments
  FOR SELECT TO authenticated
  USING (
    public.has_tenant_role(tenant_id, ARRAY['owner', 'admin'])
    OR public.is_platform_admin()
  );

-- -----------------------------------------------------------------------------
-- 4. RPC: Owner Mengirim Konfirmasi Pembayaran + Bukti Transfer
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_subscription_payment(
  p_tenant_id uuid,
  p_plan_id uuid,
  p_duration_months integer,
  p_sender_name text,
  p_sender_bank text,
  p_proof_path text,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_plan public.plans%ROWTYPE;
  v_email text;
  v_amount bigint;
  v_payment_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sesi berakhir. Silakan login kembali.';
  END IF;

  IF public.get_user_tenant_role(p_tenant_id) IS DISTINCT FROM 'owner' THEN
    RAISE EXCEPTION 'Hanya Pemilik (owner) usaha yang dapat mengirim konfirmasi pembayaran.';
  END IF;

  IF p_duration_months NOT IN (1, 3, 6, 12) THEN
    RAISE EXCEPTION 'Durasi langganan tidak valid (pilih 1, 3, 6, atau 12 bulan).';
  END IF;

  IF p_sender_name IS NULL OR char_length(btrim(p_sender_name)) < 2 THEN
    RAISE EXCEPTION 'Nama pengirim rekening minimal 2 karakter.';
  END IF;

  IF p_proof_path IS NULL OR btrim(p_proof_path) = '' THEN
    RAISE EXCEPTION 'Bukti transfer wajib diunggah.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.subscription_payments
    WHERE tenant_id = p_tenant_id
      AND status = 'pending'
  ) THEN
    RAISE EXCEPTION 'Masih ada konfirmasi pembayaran yang sedang menunggu verifikasi Super Admin.';
  END IF;

  SELECT * INTO v_plan
  FROM public.plans
  WHERE id = p_plan_id AND is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Paket langganan tidak ditemukan atau sudah tidak aktif.';
  END IF;

  v_amount := v_plan.price_monthly * p_duration_months;
  SELECT email INTO v_email FROM auth.users WHERE id = auth.uid();

  INSERT INTO public.subscription_payments (
    tenant_id,
    plan_id,
    duration_months,
    amount,
    sender_name,
    sender_bank,
    proof_path,
    notes,
    status,
    submitted_by,
    submitted_email
  )
  VALUES (
    p_tenant_id,
    p_plan_id,
    p_duration_months,
    v_amount,
    btrim(p_sender_name),
    NULLIF(btrim(COALESCE(p_sender_bank, '')), ''),
    btrim(p_proof_path),
    NULLIF(btrim(COALESCE(p_notes, '')), ''),
    'pending',
    auth.uid(),
    v_email
  )
  RETURNING id INTO v_payment_id;

  RETURN jsonb_build_object(
    'ok', true,
    'payment_id', v_payment_id,
    'amount', v_amount
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. RPC: Admin Developer Memuat Daftar Konfirmasi Pembayaran & Pengaturan Bank
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_get_subscription_payments()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_billing jsonb;
  v_payments jsonb;
  v_pending_count integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Akses ditolak: khusus Admin Developer.';
  END IF;

  SELECT to_jsonb(bs.*) INTO v_billing
  FROM public.platform_billing_settings bs
  WHERE bs.id = 1;

  SELECT count(*)::int INTO v_pending_count
  FROM public.subscription_payments
  WHERE status = 'pending';

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', sp.id,
        'tenant_id', sp.tenant_id,
        'tenant_name', t.name,
        'tenant_slug', t.slug,
        'tenant_phone', t.phone,
        'plan_id', sp.plan_id,
        'plan_name', p.name,
        'plan_code', p.code,
        'duration_months', sp.duration_months,
        'amount', sp.amount,
        'sender_name', sp.sender_name,
        'sender_bank', sp.sender_bank,
        'proof_path', sp.proof_path,
        'notes', sp.notes,
        'status', sp.status,
        'submitted_email', sp.submitted_email,
        'reviewed_at', sp.reviewed_at,
        'admin_note', sp.admin_note,
        'created_at', sp.created_at
      )
      ORDER BY
        CASE WHEN sp.status = 'pending' THEN 0 ELSE 1 END,
        sp.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_payments
  FROM public.subscription_payments sp
  JOIN public.tenants t ON t.id = sp.tenant_id
  JOIN public.plans p ON p.id = sp.plan_id;

  RETURN jsonb_build_object(
    'pending_count', COALESCE(v_pending_count, 0),
    'billing_settings', v_billing,
    'payments', v_payments
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. RPC: Super Admin Menyetujui / Menolak Konfirmasi Pembayaran
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_review_subscription_payment(
  p_payment_id uuid,
  p_decision text,
  p_admin_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_role text;
  v_payment public.subscription_payments%ROWTYPE;
  v_current_sub public.subscriptions%ROWTYPE;
  v_base_start timestamptz;
  v_new_end timestamptz;
  v_grace_end timestamptz;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sesi berakhir. Silakan login kembali.';
  END IF;

  v_caller_role := public.get_platform_admin_role();
  IF v_caller_role IS DISTINCT FROM 'superadmin' THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Super Admin yang dapat memverifikasi pembayaran.';
  END IF;

  IF p_decision NOT IN ('approve', 'reject') THEN
    RAISE EXCEPTION 'Keputusan verifikasi tidak valid.';
  END IF;

  SELECT * INTO v_payment
  FROM public.subscription_payments
  WHERE id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Data konfirmasi pembayaran tidak ditemukan.';
  END IF;

  IF v_payment.status <> 'pending' THEN
    RAISE EXCEPTION 'Konfirmasi pembayaran ini sudah diproses sebelumnya.';
  END IF;

  IF p_decision = 'reject' THEN
    UPDATE public.subscription_payments
    SET
      status = 'rejected',
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      admin_note = NULLIF(btrim(COALESCE(p_admin_note, '')), '')
    WHERE id = p_payment_id;

    PERFORM public.log_platform_action(
      'reject_subscription_payment',
      'tenant',
      v_payment.tenant_id::text,
      jsonb_build_object(
        'payment_id', p_payment_id,
        'amount', v_payment.amount,
        'duration_months', v_payment.duration_months,
        'admin_note', p_admin_note
      )
    );

    RETURN jsonb_build_object('ok', true, 'status', 'rejected');
  END IF;

  -- Jika APPROVE: hitung perpanjangan masa aktif tanpa menghanguskan sisa masa aktif berbayar
  SELECT * INTO v_current_sub
  FROM public.subscriptions
  WHERE tenant_id = v_payment.tenant_id;

  IF FOUND
     AND v_current_sub.status = 'active'
     AND v_current_sub.current_period_end IS NOT NULL
     AND v_current_sub.current_period_end > now()
  THEN
    v_base_start := v_current_sub.current_period_end;
  ELSE
    v_base_start := now();
  END IF;

  v_new_end := v_base_start + make_interval(months => v_payment.duration_months);
  v_grace_end := v_new_end + interval '3 days';

  INSERT INTO public.subscriptions (
    tenant_id,
    plan_id,
    status,
    trial_ends_at,
    current_period_start,
    current_period_end,
    grace_until,
    canceled_at
  )
  VALUES (
    v_payment.tenant_id,
    v_payment.plan_id,
    'active',
    NULL,
    now(),
    v_new_end,
    v_grace_end,
    NULL
  )
  ON CONFLICT (tenant_id) DO UPDATE SET
    plan_id = EXCLUDED.plan_id,
    status = 'active',
    trial_ends_at = NULL,
    current_period_end = EXCLUDED.current_period_end,
    grace_until = EXCLUDED.grace_until,
    canceled_at = NULL,
    updated_at = now();

  UPDATE public.subscription_payments
  SET
    status = 'approved',
    reviewed_by = auth.uid(),
    reviewed_at = now(),
    admin_note = NULLIF(btrim(COALESCE(p_admin_note, '')), '')
  WHERE id = p_payment_id;

  PERFORM public.log_platform_action(
    'approve_subscription_payment',
    'tenant',
    v_payment.tenant_id::text,
    jsonb_build_object(
      'payment_id', p_payment_id,
      'plan_id', v_payment.plan_id,
      'duration_months', v_payment.duration_months,
      'amount', v_payment.amount,
      'new_period_end', v_new_end
    )
  );

  RETURN jsonb_build_object(
    'ok', true,
    'status', 'approved',
    'new_period_end', v_new_end
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 7. RPC: Super Admin Mengubah Info Rekening Tujuan Pembayaran
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_update_billing_settings(
  p_bank_name text,
  p_account_number text,
  p_account_holder text,
  p_instructions text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR public.get_platform_admin_role() IS DISTINCT FROM 'superadmin' THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Super Admin yang dapat mengubah info rekening pembayaran.';
  END IF;

  INSERT INTO public.platform_billing_settings (
    id, bank_name, account_number, account_holder, instructions, updated_at
  )
  VALUES (
    1,
    COALESCE(NULLIF(btrim(p_bank_name), ''), 'Transfer Bank / QRIS'),
    COALESCE(NULLIF(btrim(p_account_number), ''), '-'),
    COALESCE(NULLIF(btrim(p_account_holder), ''), 'Admin LavePOS'),
    COALESCE(NULLIF(btrim(p_instructions), ''), ''),
    now()
  )
  ON CONFLICT (id) DO UPDATE SET
    bank_name = EXCLUDED.bank_name,
    account_number = EXCLUDED.account_number,
    account_holder = EXCLUDED.account_holder,
    instructions = EXCLUDED.instructions,
    updated_at = now();

  PERFORM public.log_platform_action(
    'update_billing_settings',
    'platform_billing',
    '1',
    jsonb_build_object(
      'bank_name', p_bank_name,
      'account_number', p_account_number,
      'account_holder', p_account_holder
    )
  );

  RETURN jsonb_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public.submit_subscription_payment(uuid, uuid, integer, text, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_get_subscription_payments() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_review_subscription_payment(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_update_billing_settings(text, text, text, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.submit_subscription_payment(uuid, uuid, integer, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_subscription_payments() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_review_subscription_payment(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_billing_settings(text, text, text, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
