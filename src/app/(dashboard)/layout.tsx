import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getActiveTenantContext } from "@/lib/tenant";
import { getEmailVerificationStatus } from "@/lib/email/guard";
import { AppShell } from "@/components/layout/AppShell";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const context = await getActiveTenantContext();

  if (!context) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    // Jika user sudah login tapi belum punya usaha (tenant_members),
    // arahkan ke onboarding agar tidak terjadi redirect loop /pos <-> /login.
    if (user) {
      redirect("/register?step=onboarding");
    }

    redirect("/login");
  }

  // Wajibkan email terverifikasi sebelum mengakses dashboard usaha
  const { emailVerified } = await getEmailVerificationStatus();
  if (!emailVerified) {
    redirect(
      `/verify-email?sent=1&email=${encodeURIComponent(context.userEmail)}`
    );
  }

  // Pada login pertama pemilik usaha (owner), arahkan ke /onboarding untuk
  // melengkapi logo & data usaha + ucapan selamat Trial 14 Hari
  if (
    context.member.role === "owner" &&
    context.tenant.onboarding_completed === false
  ) {
    redirect("/onboarding");
  }

  return <AppShell context={context}>{children}</AppShell>;
}
