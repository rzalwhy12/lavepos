import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getActiveTenantContext } from "@/lib/tenant";
import { CustomersClient } from "@/components/customers/CustomersClient";
import type { Customer } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function CustomersPage() {
  const context = await getActiveTenantContext();
  if (!context) redirect("/login");

  const supabase = await createClient();
  const { data: customers } = await supabase
    .from("customers")
    .select("*")
    .eq("tenant_id", context.tenant.id)
    .order("last_visit_at", { ascending: false, nullsFirst: false })
    .order("name", { ascending: true });

  const canDelete =
    context.member.role === "owner" || context.member.role === "admin";

  return (
    <CustomersClient
      tenantId={context.tenant.id}
      businessName={context.tenant.name}
      canDelete={canDelete}
      initialCustomers={(customers ?? []) as Customer[]}
    />
  );
}
