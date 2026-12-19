import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getActiveTenantContext } from "@/lib/tenant";
import { canAccessTenantRoute } from "@/lib/rbac";
import { StockClient } from "@/components/stock/StockClient";
import type {
  Ingredient,
  IngredientMovement,
  Product,
  StockMovement,
} from "@/types/database";

export const dynamic = "force-dynamic";

export default async function StockPage() {
  const context = await getActiveTenantContext();
  if (!context) redirect("/login");
  if (!canAccessTenantRoute(context.member.role, "/stock")) {
    redirect("/pos");
  }

  const supabase = await createClient();

  const [
    { data: products },
    { data: movements },
    { data: ingredients },
    { data: ingMovements },
  ] = await Promise.all([
    supabase
      .from("products")
      .select("*, categories(id, name, color)")
      .eq("tenant_id", context.tenant.id)
      .eq("track_stock", true)
      .order("stock_qty", { ascending: true })
      .order("name", { ascending: true }),
    supabase
      .from("stock_movements")
      .select("*, products(id, name, sku)")
      .eq("tenant_id", context.tenant.id)
      .order("created_at", { ascending: false })
      .limit(80),
    supabase
      .from("ingredients")
      .select("*")
      .eq("tenant_id", context.tenant.id)
      .order("name", { ascending: true }),
    supabase
      .from("ingredient_movements")
      .select("*, ingredients(id, name, base_unit)")
      .eq("tenant_id", context.tenant.id)
      .order("created_at", { ascending: false })
      .limit(80),
  ]);

  const canManage =
    context.member.role === "owner" || context.member.role === "admin";

  return (
    <StockClient
      tenantId={context.tenant.id}
      canManage={canManage}
      initialProducts={(products ?? []) as Product[]}
      initialMovements={(movements ?? []) as StockMovement[]}
      initialIngredients={(ingredients ?? []) as Ingredient[]}
      initialIngredientMovements={(ingMovements ?? []) as IngredientMovement[]}
    />
  );
}
