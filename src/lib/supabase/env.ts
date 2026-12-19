/**
 * Membaca kredensial publik Supabase.
 * Mendukung nama variabel baru (PUBLISHABLE_KEY) maupun lama (ANON_KEY).
 * Catatan: process.env.NEXT_PUBLIC_* harus ditulis literal agar di-inline oleh Next.js.
 */
export function getSupabaseEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  return { url, key, isConfigured: Boolean(url && key) };
}

export const SUPABASE_ENV_ERROR =
  "Konfigurasi Supabase belum lengkap. Isi NEXT_PUBLIC_SUPABASE_URL dan NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY di .env.local";
