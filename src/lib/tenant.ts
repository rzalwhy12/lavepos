import { createClient } from "@/lib/supabase/server";
import type {
  ActiveTenantContext,
  Plan,
  Subscription,
  Tenant,
  TenantMember,
} from "@/types/database";

export async function getActiveTenantContext(): Promise<ActiveTenantContext | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const { data: memberRow, error: memberError } = await supabase
    .from("tenant_members")
    .select("*")
    .eq("user_id", user.id)
    .eq("is_active", true)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (memberError) {
    console.error("[getActiveTenantContext] tenant_members error:", memberError.message);
    return null;
  }
  if (!memberRow) return null;

  const member = memberRow as TenantMember;

  const [{ data: tenantRow, error: tenantError }, { data: subRow }] = await Promise.all([
    supabase
      .from("tenants")
      .select("*")
      .eq("id", member.tenant_id)
      .maybeSingle(),
    supabase
      .from("subscriptions")
      .select("*, plans(*)")
      .eq("tenant_id", member.tenant_id)
      .maybeSingle(),
  ]);

  if (tenantError) {
    console.error("[getActiveTenantContext] tenants error:", tenantError.message);
    return null;
  }
  if (!tenantRow) return null;

  const tenant = tenantRow as Tenant;
  const subscription = subRow
    ? ({
        ...(subRow as Subscription),
        plans: (subRow as { plans?: Plan | null }).plans ?? null,
      } as Subscription)
    : null;

  const now = Date.now();
  let subscriptionUsable = false;
  let isGracePeriod = false;
  let subscriptionDaysLeft: number | null = null;

  if (subscription) {
    const trialEnd = subscription.trial_ends_at
      ? new Date(subscription.trial_ends_at).getTime()
      : null;
    const periodEnd = subscription.current_period_end
      ? new Date(subscription.current_period_end).getTime()
      : null;
    const graceEnd = subscription.grace_until
      ? new Date(subscription.grace_until).getTime()
      : null;

    if (subscription.status === "trialing" && (!trialEnd || trialEnd >= now)) {
      subscriptionUsable = true;
      if (trialEnd) {
        subscriptionDaysLeft = Math.max(
          0,
          Math.ceil((trialEnd - now) / (1000 * 60 * 60 * 24))
        );
      }
    } else if (
      subscription.status === "active" &&
      (!periodEnd || periodEnd >= now)
    ) {
      subscriptionUsable = true;
      if (periodEnd) {
        subscriptionDaysLeft = Math.max(
          0,
          Math.ceil((periodEnd - now) / (1000 * 60 * 60 * 24))
        );
      }
    } else if (graceEnd && graceEnd >= now) {
      subscriptionUsable = true;
      isGracePeriod = true;
      subscriptionDaysLeft = Math.max(
        0,
        Math.ceil((graceEnd - now) / (1000 * 60 * 60 * 24))
      );
    } else {
      subscriptionDaysLeft = 0;
    }
  }

  return {
    userId: user.id,
    userEmail: user.email || "",
    member,
    tenant,
    subscription,
    subscriptionUsable,
    subscriptionDaysLeft,
    isGracePeriod,
  };
}
