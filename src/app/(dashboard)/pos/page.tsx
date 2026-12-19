import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getActiveTenantContext } from "@/lib/tenant";
import { PosClient } from "@/components/pos/PosClient";
import type {
  Category,
  Customer,
  OnlineOrder,
  Product,
  Shift,
} from "@/types/database";

export const dynamic = "force-dynamic";

export default async function PosPage() {
  const context = await getActiveTenantContext();
  if (!context) redirect("/login");

  const supabase = await createClient();

  const [
    { data: categories },
    { data: products },
    { data: customers },
    { data: activeShift },
    { data: onlineOrders },
  ] = await Promise.all([
    supabase
      .from("categories")
      .select("*")
      .eq("tenant_id", context.tenant.id)
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true }),
    supabase
      .from("products")
      .select("*, categories(id, name, color)")
      .eq("tenant_id", context.tenant.id)
      .eq("is_active", true)
      .order("name", { ascending: true }),
    supabase
      .from("customers")
      .select("*")
      .eq("tenant_id", context.tenant.id)
      .order("last_visit_at", { ascending: false, nullsFirst: false })
      .order("name", { ascending: true }),
    supabase
      .from("shifts")
      .select("*")
      .eq("tenant_id", context.tenant.id)
      .eq("status", "open")
      .order("opened_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("online_orders")
      .select("*")
      .eq("tenant_id", context.tenant.id)
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(50),
  ]);

  return (
    <PosClient
      tenant={context.tenant}
      userId={context.userId}
      subscriptionUsable={context.subscriptionUsable}
      initialCategories={(categories ?? []) as Category[]}
      initialProducts={(products ?? []) as Product[]}
      initialCustomers={(customers ?? []) as Customer[]}
      initialShift={(activeShift ?? null) as Shift | null}
      initialOnlineOrders={(onlineOrders ?? []) as OnlineOrder[]}
    />
  );
}
