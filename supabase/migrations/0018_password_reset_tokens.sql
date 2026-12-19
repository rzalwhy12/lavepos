-- =============================================================================
-- LavePOS — 0018: Lupa Kata Sandi (SHA-256 Reset Token + Expiry + Cooldown)
-- =============================================================================
-- Menyediakan alur Lupa Kata Sandi & Reset Kata Sandi berbasis Nodemailer SMTP:
--   - Tabel `public.password_reset_tokens` menyimpan SHA-256 `token_hash`
--     (bukan plain token), dengan masa berlaku default 30 menit & sekali pakai.
--   - RPC `issue_password_reset_token`: menerbitkan token dengan cooldown 60 dtk.
--   - RPC `validate_password_reset_token`: mengecek status token sebelum submit.
--   - RPC `consume_password_reset_token`: memperbarui `auth.users.encrypted_password`
--     menggunakan bcrypt (`pgcrypto` crypt + gen_salt('bf', 10)) secara atomik.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS public.password_reset_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user_exp
  ON public.password_reset_tokens(user_id, expires_at DESC);

CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_hash
  ON public.password_reset_tokens(token_hash);

ALTER TABLE public.password_reset_tokens ENABLE ROW LEVEL SECURITY;
-- Tidak ada policy langsung; seluruh akses melewati RPC SECURITY DEFINER

-- -----------------------------------------------------------------------------
-- RPC 1: Buat token reset kata sandi baru (cooldown 60 detik)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.issue_password_reset_token(
  p_email text,
  p_token_hash text,
  p_expires_minutes integer DEFAULT 30,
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

  SELECT created_at INTO v_last_created
  FROM public.password_reset_tokens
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

  -- Tandai token aktif sebelumnya sebagai tidak berlaku
  UPDATE public.password_reset_tokens
  SET used_at = now()
  WHERE user_id = v_user_id AND used_at IS NULL;

  INSERT INTO public.password_reset_tokens (
    user_id, token_hash, expires_at
  )
  VALUES (
    v_user_id,
    btrim(p_token_hash),
    now() + make_interval(mins => GREATEST(5, LEAST(1440, COALESCE(p_expires_minutes, 30))))
  );

  RETURN jsonb_build_object(
    'status', 'issued',
    'user_id', v_user_id,
    'email', v_email
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- RPC 2: Validasi status token (saat halaman /reset-password dibuka)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.validate_password_reset_token(
  p_token_hash text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.password_reset_tokens%ROWTYPE;
  v_email text;
BEGIN
  IF p_token_hash IS NULL OR char_length(btrim(p_token_hash)) < 32 THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  SELECT * INTO v_row
  FROM public.password_reset_tokens
  WHERE token_hash = btrim(p_token_hash);

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  IF v_row.used_at IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'used');
  END IF;

  IF v_row.expires_at <= now() THEN
    RETURN jsonb_build_object('status', 'expired');
  END IF;

  SELECT email INTO v_email FROM auth.users WHERE id = v_row.user_id;

  RETURN jsonb_build_object(
    'status', 'valid',
    'email', v_email
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- RPC 3: Gunakan token & perbarui password user secara atomik
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.consume_password_reset_token(
  p_token_hash text,
  p_new_password text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_row public.password_reset_tokens%ROWTYPE;
  v_email text;
BEGIN
  IF p_token_hash IS NULL OR char_length(btrim(p_token_hash)) < 32 THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  IF p_new_password IS NULL OR char_length(p_new_password) < 6 THEN
    RETURN jsonb_build_object('status', 'weak_password');
  END IF;

  SELECT * INTO v_row
  FROM public.password_reset_tokens
  WHERE token_hash = btrim(p_token_hash)
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  IF v_row.used_at IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'used');
  END IF;

  IF v_row.expires_at <= now() THEN
    UPDATE public.password_reset_tokens
    SET used_at = now()
    WHERE id = v_row.id;
    RETURN jsonb_build_object('status', 'expired');
  END IF;

  -- Nonaktifkan semua token reset milik user ini
  UPDATE public.password_reset_tokens
  SET used_at = now()
  WHERE user_id = v_row.user_id AND used_at IS NULL;

  -- Perbarui password di auth.users menggunakan bcrypt (kompatibel penuh dengan Supabase GoTrue)
  UPDATE auth.users
  SET
    encrypted_password = crypt(p_new_password, gen_salt('bf', 10)),
    email_confirmed_at = COALESCE(email_confirmed_at, now()),
    updated_at = now()
  WHERE id = v_row.user_id
  RETURNING email INTO v_email;

  IF v_email IS NULL THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  -- Karena user membuka link dari inbox emailnya, tandai email_verified = true jika belum
  INSERT INTO public.user_profiles (user_id, email, email_verified, email_verified_at)
  VALUES (v_row.user_id, v_email, true, now())
  ON CONFLICT (user_id) DO UPDATE SET
    email = COALESCE(EXCLUDED.email, user_profiles.email),
    email_verified = true,
    email_verified_at = COALESCE(user_profiles.email_verified_at, now());

  -- Keluarkan sesi lama (best-effort) demi keamanan setelah ganti kata sandi
  BEGIN
    DELETE FROM auth.sessions WHERE user_id = v_row.user_id;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  RETURN jsonb_build_object(
    'status', 'reset_ok',
    'email', v_email
  );
END;
$$;

REVOKE ALL ON FUNCTION public.issue_password_reset_token(text, text, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.validate_password_reset_token(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.consume_password_reset_token(text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.issue_password_reset_token(text, text, integer, integer) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.validate_password_reset_token(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_password_reset_token(text, text) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
