-- =============================================================================
-- LavePOS — 0012: Verifikasi Email via Resend (SHA-256 Token + Expiry + Cooldown)
-- =============================================================================
-- Menggunakan tabel `public.user_profiles` (relasi ke `auth.users`) agar aman
-- di Supabase tanpa memodifikasi skema internal `auth`.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.user_profiles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text,
  email_verified boolean NOT NULL DEFAULT false,
  email_verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.email_verification_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_email_verification_tokens_user_exp
  ON public.email_verification_tokens(user_id, expires_at DESC);

CREATE INDEX IF NOT EXISTS idx_email_verification_tokens_hash
  ON public.email_verification_tokens(token_hash);

DROP TRIGGER IF EXISTS trg_user_profiles_updated_at ON public.user_profiles;
CREATE TRIGGER trg_user_profiles_updated_at BEFORE UPDATE ON public.user_profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_verification_tokens ENABLE ROW LEVEL SECURITY;

-- User hanya bisa membaca status profil miliknya sendiri
DROP POLICY IF EXISTS "user_profiles_select_self" ON public.user_profiles;
CREATE POLICY "user_profiles_select_self" ON public.user_profiles
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

-- Tidak ada policy langsung untuk email_verification_tokens (akses hanya via RPC)

-- -----------------------------------------------------------------------------
-- RPC 1: Buat token verifikasi baru (dibatasi cooldown 60 detik)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.issue_email_verification_token(
  p_email text,
  p_token_hash text,
  p_expires_minutes integer DEFAULT 60,
  p_cooldown_seconds integer DEFAULT 60
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text := lower(btrim(COALESCE(p_email, '')));
  v_user_id uuid;
  v_last_created timestamptz;
  v_wait_seconds integer;
  v_verified boolean := false;
BEGIN
  IF v_email = '' OR p_token_hash IS NULL OR char_length(p_token_hash) < 32 THEN
    RETURN jsonb_build_object('status', 'invalid_request');
  END IF;

  SELECT id INTO v_user_id
  FROM auth.users
  WHERE lower(email) = v_email
  LIMIT 1;

  -- Jangan bocorkan apakah email terdaftar ke client publik
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  INSERT INTO public.user_profiles (user_id, email)
  VALUES (v_user_id, v_email)
  ON CONFLICT (user_id) DO UPDATE SET email = EXCLUDED.email;

  SELECT email_verified INTO v_verified
  FROM public.user_profiles
  WHERE user_id = v_user_id;

  IF v_verified THEN
    RETURN jsonb_build_object('status', 'already_verified');
  END IF;

  -- Cek cooldown agar tidak disalahgunakan untuk spam email
  SELECT created_at INTO v_last_created
  FROM public.email_verification_tokens
  WHERE user_id = v_user_id
  ORDER BY created_at DESC
  LIMIT 1;

  IF v_last_created IS NOT NULL THEN
    v_wait_seconds := p_cooldown_seconds - EXTRACT(EPOCH FROM (now() - v_last_created))::integer;
    IF v_wait_seconds > 0 THEN
      RETURN jsonb_build_object(
        'status', 'cooldown',
        'retry_after', v_wait_seconds
      );
    END IF;
  END IF;

  -- Nonaktifkan token aktif sebelumnya milik user ini
  UPDATE public.email_verification_tokens
  SET used_at = now()
  WHERE user_id = v_user_id AND used_at IS NULL;

  -- Simpan hash token baru (bukan plain token)
  INSERT INTO public.email_verification_tokens (
    user_id, token_hash, expires_at
  )
  VALUES (
    v_user_id,
    p_token_hash,
    now() + make_interval(mins => GREATEST(10, LEAST(1440, COALESCE(p_expires_minutes, 60))))
  );

  RETURN jsonb_build_object(
    'status', 'issued',
    'user_id', v_user_id,
    'email', v_email
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- RPC 2: Verifikasi SHA-256 token_hash secara atomik
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.verify_email_token(p_token_hash text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.email_verification_tokens%ROWTYPE;
  v_email text;
BEGIN
  IF p_token_hash IS NULL OR char_length(btrim(p_token_hash)) < 32 THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  SELECT * INTO v_row
  FROM public.email_verification_tokens
  WHERE token_hash = btrim(p_token_hash)
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  IF v_row.used_at IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'used');
  END IF;

  IF v_row.expires_at <= now() THEN
    UPDATE public.email_verification_tokens
    SET used_at = now()
    WHERE id = v_row.id;
    RETURN jsonb_build_object('status', 'expired');
  END IF;

  -- Tandai token ini terpakai & nonaktifkan sisa token user
  UPDATE public.email_verification_tokens
  SET used_at = now()
  WHERE user_id = v_row.user_id AND used_at IS NULL;

  SELECT email INTO v_email FROM auth.users WHERE id = v_row.user_id;

  -- Update status email_verified pada user_profiles
  INSERT INTO public.user_profiles (user_id, email, email_verified, email_verified_at)
  VALUES (v_row.user_id, v_email, true, now())
  ON CONFLICT (user_id) DO UPDATE SET
    email = COALESCE(EXCLUDED.email, user_profiles.email),
    email_verified = true,
    email_verified_at = now();

  RETURN jsonb_build_object(
    'status', 'verified',
    'user_id', v_row.user_id,
    'email', v_email
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- RPC 3: Cek status verifikasi email user yang sedang login
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_my_email_verification_status()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.user_profiles%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('email_verified', false);
  END IF;

  SELECT * INTO v_row
  FROM public.user_profiles
  WHERE user_id = auth.uid();

  IF NOT FOUND THEN
    RETURN jsonb_build_object('email_verified', false, 'email_verified_at', NULL);
  END IF;

  RETURN jsonb_build_object(
    'email_verified', v_row.email_verified,
    'email_verified_at', v_row.email_verified_at
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.issue_email_verification_token(text, text, integer, integer) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_email_token(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_email_verification_status() TO authenticated;

NOTIFY pgrst, 'reload schema';
