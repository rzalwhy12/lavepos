import { redirect } from "next/navigation";
import { getActiveTenantContext } from "@/lib/tenant";
import { getEmailVerificationStatus } from "@/lib/email/guard";
import { OnboardingClient } from "@/components/onboarding/OnboardingClient";

export const dynamic = "force-dynamic";

export default async function OnboardingPage() {
  const context = await getActiveTenantContext();
  if (!context) redirect("/login");

  const { emailVerified } = await getEmailVerificationStatus();
  if (!emailVerified) {
    redirect(
      `/verify-email?sent=1&email=${encodeURIComponent(context.userEmail)}`
    );
  }

  // Hanya owner yang belum menyelesaikan onboarding yang perlu mengisi halaman ini
  if (
    context.member.role !== "owner" ||
    context.tenant.onboarding_completed === true
  ) {
    redirect("/pos");
  }

  return <OnboardingClient context={context} />;
}
