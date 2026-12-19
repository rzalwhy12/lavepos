import { createClient } from "@/lib/supabase/server";

/**
 * Helper server guard untuk memeriksa apakah email user saat ini sudah
 * diverifikasi melalui alur Resend (tabel `public.user_profiles`).
 */
export async function getEmailVerificationStatus(): Promise<{
  emailVerified: boolean;
  emailVerifiedAt: string | null;
}> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc(
      "get_my_email_verification_status"
    );
    if (error || !data) {
      return { emailVerified: false, emailVerifiedAt: null };
    }
    const row = data as {
      email_verified?: boolean;
      email_verified_at?: string | null;
    };
    return {
      emailVerified: Boolean(row.email_verified),
      emailVerifiedAt: row.email_verified_at ?? null,
    };
  } catch {
    return { emailVerified: false, emailVerifiedAt: null };
  }
}
