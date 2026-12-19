import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getActiveTenantContext } from "@/lib/tenant";
import { canAccessTenantRoute } from "@/lib/rbac";
import { ProductsClient } from "@/components/products/ProductsClient";
import type {
  Category,
  Ingredient,
  Product,
  ProductRecipe,
} from "@/types/database";

export const dynamic = "force-dynamic";

export default async function ProductsPage() {
  const context = await getActiveTenantContext();
  if (!context) redirect("/login");
  if (!canAccessTenantRoute(context.member.role, "/products")) {
    redirect("/pos");
  }

  const supabase = await createClient();

  const [
    { data: categories },
    { data: products },
    { data: ingredients },
    { data: recipes },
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
      .order("created_at", { ascending: false }),
    supabase
      .from("ingredients")
      .select("*")
      .eq("tenant_id", context.tenant.id)
      .order("name", { ascending: true }),
    supabase
      .from("product_recipes")
      .select("*, ingredients(id, name, base_unit, unit_cost)")
      .eq("tenant_id", context.tenant.id),
  ]);

  const canManage =
    context.member.role === "owner" || context.member.role === "admin";

  return (
    <ProductsClient
      tenantId={context.tenant.id}
      canManage={canManage}
      initialCategories={(categories ?? []) as Category[]}
      initialProducts={(products ?? []) as Product[]}
      initialIngredients={(ingredients ?? []) as Ingredient[]}
      initialRecipes={(recipes ?? []) as ProductRecipe[]}
    />
  );
}
