import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getActiveTenantContext } from "@/lib/tenant";
import { canAccessTenantRoute } from "@/lib/rbac";
import { ReportsClient } from "@/components/reports/ReportsClient";
import type { Expense, TransactionRecord } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function ReportsPage() {
  const context = await getActiveTenantContext();
  if (!context) redirect("/login");
  if (!canAccessTenantRoute(context.member.role, "/reports")) {
    redirect("/pos");
  }

  const supabase = await createClient();

  // Ambil 90 hari terakhir agar perpindahan filter cepat di client
  const sinceDate = new Date();
  sinceDate.setDate(sinceDate.getDate() - 90);
  const sinceIso = sinceDate.toISOString();
  const sinceDateStr = sinceIso.slice(0, 10);

  const [{ data: transactions }, { data: expenses }] = await Promise.all([
    supabase
      .from("transactions")
      .select("*")
      .eq("tenant_id", context.tenant.id)
      .eq("status", "paid")
      .gte("created_at", sinceIso)
      .order("created_at", { ascending: false }),
    supabase
      .from("expenses")
      .select("*")
      .eq("tenant_id", context.tenant.id)
      .gte("expense_date", sinceDateStr)
      .order("expense_date", { ascending: false }),
  ]);

  return (
    <ReportsClient
      tenant={context.tenant}
      transactions={(transactions ?? []) as TransactionRecord[]}
      expenses={(expenses ?? []) as Expense[]}
    />
  );
}
