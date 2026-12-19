import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getActiveTenantContext } from "@/lib/tenant";
import { canAccessTenantRoute } from "@/lib/rbac";
import { SettingsClient } from "@/components/settings/SettingsClient";
import type {
  Plan,
  PlatformBillingSettings,
  SubscriptionPayment,
  TenantInvitation,
  TenantMember,
} from "@/types/database";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const context = await getActiveTenantContext();
  if (!context) redirect("/login");
  if (!canAccessTenantRoute(context.member.role, "/settings")) {
    redirect("/pos");
  }

  const supabase = await createClient();

  const [
    { data: plans },
    { data: members },
    { data: invitations },
    { data: billingSettings },
    { data: paymentHistory },
  ] = await Promise.all([
    supabase
      .from("plans")
      .select("*")
      .eq("is_active", true)
      .order("sort_order", { ascending: true }),
    supabase
      .from("tenant_members")
      .select("*")
      .eq("tenant_id", context.tenant.id)
      .order("created_at", { ascending: true }),
    supabase
      .from("tenant_invitations")
      .select("*")
      .eq("tenant_id", context.tenant.id)
      .eq("status", "pending")
      .order("created_at", { ascending: false }),
    supabase
      .from("platform_billing_settings")
      .select("*")
      .eq("id", 1)
      .maybeSingle(),
    supabase
      .from("subscription_payments")
      .select("*, plans(id, name, code)")
      .eq("tenant_id", context.tenant.id)
      .order("created_at", { ascending: false })
      .limit(20),
  ]);

  return (
    <SettingsClient
      context={context}
      plans={(plans ?? []) as Plan[]}
      members={(members ?? []) as TenantMember[]}
      initialInvitations={(invitations ?? []) as TenantInvitation[]}
      billingSettings={(billingSettings ?? null) as PlatformBillingSettings | null}
      initialPayments={(paymentHistory ?? []) as SubscriptionPayment[]}
    />
  );
}
