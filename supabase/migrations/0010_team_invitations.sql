-- =============================================================================
-- LavePOS — 0010: Manajemen Tim Lengkap & Undangan Tenant (tenant_invitations)
-- =============================================================================
-- Alur:
--   - Hanya `owner` aktif di tenant yang dapat menambah/mengundang/mengubah/menghapus
--     anggota tim (`admin` | `cashier`) tanpa mengekspos SERVICE_ROLE_KEY.
--   - Jika email sudah terdaftar di auth.users -> langsung aktif di tenant_members.
--   - Jika email belum terdaftar -> simpan di tenant_invitations dengan token unik
--     (berlaku 7 hari) dan tampilkan link /invite/[token] untuk dikirim ke anggota.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.tenant_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  email text NOT NULL CHECK (char_length(btrim(email)) >= 5),
  display_name text,
  role text NOT NULL CHECK (role IN ('admin', 'cashier')),
  token text NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(20), 'hex'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'revoked', 'expired')),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  invited_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_tenant_invitations_pending_email
  ON public.tenant_invitations (tenant_id, lower(btrim(email)))
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_tenant_invitations_tenant
  ON public.tenant_invitations(tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_tenant_invitations_token
  ON public.tenant_invitations(token);

DROP TRIGGER IF EXISTS trg_tenant_invitations_updated_at ON public.tenant_invitations;
CREATE TRIGGER trg_tenant_invitations_updated_at BEFORE UPDATE ON public.tenant_invitations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.tenant_invitations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "tenant_invitations_owner_select" ON public.tenant_invitations;
CREATE POLICY "tenant_invitations_owner_select" ON public.tenant_invitations
  FOR SELECT TO authenticated
  USING (
    public.get_user_tenant_role(tenant_id) = 'owner'
    OR public.is_platform_admin()
  );

DROP POLICY IF EXISTS "tenant_invitations_owner_insert" ON public.tenant_invitations;
CREATE POLICY "tenant_invitations_owner_insert" ON public.tenant_invitations
  FOR INSERT TO authenticated
  WITH CHECK (public.get_user_tenant_role(tenant_id) = 'owner');

DROP POLICY IF EXISTS "tenant_invitations_owner_update" ON public.tenant_invitations;
CREATE POLICY "tenant_invitations_owner_update" ON public.tenant_invitations
  FOR UPDATE TO authenticated
  USING (public.get_user_tenant_role(tenant_id) = 'owner')
  WITH CHECK (public.get_user_tenant_role(tenant_id) = 'owner');

DROP POLICY IF EXISTS "tenant_invitations_owner_delete" ON public.tenant_invitations;
CREATE POLICY "tenant_invitations_owner_delete" ON public.tenant_invitations
  FOR DELETE TO authenticated
  USING (public.get_user_tenant_role(tenant_id) = 'owner');

-- -----------------------------------------------------------------------------
-- RPC 1: Tambah langsung (jika user sudah punya akun) atau buat undangan baru
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.owner_add_or_invite_member(
  p_tenant_id uuid,
  p_email text,
  p_display_name text DEFAULT NULL,
  p_role text DEFAULT 'cashier'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_email text := lower(btrim(COALESCE(p_email, '')));
  v_name text := NULLIF(btrim(COALESCE(p_display_name, '')), '');
  v_existing_user_id uuid;
  v_existing_member public.tenant_members%ROWTYPE;
  v_member_id uuid;
  v_inv public.tenant_invitations%ROWTYPE;
BEGIN
  IF v_caller IS NULL OR public.get_user_tenant_role(p_tenant_id) <> 'owner' THEN
    RAISE EXCEPTION 'Hanya Pemilik (owner) yang dapat menambah anggota tim.';
  END IF;

  IF v_email = '' OR position('@' in v_email) = 0 THEN
    RAISE EXCEPTION 'Format email tidak valid.';
  END IF;

  IF p_role NOT IN ('admin', 'cashier') THEN
    RAISE EXCEPTION 'Role anggota baru harus admin atau cashier.';
  END IF;

  -- Cek apakah email sudah terdaftar di Supabase Auth
  SELECT id INTO v_existing_user_id
  FROM auth.users
  WHERE lower(email) = v_email
  LIMIT 1;

  IF v_existing_user_id IS NOT NULL THEN
    -- Cegah duplikasi anggota aktif di tenant yang sama
    SELECT * INTO v_existing_member
    FROM public.tenant_members
    WHERE tenant_id = p_tenant_id AND user_id = v_existing_user_id;

    IF FOUND THEN
      IF v_existing_member.is_active THEN
        RAISE EXCEPTION 'Email "%" sudah terdaftar sebagai anggota aktif di tim Anda.', v_email;
      END IF;

      UPDATE public.tenant_members
      SET
        role = p_role,
        is_active = true,
        display_name = COALESCE(v_name, display_name)
      WHERE id = v_existing_member.id
      RETURNING * INTO v_existing_member;

      RETURN jsonb_build_object(
        'mode', 'reactivated',
        'member', jsonb_build_object(
          'id', v_existing_member.id,
          'tenant_id', v_existing_member.tenant_id,
          'user_id', v_existing_member.user_id,
          'display_name', v_existing_member.display_name,
          'role', v_existing_member.role,
          'is_active', v_existing_member.is_active,
          'created_at', v_existing_member.created_at
        )
      );
    END IF;

    INSERT INTO public.tenant_members (tenant_id, user_id, display_name, role, is_active)
    VALUES (
      p_tenant_id,
      v_existing_user_id,
      COALESCE(v_name, split_part(v_email, '@', 1)),
      p_role,
      true
    )
    RETURNING id INTO v_member_id;

    -- Tandai undangan pending (bila ada) sebagai accepted
    UPDATE public.tenant_invitations
    SET status = 'accepted'
    WHERE tenant_id = p_tenant_id AND lower(btrim(email)) = v_email AND status = 'pending';

    RETURN jsonb_build_object(
      'mode', 'added',
      'member', (
        SELECT jsonb_build_object(
          'id', tm.id,
          'tenant_id', tm.tenant_id,
          'user_id', tm.user_id,
          'display_name', tm.display_name,
          'role', tm.role,
          'is_active', tm.is_active,
          'created_at', tm.created_at
        )
        FROM public.tenant_members tm
        WHERE tm.id = v_member_id
      )
    );
  END IF;

  -- Jika user belum punya akun -> buat/perbarui undangan pending (berlaku 7 hari)
  SELECT * INTO v_inv
  FROM public.tenant_invitations
  WHERE tenant_id = p_tenant_id
    AND lower(btrim(email)) = v_email
    AND status = 'pending'
  LIMIT 1;

  IF FOUND THEN
    UPDATE public.tenant_invitations
    SET
      role = p_role,
      display_name = COALESCE(v_name, display_name),
      token = encode(gen_random_bytes(20), 'hex'),
      expires_at = now() + interval '7 days',
      invited_by = v_caller
    WHERE id = v_inv.id
    RETURNING * INTO v_inv;
  ELSE
    INSERT INTO public.tenant_invitations (
      tenant_id, email, display_name, role, token, status, expires_at, invited_by
    )
    VALUES (
      p_tenant_id,
      v_email,
      v_name,
      p_role,
      encode(gen_random_bytes(20), 'hex'),
      'pending',
      now() + interval '7 days',
      v_caller
    )
    RETURNING * INTO v_inv;
  END IF;

  RETURN jsonb_build_object(
    'mode', 'invited',
    'invitation', jsonb_build_object(
      'id', v_inv.id,
      'tenant_id', v_inv.tenant_id,
      'email', v_inv.email,
      'display_name', v_inv.display_name,
      'role', v_inv.role,
      'token', v_inv.token,
      'status', v_inv.status,
      'expires_at', v_inv.expires_at,
      'created_at', v_inv.created_at
    )
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- RPC 2: Resend (perbarui token & perpanjang 7 hari) & Batalkan undangan
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.owner_resend_invitation(
  p_tenant_id uuid,
  p_invitation_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_inv public.tenant_invitations%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR public.get_user_tenant_role(p_tenant_id) <> 'owner' THEN
    RAISE EXCEPTION 'Hanya Pemilik (owner) yang dapat memperbarui undangan.';
  END IF;

  UPDATE public.tenant_invitations
  SET
    token = encode(gen_random_bytes(20), 'hex'),
    status = 'pending',
    expires_at = now() + interval '7 days'
  WHERE id = p_invitation_id AND tenant_id = p_tenant_id
  RETURNING * INTO v_inv;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Undangan tidak ditemukan.';
  END IF;

  RETURN jsonb_build_object(
    'id', v_inv.id,
    'token', v_inv.token,
    'expires_at', v_inv.expires_at,
    'status', v_inv.status
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.owner_revoke_invitation(
  p_tenant_id uuid,
  p_invitation_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR public.get_user_tenant_role(p_tenant_id) <> 'owner' THEN
    RAISE EXCEPTION 'Hanya Pemilik (owner) yang dapat membatalkan undangan.';
  END IF;

  UPDATE public.tenant_invitations
  SET status = 'revoked'
  WHERE id = p_invitation_id AND tenant_id = p_tenant_id AND status = 'pending';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Undangan pending tidak ditemukan.';
  END IF;

  RETURN jsonb_build_object('ok', true, 'id', p_invitation_id);
END;
$$;

-- -----------------------------------------------------------------------------
-- RPC 3: Pratinjau publik & terima undangan (/invite/[token])
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_invitation_preview(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inv public.tenant_invitations%ROWTYPE;
  v_tenant_name text;
BEGIN
  SELECT * INTO v_inv
  FROM public.tenant_invitations
  WHERE token = btrim(COALESCE(p_token, ''))
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT name INTO v_tenant_name FROM public.tenants WHERE id = v_inv.tenant_id;

  RETURN jsonb_build_object(
    'id', v_inv.id,
    'tenant_name', v_tenant_name,
    'email', v_inv.email,
    'display_name', v_inv.display_name,
    'role', v_inv.role,
    'status', CASE
      WHEN v_inv.status = 'pending' AND v_inv.expires_at < now() THEN 'expired'
      ELSE v_inv.status
    END,
    'expires_at', v_inv.expires_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.accept_team_invitation(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_user_email text;
  v_inv public.tenant_invitations%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Silakan masuk atau daftar terlebih dahulu.';
  END IF;

  SELECT lower(email) INTO v_user_email FROM auth.users WHERE id = v_user_id;

  SELECT * INTO v_inv
  FROM public.tenant_invitations
  WHERE token = btrim(COALESCE(p_token, ''))
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Link undangan tidak valid atau tidak ditemukan.';
  END IF;

  IF v_inv.status <> 'pending' THEN
    RAISE EXCEPTION 'Undangan ini sudah tidak aktif (status: %).', v_inv.status;
  END IF;

  IF v_inv.expires_at < now() THEN
    UPDATE public.tenant_invitations SET status = 'expired' WHERE id = v_inv.id;
    RAISE EXCEPTION 'Link undangan sudah kedaluwarsa. Minta Pemilik usaha mengirim ulang undangan.';
  END IF;

  IF lower(btrim(v_inv.email)) <> v_user_email THEN
    RAISE EXCEPTION 'Undangan ini ditujukan untuk email "%", sedangkan Anda login sebagai "%".',
      v_inv.email, v_user_email;
  END IF;

  INSERT INTO public.tenant_members (tenant_id, user_id, display_name, role, is_active)
  VALUES (
    v_inv.tenant_id,
    v_user_id,
    COALESCE(v_inv.display_name, split_part(v_user_email, '@', 1)),
    v_inv.role,
    true
  )
  ON CONFLICT (tenant_id, user_id) DO UPDATE SET
    role = EXCLUDED.role,
    is_active = true,
    updated_at = now();

  UPDATE public.tenant_invitations
  SET status = 'accepted'
  WHERE id = v_inv.id;

  RETURN jsonb_build_object(
    'ok', true,
    'tenant_id', v_inv.tenant_id,
    'role', v_inv.role
  );
END;
$$;

REVOKE ALL ON FUNCTION public.owner_add_or_invite_member(uuid, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.owner_resend_invitation(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.owner_revoke_invitation(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.accept_team_invitation(text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.owner_add_or_invite_member(uuid, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_resend_invitation(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_revoke_invitation(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_invitation_preview(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.accept_team_invitation(text) TO authenticated;

NOTIFY pgrst, 'reload schema';
