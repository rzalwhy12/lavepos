-- =============================================================================
-- LavePOS — 0016: Flag Onboarding Login Pertama (Logo, Profil, Pajak & Trial)
-- =============================================================================
-- Menambahkan kolom `onboarding_completed` pada `public.tenants` agar saat
-- Pemilik usaha (owner) login pertama kali, mereka diarahkan ke `/onboarding`
-- untuk melengkapi logo & data usaha, lalu melihat ucapan selamat Trial 14 Hari.
-- =============================================================================

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS onboarding_completed boolean NOT NULL DEFAULT false;

NOTIFY pgrst, 'reload schema';
