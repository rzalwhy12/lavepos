import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getActiveTenantContext } from "@/lib/tenant";
import { canAccessTenantRoute } from "@/lib/rbac";
import { ExpensesClient } from "@/components/expenses/ExpensesClient";
import type { Expense } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function ExpensesPage() {
  const context = await getActiveTenantContext();
  if (!context) redirect("/login");
  if (!canAccessTenantRoute(context.member.role, "/expenses")) {
    redirect("/pos");
  }

  const supabase = await createClient();
  const { data: expenses } = await supabase
    .from("expenses")
    .select("*")
    .eq("tenant_id", context.tenant.id)
    .order("expense_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(200);

  const canManage =
    context.member.role === "owner" || context.member.role === "admin";

  return (
    <ExpensesClient
      tenantId={context.tenant.id}
      userId={context.userId}
      canManage={canManage}
      initialExpenses={(expenses ?? []) as Expense[]}
    />
  );
}
