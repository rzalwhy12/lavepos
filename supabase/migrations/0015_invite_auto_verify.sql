-- =============================================================================
-- LavePOS — 0015: Otomatis Verifikasi Email Saat Menerima Undangan Tim
-- =============================================================================
-- Karena anggota tim menerima link rahasia `/invite/[token]` langsung di email
-- mereka, saat undangan diterima lewat `accept_team_invitation`, email mereka
-- otomatis ditandai terverifikasi di `public.user_profiles` agar tidak perlu
-- verifikasi ulang dua kali.
-- =============================================================================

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
    RAISE EXCEPTION 'Silakan masuk atau buat kata sandi terlebih dahulu.';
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

  -- Otomatis tandai email terverifikasi (user sudah membuktikan kepemilikan email lewat link undangan)
  INSERT INTO public.user_profiles (user_id, email, email_verified, email_verified_at)
  VALUES (v_user_id, v_user_email, true, now())
  ON CONFLICT (user_id) DO UPDATE SET
    email = EXCLUDED.email,
    email_verified = true,
    email_verified_at = now();

  RETURN jsonb_build_object(
    'ok', true,
    'tenant_id', v_inv.tenant_id,
    'role', v_inv.role
  );
END;
$$;

REVOKE ALL ON FUNCTION public.accept_team_invitation(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_team_invitation(text) TO authenticated;

NOTIFY pgrst, 'reload schema';
