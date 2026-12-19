"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  ArrowLeft,
  Building2,
  Crown,
  Loader2,
  LogOut,
  Pencil,
  RefreshCw,
  Search,
  ShieldCheck,
  Store,
  Trash2,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { Plan, SubscriptionStatus, TaxMode } from "@/types/database";
import { formatDateID, formatDateTimeID, formatRupiah, parseRupiahInput } from "@/lib/format";
import { cn, getReadableErrorMessage } from "@/lib/utils";
import { useToast } from "@/components/ui/ToastProvider";
import { Modal } from "@/components/ui/Modal";
import { Badge } from "@/components/ui/Badge";

export interface AdminTenantRow {
  id: string;
  name: string;
  slug: string;
  phone: string | null;
  address: string | null;
  tax_enabled: boolean;
  tax_name: string;
  tax_rate: number;
  tax_mode: TaxMode;
  created_at: string;
  member_count: number;
  product_count: number;
  customer_count: number;
  tx_count: number;
  gmv: number;
  subscription: {
    id: string;
    plan_id: string;
    plan_code: string;
    plan_name: string;
    price_monthly: number;
    status: SubscriptionStatus;
    trial_ends_at: string | null;
    current_period_end: string | null;
    grace_until: string | null;
  } | null;
}

export interface AdminOverviewData {
  stats: {
    total_tenants: number;
    total_users: number;
    total_products: number;
    total_transactions: number;
    total_gmv: number;
    total_tax: number;
    total_expenses: number;
    active_subs: number;
    trialing_subs: number;
    past_due_subs: number;
    expired_subs: number;
    estimated_mrr: number;
  };
  tenants: AdminTenantRow[];
  plans: Plan[];
}

const STATUS_META: Record<
  SubscriptionStatus,
  { label: string; variant: "emerald" | "navy" | "orange" | "rose" | "slate" }
> = {
  active: { label: "Aktif", variant: "emerald" },
  trialing: { label: "Trial", variant: "orange" },
  past_due: { label: "Menunggak", variant: "orange" },
  expired: { label: "Berakhir", variant: "rose" },
  canceled: { label: "Dibatalkan", variant: "slate" },
};

function toDateInput(iso: string | null | undefined): string {
  if (!iso) return "";
  return new Date(iso).toISOString().slice(0, 10);
}

function addDaysIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export interface PlatformMetaPayload {
  admin_role?: "superadmin" | "support";
  users?: Array<{
    user_id: string;
    email: string;
    created_at: string;
    last_sign_in_at: string | null;
    is_platform_admin: boolean;
    platform_role: string | null;
    memberships: Array<{
      tenant_id: string;
      tenant_name: string;
      role: string;
      is_active: boolean;
    }>;
  }>;
  logs?: Array<{
    id: string;
    admin_email: string | null;
    action: string;
    target_type: string;
    target_id: string | null;
    details: Record<string, unknown>;
    created_at: string;
  }>;
}

export function AdminClient({
  adminEmail,
  initialData,
  initialPlatformMeta,
}: {
  adminEmail: string;
  initialData: AdminOverviewData;
  initialPlatformMeta?: PlatformMetaPayload | null;
}) {
  const router = useRouter();
  const toast = useToast();

  const [data, setData] = useState<AdminOverviewData>(initialData);
  const [platformMeta, setPlatformMeta] = useState<PlatformMetaPayload | null>(
    initialPlatformMeta ?? null
  );
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<
    "tenants" | "plans" | "users" | "logs" | "system"
  >("tenants");

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | SubscriptionStatus>("all");

  // Edit Subscription modal
  const [subTarget, setSubTarget] = useState<AdminTenantRow | null>(null);
  const [subPlanId, setSubPlanId] = useState("");
  const [subStatus, setSubStatus] = useState<SubscriptionStatus>("active");
  const [subEndDate, setSubEndDate] = useState("");
  const [savingSub, setSavingSub] = useState(false);

  // Edit Tenant modal
  const [tenantTarget, setTenantTarget] = useState<AdminTenantRow | null>(null);
  const [tName, setTName] = useState("");
  const [tPhone, setTPhone] = useState("");
  const [tAddress, setTAddress] = useState("");
  const [tTaxEnabled, setTTaxEnabled] = useState(false);
  const [tTaxName, setTTaxName] = useState("PB1");
  const [tTaxRate, setTTaxRate] = useState("10");
  const [tTaxMode, setTTaxMode] = useState<TaxMode>("exclusive");
  const [savingTenant, setSavingTenant] = useState(false);

  // Edit Plan modal
  const [planTarget, setPlanTarget] = useState<Plan | null>(null);
  const [pName, setPName] = useState("");
  const [pDesc, setPDesc] = useState("");
  const [pPriceRaw, setPPriceRaw] = useState("");
  const [pMaxProducts, setPMaxProducts] = useState("");
  const [pMaxMembers, setPMaxMembers] = useState("");
  const [pActive, setPActive] = useState(true);
  const [savingPlan, setSavingPlan] = useState(false);

  const [deletingUserId, setDeletingUserId] = useState<string | null>(null);
  const [deleteTenantTarget, setDeleteTenantTarget] =
    useState<AdminTenantRow | null>(null);
  const [deleteOrphanOwners, setDeleteOrphanOwners] = useState(false);
  const [deletingTenant, setDeletingTenant] = useState(false);

  const isSuperAdmin =
    (platformMeta?.admin_role ?? "superadmin") === "superadmin";

  const openDeleteTenantModal = (tenant: AdminTenantRow) => {
    if (!isSuperAdmin) return;
    setDeleteTenantTarget(tenant);
    setDeleteOrphanOwners(false);
  };

  const handleConfirmDeleteTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin || !deleteTenantTarget) return;

    setDeletingTenant(true);
    try {
      const supabase = createClient();
      const targetName = deleteTenantTarget.name;
      const { error } = await supabase.rpc("admin_delete_tenant", {
        p_tenant_id: deleteTenantTarget.id,
        p_delete_orphan_owners: deleteOrphanOwners,
      });
      if (error) throw error;

      toast.success(`Usaha "${targetName}" berhasil dihapus permanen`);
      setDeleteTenantTarget(null);
      await reloadOverview();
      router.refresh();
    } catch (err) {
      toast.error("Gagal menghapus usaha", getReadableErrorMessage(err));
    } finally {
      setDeletingTenant(false);
    }
  };

  const handleDeleteUser = async (userId: string, email: string) => {
    if (!isSuperAdmin) return;
    if (
      !window.confirm(
        `Hapus permanen akun "${email}"?\n\nJika user ini adalah satu-satunya Pemilik (owner) dari suatu usaha, maka usaha tersebut beserta seluruh datanya juga akan ikut terhapus.`
      )
    ) {
      return;
    }

    setDeletingUserId(userId);
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("admin_delete_user", {
        p_target_user_id: userId,
      });
      if (error) throw error;
      toast.success(`Akun "${email}" berhasil dihapus`);
      await reloadOverview();
      router.refresh();
    } catch (err) {
      toast.error("Gagal menghapus akun user", getReadableErrorMessage(err));
    } finally {
      setDeletingUserId(null);
    }
  };

  const reloadOverview = async () => {
    setRefreshing(true);
    try {
      const supabase = createClient();
      const [{ data: fresh, error }, { data: meta }] = await Promise.all([
        supabase.rpc("admin_get_overview"),
        supabase.rpc("admin_get_users_and_logs"),
      ]);
      if (error) throw error;
      setData(fresh as AdminOverviewData);
      if (meta) setPlatformMeta(meta as PlatformMetaPayload);
      toast.success("Data diperbarui");
    } catch (err) {
      toast.error("Gagal memuat ulang data", getReadableErrorMessage(err));
    } finally {
      setRefreshing(false);
    }
  };

  const filteredTenants = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.tenants.filter((t) => {
      if (statusFilter !== "all" && t.subscription?.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.slug.toLowerCase().includes(q) ||
        (t.phone && t.phone.includes(q))
      );
    });
  }, [data.tenants, search, statusFilter]);

  const openSubModal = (tenant: AdminTenantRow) => {
    setSubTarget(tenant);
    setSubPlanId(tenant.subscription?.plan_id ?? data.plans[0]?.id ?? "");
    setSubStatus(tenant.subscription?.status ?? "trialing");
    const dateVal =
      tenant.subscription?.status === "trialing"
        ? tenant.subscription.trial_ends_at
        : tenant.subscription?.current_period_end;
    setSubEndDate(toDateInput(dateVal) || addDaysIso(30));
  };

  const handleSaveSub = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subTarget || !subPlanId) return;
    setSavingSub(true);
    try {
      const supabase = createClient();
      const endIso = subEndDate
        ? new Date(`${subEndDate}T23:59:59+07:00`).toISOString()
        : null;
      const graceIso = subEndDate
        ? new Date(
            new Date(`${subEndDate}T23:59:59+07:00`).getTime() +
              3 * 24 * 60 * 60 * 1000
          ).toISOString()
        : null;

      const { error } = await supabase.rpc("admin_update_subscription", {
        p_tenant_id: subTarget.id,
        p_plan_id: subPlanId,
        p_status: subStatus,
        p_trial_ends_at: subStatus === "trialing" ? endIso : null,
        p_current_period_end: endIso,
        p_grace_until: subStatus === "canceled" ? null : graceIso,
      });

      if (error) throw error;
      toast.success(`Langganan "${subTarget.name}" diperbarui`);
      setSubTarget(null);
      await reloadOverview();
      router.refresh();
    } catch (err) {
      toast.error("Gagal memperbarui langganan", getReadableErrorMessage(err));
    } finally {
      setSavingSub(false);
    }
  };

  const openTenantModal = (tenant: AdminTenantRow) => {
    setTenantTarget(tenant);
    setTName(tenant.name);
    setTPhone(tenant.phone || "");
    setTAddress(tenant.address || "");
    setTTaxEnabled(tenant.tax_enabled);
    setTTaxName(tenant.tax_name || "PB1");
    setTTaxRate(String(tenant.tax_rate ?? 10));
    setTTaxMode(tenant.tax_mode || "exclusive");
  };

  const handleSaveTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tenantTarget) return;
    setSavingTenant(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("admin_update_tenant", {
        p_tenant_id: tenantTarget.id,
        p_name: tName.trim(),
        p_phone: tPhone.trim() || null,
        p_address: tAddress.trim() || null,
        p_tax_enabled: tTaxEnabled,
        p_tax_name: tTaxName.trim() || "Pajak",
        p_tax_rate: Number(tTaxRate.replace(",", ".")) || 0,
        p_tax_mode: tTaxMode,
      });
      if (error) throw error;
      toast.success(`Profil usaha "${tName}" disimpan`);
      setTenantTarget(null);
      await reloadOverview();
    } catch (err) {
      toast.error("Gagal menyimpan usaha", getReadableErrorMessage(err));
    } finally {
      setSavingTenant(false);
    }
  };

  const openPlanModal = (plan: Plan) => {
    setPlanTarget(plan);
    setPName(plan.name);
    setPDesc(plan.description || "");
    setPPriceRaw(new Intl.NumberFormat("id-ID").format(plan.price_monthly));
    setPMaxProducts(plan.max_products !== null ? String(plan.max_products) : "");
    setPMaxMembers(plan.max_members !== null ? String(plan.max_members) : "");
    setPActive(plan.is_active);
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!planTarget) return;
    setSavingPlan(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("admin_update_plan", {
        p_plan_id: planTarget.id,
        p_name: pName.trim(),
        p_description: pDesc.trim(),
        p_price_monthly: parseRupiahInput(pPriceRaw),
        p_max_products: pMaxProducts.trim()
          ? Math.max(0, Number.parseInt(pMaxProducts, 10) || 0)
          : null,
        p_max_members: pMaxMembers.trim()
          ? Math.max(0, Number.parseInt(pMaxMembers, 10) || 0)
          : null,
        p_is_active: pActive,
      });
      if (error) throw error;
      toast.success(`Paket "${pName}" diperbarui`);
      setPlanTarget(null);
      await reloadOverview();
    } catch (err) {
      toast.error("Gagal memperbarui paket", getReadableErrorMessage(err));
    } finally {
      setSavingPlan(false);
    }
  };

  const stats = data.stats;

  return (
    <div className="min-h-screen bg-canvas">
      {/* Top Navy Header */}
      <header className="sticky top-0 z-30 border-b border-navy-800 bg-navy-900 text-white shadow-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex items-center rounded-xl bg-white px-2.5 py-1 shadow-sm">
              <img
                src="/lavepos-logo-wide.png"
                alt="LavePOS"
                className="h-7 w-auto object-contain"
              />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-accent-500/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-accent-300 ring-1 ring-inset ring-accent-400/30">
                  <ShieldCheck className="h-3 w-3" />
                  Admin Developer · {platformMeta?.admin_role === "support" ? "Support" : "Super Admin"}
                </span>
              </div>
              <p className="text-xs text-navy-200">{adminEmail}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={reloadOverview}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-bold text-white hover:bg-white/10 disabled:opacity-50"
            >
              <RefreshCw
                className={cn("h-3.5 w-3.5", refreshing && "animate-spin")}
              />
              Refresh
            </button>
            <Link
              href="/pos"
              className="inline-flex items-center gap-1.5 rounded-xl bg-accent-500 px-3.5 py-2 text-xs font-bold text-white shadow-orange hover:bg-accent-600"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Ke Kasir
            </Link>
            <button
              type="button"
              onClick={async () => {
                const supabase = createClient();
                await supabase.auth.signOut();
                router.push("/admin/login");
                router.refresh();
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-bold text-white hover:bg-rose-600 hover:border-rose-600"
            >
              <LogOut className="h-3.5 w-3.5" />
              Keluar
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
        {/* Global KPI Cards */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-soft">
            <div className="flex items-center justify-between text-navy-500">
              <span className="text-xs font-semibold">Total Usaha</span>
              <Building2 className="h-4 w-4" />
            </div>
            <p className="mt-2 text-2xl font-extrabold tabular-nums text-navy-900">
              {stats.total_tenants}
            </p>
            <p className="text-[11px] text-slate-400">
              {stats.total_users} akun pengguna
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-soft">
            <div className="flex items-center justify-between text-emerald-600">
              <span className="text-xs font-semibold text-slate-500">Aktif</span>
              <Crown className="h-4 w-4" />
            </div>
            <p className="mt-2 text-2xl font-extrabold tabular-nums text-emerald-600">
              {stats.active_subs}
            </p>
            <p className="text-[11px] text-slate-400">Berbayar aktif</p>
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-soft">
            <div className="flex items-center justify-between text-accent-500">
              <span className="text-xs font-semibold text-slate-500">Trial</span>
              <Activity className="h-4 w-4" />
            </div>
            <p className="mt-2 text-2xl font-extrabold tabular-nums text-accent-600">
              {stats.trialing_subs}
            </p>
            <p className="text-[11px] text-slate-400">
              {stats.expired_subs + stats.past_due_subs} berakhir/nunggak
            </p>
          </div>

          <div className="rounded-2xl border border-navy-800 bg-gradient-to-br from-navy-900 to-navy-700 p-4 text-white shadow-card">
            <div className="flex items-center justify-between text-accent-300">
              <span className="text-xs font-semibold">Est. MRR</span>
              <TrendingUp className="h-4 w-4" />
            </div>
            <p className="mt-2 text-lg font-extrabold tabular-nums sm:text-xl">
              {formatRupiah(stats.estimated_mrr)}
            </p>
            <p className="text-[11px] text-navy-200">Pendapatan / bulan</p>
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-soft">
            <div className="flex items-center justify-between text-navy-500">
              <span className="text-xs font-semibold">Total GMV</span>
              <Wallet className="h-4 w-4" />
            </div>
            <p className="mt-2 text-lg font-extrabold tabular-nums text-navy-900 sm:text-xl">
              {formatRupiah(stats.total_gmv)}
            </p>
            <p className="text-[11px] text-slate-400 tabular-nums">
              {stats.total_transactions} transaksi lunas
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-soft">
            <div className="flex items-center justify-between text-navy-500">
              <span className="text-xs font-semibold">Total Produk</span>
              <Users className="h-4 w-4" />
            </div>
            <p className="mt-2 text-2xl font-extrabold tabular-nums text-navy-900">
              {stats.total_products}
            </p>
            <p className="text-[11px] text-slate-400">Lintas semua usaha</p>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="no-scrollbar flex overflow-x-auto rounded-2xl border border-slate-200/80 bg-white p-1.5 shadow-soft">
          {(
            [
              { id: "tenants", label: `Usaha & Langganan (${data.tenants.length})` },
              { id: "plans", label: `Paket (${data.plans.length})` },
              { id: "users", label: `Pengguna (${platformMeta?.users?.length ?? 0})` },
              { id: "logs", label: `System Logs (${platformMeta?.logs?.length ?? 0})` },
              { id: "system", label: "Ringkasan Sistem" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={cn(
                "shrink-0 rounded-xl px-4 py-2 text-xs font-bold transition sm:text-sm",
                tab === item.id
                  ? "bg-navy-900 text-white shadow-sm"
                  : "text-slate-600 hover:bg-navy-50 hover:text-navy-900"
              )}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* TAB 1: TENANTS */}
        {tab === "tenants" && (
          <div className="space-y-4">
            <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-soft sm:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari nama usaha, slug, atau nomor WA..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-10 pr-4 text-sm outline-none focus:border-accent-500 focus:bg-white"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as "all" | SubscriptionStatus)
                }
                className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm font-semibold text-navy-900 outline-none focus:border-accent-500"
              >
                <option value="all">Semua Status</option>
                <option value="active">Aktif</option>
                <option value="trialing">Trial</option>
                <option value="past_due">Menunggak</option>
                <option value="expired">Berakhir</option>
                <option value="canceled">Dibatalkan</option>
              </select>
            </div>

            <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-soft">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[920px] text-left text-sm">
                  <thead className="border-b border-slate-100 bg-slate-50/80 text-xs font-bold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-3.5">Usaha</th>
                      <th className="px-4 py-3.5 text-center">Tim / Menu</th>
                      <th className="px-4 py-3.5 text-right">Transaksi / GMV</th>
                      <th className="px-4 py-3.5">Paket & Status</th>
                      <th className="px-4 py-3.5">Masa Aktif</th>
                      <th className="px-4 py-3.5 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredTenants.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="px-4 py-12 text-center text-sm text-slate-500"
                        >
                          Tidak ada usaha yang cocok dengan filter.
                        </td>
                      </tr>
                    ) : (
                      filteredTenants.map((t) => {
                        const sub = t.subscription;
                        const meta = sub
                          ? STATUS_META[sub.status]
                          : STATUS_META.expired;
                        const expiry =
                          sub?.status === "trialing"
                            ? sub.trial_ends_at
                            : sub?.current_period_end;

                        return (
                          <tr key={t.id} className="hover:bg-navy-50/40">
                            <td className="px-4 py-3.5">
                              <p className="font-bold text-navy-900">{t.name}</p>
                              <p className="text-xs text-slate-400">
                                {t.slug}
                                {t.phone ? ` · ${t.phone}` : ""}
                              </p>
                            </td>
                            <td className="px-4 py-3.5 text-center text-xs font-semibold tabular-nums text-slate-600">
                              {t.member_count} org · {t.product_count} produk
                            </td>
                            <td className="px-4 py-3.5 text-right">
                              <p className="font-bold tabular-nums text-navy-900">
                                {formatRupiah(t.gmv)}
                              </p>
                              <p className="text-[11px] tabular-nums text-slate-400">
                                {t.tx_count} nota · {t.customer_count} pelanggan
                              </p>
                            </td>
                            <td className="px-4 py-3.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Badge variant="navy">
                                  {sub?.plan_name ?? "-"}
                                </Badge>
                                <Badge variant={meta.variant}>
                                  {meta.label}
                                </Badge>
                              </div>
                            </td>
                            <td className="px-4 py-3.5 text-xs tabular-nums text-slate-600">
                              {expiry ? formatDateID(expiry) : "-"}
                            </td>
                            <td className="px-4 py-3.5 text-right">
                              <div className="inline-flex gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openSubModal(t)}
                                  className="inline-flex items-center gap-1 rounded-xl bg-accent-50 px-3 py-1.5 text-xs font-bold text-accent-700 hover:bg-accent-100"
                                >
                                  <Crown className="h-3.5 w-3.5" />
                                  Langganan
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openTenantModal(t)}
                                  className="inline-flex items-center gap-1 rounded-xl border border-navy-200 bg-white px-3 py-1.5 text-xs font-bold text-navy-800 hover:bg-navy-50"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                  Edit
                                </button>
                                {isSuperAdmin && (
                                  <button
                                    type="button"
                                    onClick={() => openDeleteTenantModal(t)}
                                    title={`Hapus usaha ${t.name}`}
                                    className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                    Hapus
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: PLANS */}
        {tab === "plans" && (
          <div className="grid gap-4 md:grid-cols-2">
            {data.plans.map((plan) => (
              <div
                key={plan.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-6 shadow-soft"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-lg font-extrabold text-navy-900">
                          {plan.name}
                        </h3>
                        <Badge variant={plan.is_active ? "emerald" : "slate"}>
                          {plan.is_active ? "Aktif" : "Nonaktif"}
                        </Badge>
                      </div>
                      <p className="mt-0.5 text-xs font-mono text-slate-400">
                        code: {plan.code}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => openPlanModal(plan)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-navy-800"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Edit Paket
                    </button>
                  </div>

                  <p className="mt-3 text-2xl font-extrabold tabular-nums text-accent-600">
                    {formatRupiah(plan.price_monthly)}
                    <span className="text-sm font-medium text-slate-500">
                      {" "}
                      / bulan
                    </span>
                  </p>
                  <p className="mt-2 text-sm text-slate-600">
                    {plan.description}
                  </p>

                  <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3 text-xs">
                    <div>
                      <p className="text-slate-400">Maks. Produk</p>
                      <p className="font-bold text-navy-900">
                        {plan.max_products ?? "Tanpa batas"}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-400">Maks. Anggota</p>
                      <p className="font-bold text-navy-900">
                        {plan.max_members ?? "Tanpa batas"}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* TAB: USERS */}
        {tab === "users" && (
          <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-soft">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="border-b border-slate-100 bg-slate-50/80 text-xs font-bold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3.5">Email User</th>
                    <th className="px-4 py-3.5">Level Platform</th>
                    <th className="px-4 py-3.5">Keanggotaan Usaha (Tenant)</th>
                    <th className="px-4 py-3.5">Login Terakhir</th>
                    {isSuperAdmin && (
                      <th className="px-4 py-3.5 text-right">Aksi</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {!platformMeta?.users || platformMeta.users.length === 0 ? (
                    <tr>
                      <td colSpan={isSuperAdmin ? 5 : 4} className="px-4 py-10 text-center text-sm text-slate-500">
                        Belum ada data pengguna. Jalankan migrasi{" "}
                        <code>0009_rbac_and_audit_logs.sql</code> jika belum.
                      </td>
                    </tr>
                  ) : (
                    platformMeta.users.map((u) => {
                      const canDeleteThisUser =
                        isSuperAdmin &&
                        !u.is_platform_admin &&
                        u.email.toLowerCase() !== adminEmail.toLowerCase();
                      const isDeleting = deletingUserId === u.user_id;

                      return (
                        <tr key={u.user_id} className="hover:bg-navy-50/30">
                          <td className="px-4 py-3">
                            <p className="font-bold text-navy-900">{u.email}</p>
                            <p className="text-[11px] tabular-nums text-slate-400">
                              Daftar {formatDateID(u.created_at)}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            {u.is_platform_admin ? (
                              <Badge variant="orange">
                                Developer · {u.platform_role || "superadmin"}
                              </Badge>
                            ) : (
                              <Badge variant="slate">Tenant User</Badge>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap gap-1.5">
                              {u.memberships.length === 0 ? (
                                <span className="text-xs text-slate-400">-</span>
                              ) : (
                                u.memberships.map((m) => (
                                  <Badge key={m.tenant_id} variant="navy">
                                    {m.tenant_name} ({m.role})
                                  </Badge>
                                ))
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-xs tabular-nums text-slate-500">
                            {u.last_sign_in_at
                              ? formatDateTimeID(u.last_sign_in_at)
                              : "-"}
                          </td>
                          {isSuperAdmin && (
                            <td className="px-4 py-3 text-right">
                              {canDeleteThisUser ? (
                                <button
                                  type="button"
                                  disabled={isDeleting}
                                  onClick={() =>
                                    handleDeleteUser(u.user_id, u.email)
                                  }
                                  className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                                >
                                  {isDeleting ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <Trash2 className="h-3.5 w-3.5" />
                                  )}
                                  Hapus
                                </button>
                              ) : (
                                <span className="text-[11px] text-slate-300">
                                  Dilindungi
                                </span>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB: SYSTEM LOGS */}
        {tab === "logs" && (
          <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-soft">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="border-b border-slate-100 bg-slate-50/80 text-xs font-bold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3.5">Waktu</th>
                    <th className="px-4 py-3.5">Admin</th>
                    <th className="px-4 py-3.5">Aksi</th>
                    <th className="px-4 py-3.5">Target</th>
                    <th className="px-4 py-3.5">Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {!platformMeta?.logs || platformMeta.logs.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-10 text-center text-sm text-slate-500">
                        Belum ada catatan aktivitas Admin Developer.
                      </td>
                    </tr>
                  ) : (
                    platformMeta.logs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50/60">
                        <td className="px-4 py-3 text-xs tabular-nums text-slate-500">
                          {formatDateTimeID(log.created_at)}
                        </td>
                        <td className="px-4 py-3 text-xs font-semibold text-navy-900">
                          {log.admin_email || "-"}
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant="orange">{log.action}</Badge>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {log.target_type}
                        </td>
                        <td className="px-4 py-3 font-mono text-[11px] text-slate-500">
                          {JSON.stringify(log.details)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: SYSTEM */}
        {tab === "system" && (
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-soft">
              <h2 className="text-base font-extrabold text-navy-900">
                Statistik Database Lintas Usaha
              </h2>
              <div className="mt-4 space-y-3 text-sm">
                <div className="flex justify-between border-b border-slate-100 pb-2.5">
                  <span className="text-slate-500">Total Pajak Terkumpul</span>
                  <span className="font-extrabold tabular-nums text-navy-900">
                    {formatRupiah(stats.total_tax)}
                  </span>
                </div>
                <div className="flex justify-between border-b border-slate-100 pb-2.5">
                  <span className="text-slate-500">Total Pengeluaran Tercatat</span>
                  <span className="font-extrabold tabular-nums text-rose-600">
                    {formatRupiah(stats.total_expenses)}
                  </span>
                </div>
                <div className="flex justify-between border-b border-slate-100 pb-2.5">
                  <span className="text-slate-500">Langganan Menunggak</span>
                  <span className="font-extrabold tabular-nums text-accent-600">
                    {stats.past_due_subs}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Langganan Berakhir / Batal</span>
                  <span className="font-extrabold tabular-nums text-slate-700">
                    {stats.expired_subs}
                  </span>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-navy-800 bg-navy-900 p-6 text-white shadow-card">
              <h2 className="text-base font-extrabold">
                Tambah Admin Developer Lain
              </h2>
              <p className="mt-1 text-xs text-navy-200">
                Jalankan SQL berikut di Supabase SQL Editor untuk memberikan akses
                ke email tim developer lain:
              </p>
              <pre className="mt-3 overflow-x-auto rounded-xl bg-navy-950 p-3.5 font-mono text-[11px] leading-relaxed text-accent-300">
{`INSERT INTO public.platform_admins (user_id, email, note)
SELECT id, email, 'Tim developer'
FROM auth.users
WHERE email = 'partner@lavepos.id'
ON CONFLICT (user_id) DO NOTHING;`}
              </pre>
            </div>
          </div>
        )}
      </main>

      {/* MODAL: Edit Subscription */}
      <Modal
        open={Boolean(subTarget)}
        onClose={() => setSubTarget(null)}
        title={`Kelola Langganan · ${subTarget?.name ?? ""}`}
        subtitle="Ubah paket, status aktif, atau perpanjang masa berlaku usaha."
        size="md"
      >
        <form onSubmit={handleSaveSub} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Paket Langganan
            </label>
            <select
              value={subPlanId}
              onChange={(e) => setSubPlanId(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold outline-none focus:border-accent-500 focus:bg-white"
            >
              {data.plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — {formatRupiah(p.price_monthly)}/bln
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Status Langganan
            </label>
            <select
              value={subStatus}
              onChange={(e) =>
                setSubStatus(e.target.value as SubscriptionStatus)
              }
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold outline-none focus:border-accent-500 focus:bg-white"
            >
              <option value="active">Aktif (Berbayar)</option>
              <option value="trialing">Trial</option>
              <option value="past_due">Menunggak (Past Due)</option>
              <option value="expired">Berakhir (Expired)</option>
              <option value="canceled">Dibatalkan</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Berlaku Hingga Tanggal
            </label>
            <input
              type="date"
              required
              value={subEndDate}
              onChange={(e) => setSubEndDate(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-bold tabular-nums outline-none focus:border-accent-500 focus:bg-white"
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setSubStatus("trialing");
                  setSubEndDate(addDaysIso(14));
                }}
                className="rounded-lg bg-accent-50 px-2.5 py-1 text-[11px] font-bold text-accent-700 hover:bg-accent-100"
              >
                +14 hr Trial
              </button>
              <button
                type="button"
                onClick={() => {
                  setSubStatus("active");
                  setSubEndDate(addDaysIso(30));
                }}
                className="rounded-lg bg-navy-50 px-2.5 py-1 text-[11px] font-bold text-navy-800 hover:bg-navy-100"
              >
                +30 hr Aktif
              </button>
              <button
                type="button"
                onClick={() => {
                  setSubStatus("active");
                  setSubEndDate(addDaysIso(365));
                }}
                className="rounded-lg bg-navy-50 px-2.5 py-1 text-[11px] font-bold text-navy-800 hover:bg-navy-100"
              >
                +1 Tahun Aktif
              </button>
            </div>
          </div>

          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={() => setSubTarget(null)}
              className="flex-1 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={savingSub}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-accent-500 px-4 py-2.5 text-sm font-bold text-white shadow-orange hover:bg-accent-600"
            >
              {savingSub && <Loader2 className="h-4 w-4 animate-spin" />}
              Simpan Langganan
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL: Edit Tenant */}
      <Modal
        open={Boolean(tenantTarget)}
        onClose={() => setTenantTarget(null)}
        title={`Edit Usaha · ${tenantTarget?.name ?? ""}`}
        size="md"
      >
        <form onSubmit={handleSaveTenant} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Nama Usaha
            </label>
            <input
              type="text"
              required
              value={tName}
              onChange={(e) => setTName(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-accent-500 focus:bg-white"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                No. WhatsApp
              </label>
              <input
                type="tel"
                value={tPhone}
                onChange={(e) => setTPhone(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm tabular-nums outline-none focus:border-accent-500 focus:bg-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Alamat
              </label>
              <input
                type="text"
                value={tAddress}
                onChange={(e) => setTAddress(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-accent-500 focus:bg-white"
              />
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 space-y-3">
            <label className="flex cursor-pointer items-center justify-between text-xs font-bold text-navy-900">
              <span>Aktifkan Pajak Usaha</span>
              <input
                type="checkbox"
                checked={tTaxEnabled}
                onChange={(e) => setTTaxEnabled(e.target.checked)}
                className="h-4 w-4 rounded text-accent-500"
              />
            </label>
            <div className="grid grid-cols-3 gap-2">
              <input
                type="text"
                disabled={!tTaxEnabled}
                value={tTaxName}
                onChange={(e) => setTTaxName(e.target.value)}
                placeholder="PB1"
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs disabled:opacity-50"
              />
              <input
                type="text"
                disabled={!tTaxEnabled}
                value={tTaxRate}
                onChange={(e) => setTTaxRate(e.target.value)}
                placeholder="10"
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold tabular-nums disabled:opacity-50"
              />
              <select
                disabled={!tTaxEnabled}
                value={tTaxMode}
                onChange={(e) => setTTaxMode(e.target.value as TaxMode)}
                className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs disabled:opacity-50"
              >
                <option value="exclusive">Exclusive</option>
                <option value="inclusive">Inclusive</option>
              </select>
            </div>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setTenantTarget(null)}
              className="flex-1 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={savingTenant}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-accent-500 px-4 py-2.5 text-sm font-bold text-white shadow-orange hover:bg-accent-600"
            >
              {savingTenant && <Loader2 className="h-4 w-4 animate-spin" />}
              Simpan Perubahan
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL: Edit Plan */}
      <Modal
        open={Boolean(planTarget)}
        onClose={() => setPlanTarget(null)}
        title={`Edit Paket · ${planTarget?.name ?? ""}`}
        size="md"
      >
        <form onSubmit={handleSavePlan} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Nama Paket
            </label>
            <input
              type="text"
              required
              value={pName}
              onChange={(e) => setPName(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold outline-none focus:border-accent-500 focus:bg-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Deskripsi
            </label>
            <input
              type="text"
              value={pDesc}
              onChange={(e) => setPDesc(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-accent-500 focus:bg-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Harga per Bulan (Rp)
            </label>
            <input
              type="text"
              inputMode="numeric"
              required
              value={pPriceRaw}
              onChange={(e) => {
                const n = parseRupiahInput(e.target.value);
                setPPriceRaw(new Intl.NumberFormat("id-ID").format(n));
              }}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-extrabold tabular-nums outline-none focus:border-accent-500 focus:bg-white"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Maks. Produk (kosong = ∞)
              </label>
              <input
                type="number"
                min={0}
                value={pMaxProducts}
                onChange={(e) => setPMaxProducts(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm tabular-nums outline-none focus:border-accent-500 focus:bg-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Maks. Anggota (kosong = ∞)
              </label>
              <input
                type="number"
                min={0}
                value={pMaxMembers}
                onChange={(e) => setPMaxMembers(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm tabular-nums outline-none focus:border-accent-500 focus:bg-white"
              />
            </div>
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
            <input
              type="checkbox"
              checked={pActive}
              onChange={(e) => setPActive(e.target.checked)}
              className="h-4 w-4 rounded text-accent-500"
            />
            Paket aktif & tampil di halaman Pengaturan
          </label>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setPlanTarget(null)}
              className="flex-1 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={savingPlan}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-accent-500 px-4 py-2.5 text-sm font-bold text-white shadow-orange hover:bg-accent-600"
            >
              {savingPlan && <Loader2 className="h-4 w-4 animate-spin" />}
              Simpan Paket
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL: Konfirmasi Hapus Usaha (Super Admin Only) */}
      <Modal
        open={Boolean(deleteTenantTarget)}
        onClose={() => {
          if (!deletingTenant) setDeleteTenantTarget(null);
        }}
        title={`Hapus Usaha · ${deleteTenantTarget?.name ?? ""}`}
        subtitle="Tindakan ini bersifat permanen dan tidak dapat dibatalkan."
        size="md"
      >
        {deleteTenantTarget && (
          <form onSubmit={handleConfirmDeleteTenant} className="space-y-4">
            <div className="rounded-2xl border border-rose-200 bg-rose-50/80 p-4 text-xs leading-relaxed text-rose-900">
              <p className="font-extrabold text-rose-800">
                Seluruh data milik &ldquo;{deleteTenantTarget.name}&rdquo; (
                <span className="font-mono">{deleteTenantTarget.slug}</span>)
                akan dihapus permanen:
              </p>
              <ul className="mt-2 list-disc space-y-1 pl-4 text-rose-800/90">
                <li>
                  <strong className="tabular-nums">
                    {deleteTenantTarget.product_count}
                  </strong>{" "}
                  produk, stok bahan baku, dan resep HPP
                </li>
                <li>
                  <strong className="tabular-nums">
                    {deleteTenantTarget.tx_count}
                  </strong>{" "}
                  riwayat transaksi ({formatRupiah(deleteTenantTarget.gmv)}),
                  shift, dan pengeluaran
                </li>
                <li>
                  <strong className="tabular-nums">
                    {deleteTenantTarget.customer_count}
                  </strong>{" "}
                  data pelanggan &amp;{" "}
                  <strong className="tabular-nums">
                    {deleteTenantTarget.member_count}
                  </strong>{" "}
                  keanggotaan tim beserta status langganannya
                </li>
              </ul>
            </div>

            <label className="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
              <input
                type="checkbox"
                checked={deleteOrphanOwners}
                onChange={(e) => setDeleteOrphanOwners(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
              />
              <div>
                <p className="font-bold text-navy-900">
                  Sekaligus hapus akun Pemilik (owner) usaha ini
                </p>
                <p className="mt-0.5 text-slate-500">
                  Hanya menghapus akun owner yang tidak memiliki usaha lain dan
                  bukan Admin Developer.
                </p>
              </div>
            </label>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                disabled={deletingTenant}
                onClick={() => setDeleteTenantTarget(null)}
                className="flex-1 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={deletingTenant}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-rose-700 disabled:opacity-60"
              >
                {deletingTenant ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 className="h-4 w-4" />
                )}
                Ya, Hapus Usaha
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
