"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  ArrowLeft,
  Building2,
  CheckCircle2,
  Clock,
  CreditCard,
  Crown,
  Eye,
  ImagePlus,
  Landmark,
  Loader2,
  LogOut,
  Pencil,
  QrCode,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  TrendingUp,
  Users,
  Wallet,
  X,
  XCircle,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type {
  Plan,
  PlatformBillingSettings,
  SubscriptionPaymentStatus,
  SubscriptionStatus,
  TaxMode,
} from "@/types/database";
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

export interface AdminPaymentRow {
  id: string;
  tenant_id: string;
  tenant_name: string;
  tenant_slug: string;
  tenant_phone: string | null;
  plan_id: string;
  plan_name: string;
  plan_code: string;
  duration_months: 1 | 3 | 6 | 12;
  amount: number;
  sender_name: string;
  sender_bank: string | null;
  proof_path: string;
  notes: string | null;
  status: SubscriptionPaymentStatus;
  submitted_email: string | null;
  reviewed_at: string | null;
  admin_note: string | null;
  created_at: string;
}

export interface AdminPaymentsPayload {
  pending_count: number;
  billing_settings: PlatformBillingSettings | null;
  payments: AdminPaymentRow[];
}

export function AdminClient({
  adminEmail,
  initialData,
  initialPlatformMeta,
  initialPaymentsMeta = null,
}: {
  adminEmail: string;
  initialData: AdminOverviewData;
  initialPlatformMeta?: PlatformMetaPayload | null;
  initialPaymentsMeta?: AdminPaymentsPayload | null;
}) {
  const router = useRouter();
  const toast = useToast();

  const [data, setData] = useState<AdminOverviewData>(initialData);
  const [platformMeta, setPlatformMeta] = useState<PlatformMetaPayload | null>(
    initialPlatformMeta ?? null
  );
  const [paymentsMeta, setPaymentsMeta] = useState<AdminPaymentsPayload | null>(
    initialPaymentsMeta
  );
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<
    "tenants" | "payments" | "plans" | "users" | "logs" | "system"
  >("tenants");

  const [paymentStatusFilter, setPaymentStatusFilter] = useState<
    "all" | SubscriptionPaymentStatus
  >("all");
  const [paymentSearch, setPaymentSearch] = useState("");
  const [loadingProofId, setLoadingProofId] = useState<string | null>(null);
  const [proofPreviewUrl, setProofPreviewUrl] = useState<string | null>(null);
  const [reviewTarget, setReviewTarget] = useState<{
    payment: AdminPaymentRow;
    decision: "approve" | "reject";
  } | null>(null);
  const [reviewNote, setReviewNote] = useState("");
  const [submittingReview, setSubmittingReview] = useState(false);

  // Billing / Bank Settings Modal
  const [billingModalOpen, setBillingModalOpen] = useState(false);
  const [bBankName, setBBankName] = useState(
    initialPaymentsMeta?.billing_settings?.bank_name ?? "Transfer Bank / QRIS"
  );
  const [bAccountNumber, setBAccountNumber] = useState(
    initialPaymentsMeta?.billing_settings?.account_number ?? ""
  );
  const [bAccountHolder, setBAccountHolder] = useState(
    initialPaymentsMeta?.billing_settings?.account_holder ?? "Admin LavePOS"
  );
  const [bInstructions, setBInstructions] = useState(
    initialPaymentsMeta?.billing_settings?.instructions ?? ""
  );
  const [bQrisUrl, setBQrisUrl] = useState<string | null>(
    initialPaymentsMeta?.billing_settings?.qris_image_url ?? null
  );
  const [bQrisFile, setBQrisFile] = useState<File | null>(null);
  const [bQrisPreview, setBQrisPreview] = useState<string | null>(
    initialPaymentsMeta?.billing_settings?.qris_image_url ?? null
  );
  const [savingBilling, setSavingBilling] = useState(false);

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
      const [
        { data: fresh, error },
        { data: meta },
        { data: payData },
      ] = await Promise.all([
        supabase.rpc("admin_get_overview"),
        supabase.rpc("admin_get_users_and_logs"),
        supabase.rpc("admin_get_subscription_payments"),
      ]);
      if (error) throw error;
      setData(fresh as AdminOverviewData);
      if (meta) setPlatformMeta(meta as PlatformMetaPayload);
      if (payData) setPaymentsMeta(payData as AdminPaymentsPayload);
      toast.success("Data diperbarui");
    } catch (err) {
      toast.error("Gagal memuat ulang data", getReadableErrorMessage(err));
    } finally {
      setRefreshing(false);
    }
  };

  const pendingPaymentsCount = paymentsMeta?.pending_count ?? 0;

  const filteredPayments = useMemo(() => {
    const list = paymentsMeta?.payments ?? [];
    const q = paymentSearch.trim().toLowerCase();
    return list.filter((p) => {
      if (paymentStatusFilter !== "all" && p.status !== paymentStatusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        p.tenant_name.toLowerCase().includes(q) ||
        p.tenant_slug.toLowerCase().includes(q) ||
        p.sender_name.toLowerCase().includes(q) ||
        (p.sender_bank && p.sender_bank.toLowerCase().includes(q)) ||
        (p.submitted_email && p.submitted_email.toLowerCase().includes(q))
      );
    });
  }, [paymentsMeta?.payments, paymentSearch, paymentStatusFilter]);

  const handleViewProof = async (payment: AdminPaymentRow) => {
    setLoadingProofId(payment.id);
    try {
      const supabase = createClient();
      const { data: signed, error } = await supabase.storage
        .from("payment-proofs")
        .createSignedUrl(payment.proof_path, 3600);
      if (error || !signed?.signedUrl) {
        throw error || new Error("Gagal memuat gambar bukti transfer.");
      }
      setProofPreviewUrl(signed.signedUrl);
    } catch (err) {
      toast.error(
        "Tidak dapat membuka bukti transfer",
        getReadableErrorMessage(err)
      );
    } finally {
      setLoadingProofId(null);
    }
  };

  const openReviewModal = (
    payment: AdminPaymentRow,
    decision: "approve" | "reject"
  ) => {
    if (!isSuperAdmin) return;
    setReviewTarget({ payment, decision });
    setReviewNote("");
  };

  const handleConfirmReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin || !reviewTarget) return;

    setSubmittingReview(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc(
        "admin_review_subscription_payment",
        {
          p_payment_id: reviewTarget.payment.id,
          p_decision: reviewTarget.decision,
          p_admin_note: reviewNote.trim() || null,
        }
      );
      if (error) throw error;

      toast.success(
        reviewTarget.decision === "approve"
          ? `Pembayaran "${reviewTarget.payment.tenant_name}" disetujui & paket aktif!`
          : `Pembayaran "${reviewTarget.payment.tenant_name}" ditolak.`
      );
      setReviewTarget(null);
      await reloadOverview();
      router.refresh();
    } catch (err) {
      toast.error(
        "Gagal memproses konfirmasi pembayaran",
        getReadableErrorMessage(err)
      );
    } finally {
      setSubmittingReview(false);
    }
  };

  const openBillingModal = () => {
    const bs = paymentsMeta?.billing_settings;
    setBBankName(bs?.bank_name ?? "Transfer Bank / QRIS");
    setBAccountNumber(bs?.account_number ?? "");
    setBAccountHolder(bs?.account_holder ?? "Admin LavePOS");
    setBInstructions(bs?.instructions ?? "");
    setBQrisUrl(bs?.qris_image_url ?? null);
    setBQrisPreview(bs?.qris_image_url ?? null);
    setBQrisFile(null);
    setBillingModalOpen(true);
  };

  const handleQrisFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const allowed = ["image/jpeg", "image/png", "image/webp"];
    if (!allowed.includes(file.type)) {
      toast.error("Format QRIS tidak didukung", "Gunakan JPG, PNG, atau WebP.");
      e.target.value = "";
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      toast.error("Ukuran gambar QRIS terlalu besar", "Maksimal 4 MB.");
      e.target.value = "";
      return;
    }
    setBQrisFile(file);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setBQrisPreview(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSaveBilling = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin) return;
    setSavingBilling(true);
    try {
      const supabase = createClient();
      let finalQrisUrl = bQrisUrl;

      if (bQrisFile) {
        const ext = bQrisFile.name.split(".").pop()?.toLowerCase() || "png";
        const safeExt = ["jpg", "jpeg", "png", "webp"].includes(ext) ? ext : "png";
        const filePath = `qris/qris-${Date.now()}.${safeExt}`;

        const { error: uploadErr } = await supabase.storage
          .from("platform-assets")
          .upload(filePath, bQrisFile, {
            cacheControl: "3600",
            upsert: false,
            contentType: bQrisFile.type,
          });

        if (uploadErr) {
          throw new Error(
            uploadErr.message.includes("Bucket not found")
              ? "Bucket QRIS (platform-assets) belum tersedia. Jalankan migrasi 0020_billing_qris_image.sql di Supabase SQL Editor."
              : `Gagal mengunggah gambar QRIS: ${uploadErr.message}`
          );
        }

        const { data: pubData } = supabase.storage
          .from("platform-assets")
          .getPublicUrl(filePath);
        finalQrisUrl = pubData.publicUrl;
      }

      const { error } = await supabase.rpc("admin_update_billing_settings", {
        p_bank_name: bBankName.trim(),
        p_account_number: bAccountNumber.trim(),
        p_account_holder: bAccountHolder.trim(),
        p_instructions: bInstructions.trim(),
        p_qris_image_url: finalQrisUrl,
      });
      if (error) throw error;
      toast.success("Info rekening & QRIS pembayaran berhasil diperbarui!");
      setBillingModalOpen(false);
      await reloadOverview();
    } catch (err) {
      toast.error(
        "Gagal menyimpan info pembayaran",
        getReadableErrorMessage(err)
      );
    } finally {
      setSavingBilling(false);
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
    <div className="min-h-screen overflow-x-hidden bg-canvas">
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
              {
                id: "payments",
                label: "Konfirmasi Bayar",
                badge: pendingPaymentsCount,
              },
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
                "inline-flex shrink-0 items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition sm:text-sm",
                tab === item.id
                  ? "bg-navy-900 text-white shadow-sm"
                  : "text-slate-600 hover:bg-navy-50 hover:text-navy-900"
              )}
            >
              {item.label}
              {"badge" in item && item.badge > 0 && (
                <span className="inline-flex min-w-[20px] items-center justify-center rounded-full bg-accent-500 px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums text-white">
                  {item.badge}
                </span>
              )}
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

        {/* TAB: PAYMENTS APPROVAL */}
        {tab === "payments" && (
          <div className="space-y-4">
            {/* Info Rekening Tujuan Saat Ini */}
            <div className="flex flex-col gap-3 rounded-2xl border border-navy-200 bg-white p-4 shadow-soft sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3 min-w-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-navy-900 text-accent-400">
                  <Landmark className="h-5 w-5" />
                </div>
                <div className="min-w-0 text-xs">
                  <p className="font-bold text-navy-900">
                    Rekening Tujuan Pembayaran:{" "}
                    {paymentsMeta?.billing_settings?.bank_name ??
                      "Transfer Bank / QRIS"}
                  </p>
                  <p className="mt-0.5 break-words font-mono font-bold text-accent-600">
                    {paymentsMeta?.billing_settings?.account_number ?? "-"} · a.n.{" "}
                    {paymentsMeta?.billing_settings?.account_holder ??
                      "Admin LavePOS"}
                  </p>
                  {paymentsMeta?.billing_settings?.qris_image_url && (
                    <div className="mt-2 inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-2.5 py-1 text-[11px] font-bold text-emerald-800">
                      <QrCode className="h-3.5 w-3.5" />
                      QRIS Aktif
                      <a
                        href={paymentsMeta.billing_settings.qris_image_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline hover:text-emerald-900"
                      >
                        Lihat QRIS
                      </a>
                    </div>
                  )}
                </div>
              </div>
              {isSuperAdmin && (
                <button
                  type="button"
                  onClick={openBillingModal}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-navy-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-navy-800"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Atur Rekening &amp; QRIS
                </button>
              )}
            </div>

            {/* Filter & Search */}
            <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-soft sm:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={paymentSearch}
                  onChange={(e) => setPaymentSearch(e.target.value)}
                  placeholder="Cari nama usaha, pengirim, atau bank..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-10 pr-4 text-sm outline-none focus:border-accent-500 focus:bg-white"
                />
              </div>
              <select
                value={paymentStatusFilter}
                onChange={(e) =>
                  setPaymentStatusFilter(
                    e.target.value as "all" | SubscriptionPaymentStatus
                  )
                }
                className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm font-semibold text-navy-900 outline-none focus:border-accent-500"
              >
                <option value="all">Semua Status</option>
                <option value="pending">Menunggu Verifikasi</option>
                <option value="approved">Disetujui</option>
                <option value="rejected">Ditolak</option>
              </select>
            </div>

            {!paymentsMeta ? (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-xs text-amber-900">
                Data konfirmasi pembayaran belum tersedia. Jalankan migrasi{" "}
                <code className="font-mono font-bold">
                  0019_subscription_payments.sql
                </code>{" "}
                di Supabase SQL Editor lalu klik <strong>Refresh</strong>.
              </div>
            ) : filteredPayments.length === 0 ? (
              <div className="rounded-2xl border border-slate-200/80 bg-white px-4 py-12 text-center text-sm text-slate-500 shadow-soft">
                Belum ada konfirmasi pembayaran yang cocok dengan filter.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredPayments.map((p) => (
                  <div
                    key={p.id}
                    className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-soft sm:flex-row sm:items-center sm:p-5"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-extrabold text-navy-900">
                          {p.tenant_name}
                        </span>
                        <Badge variant="navy">
                          {p.plan_name} · {p.duration_months} Bulan
                        </Badge>
                        {p.status === "pending" ? (
                          <Badge variant="orange">
                            <Clock className="h-3 w-3" />
                            Menunggu Verifikasi
                          </Badge>
                        ) : p.status === "approved" ? (
                          <Badge variant="emerald">Disetujui</Badge>
                        ) : (
                          <Badge variant="rose">Ditolak</Badge>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                        <span>
                          Nominal:{" "}
                          <strong className="font-extrabold tabular-nums text-accent-600">
                            {formatRupiah(p.amount)}
                          </strong>
                        </span>
                        <span>
                          Pengirim:{" "}
                          <strong className="text-navy-900">
                            {p.sender_bank ? `${p.sender_bank} - ` : ""}
                            {p.sender_name}
                          </strong>
                        </span>
                        <span className="tabular-nums text-slate-400">
                          {formatDateTimeID(p.created_at)}
                        </span>
                      </div>

                      {(p.notes || p.admin_note) && (
                        <div className="flex flex-wrap gap-2 pt-0.5 text-[11px]">
                          {p.notes && (
                            <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-slate-700">
                              Catatan User: {p.notes}
                            </span>
                          )}
                          {p.admin_note && (
                            <span className="rounded-lg bg-navy-50 px-2.5 py-1 font-medium text-navy-800">
                              Catatan Admin: {p.admin_note}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={loadingProofId === p.id}
                        onClick={() => handleViewProof(p)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-navy-200 bg-white px-3 py-2 text-xs font-bold text-navy-800 hover:bg-navy-50 disabled:opacity-50"
                      >
                        {loadingProofId === p.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" />
                        )}
                        Lihat Bukti
                      </button>

                      {isSuperAdmin && p.status === "pending" && (
                        <>
                          <button
                            type="button"
                            onClick={() => openReviewModal(p, "approve")}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => openReviewModal(p, "reject")}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Tolak
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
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
            <div className="min-w-0 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-soft sm:p-6">
              <h2 className="text-base font-extrabold text-navy-900">
                Statistik Database Lintas Usaha
              </h2>
              <div className="mt-4 space-y-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <span className="text-slate-500">Total Pajak Terkumpul</span>
                  <span className="font-extrabold tabular-nums text-navy-900">
                    {formatRupiah(stats.total_tax)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <span className="text-slate-500">Total Pengeluaran Tercatat</span>
                  <span className="font-extrabold tabular-nums text-rose-600">
                    {formatRupiah(stats.total_expenses)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <span className="text-slate-500">Langganan Menunggak</span>
                  <span className="font-extrabold tabular-nums text-accent-600">
                    {stats.past_due_subs}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-slate-500">Langganan Berakhir / Batal</span>
                  <span className="font-extrabold tabular-nums text-slate-700">
                    {stats.expired_subs}
                  </span>
                </div>
              </div>
            </div>

            <div className="min-w-0 rounded-2xl border border-navy-800 bg-navy-900 p-4 text-white shadow-card sm:p-6">
              <h2 className="text-base font-extrabold">
                Tambah Admin Developer Lain
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-navy-200">
                Jalankan SQL berikut di Supabase SQL Editor untuk memberikan akses
                ke email tim developer lain:
              </p>
              <pre className="mt-3 max-w-full overflow-x-auto whitespace-pre-wrap break-words rounded-xl bg-navy-950 p-3.5 font-mono text-[11px] leading-relaxed text-accent-300 sm:whitespace-pre sm:break-normal">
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
      {/* MODAL: Preview Bukti Transfer */}
      <Modal
        open={Boolean(proofPreviewUrl)}
        onClose={() => setProofPreviewUrl(null)}
        title="Bukti Transfer Pembayaran"
        size="md"
      >
        {proofPreviewUrl && (
          <div className="space-y-3">
            <div className="max-h-[65vh] overflow-auto rounded-2xl border border-slate-200 bg-slate-50 p-2">
              <img
                src={proofPreviewUrl}
                alt="Bukti transfer pelanggan"
                className="mx-auto max-h-[60vh] w-auto rounded-xl object-contain"
              />
            </div>
            <div className="flex justify-end gap-2">
              <a
                href={proofPreviewUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-xl bg-navy-900 px-4 py-2 text-xs font-bold text-white hover:bg-navy-800"
              >
                Buka Ukuran Penuh
              </a>
              <button
                type="button"
                onClick={() => setProofPreviewUrl(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600"
              >
                Tutup
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* MODAL: Approve / Tolak Pembayaran (Super Admin Only) */}
      <Modal
        open={Boolean(reviewTarget)}
        onClose={() => {
          if (!submittingReview) setReviewTarget(null);
        }}
        title={
          reviewTarget?.decision === "approve"
            ? `Setujui Pembayaran · ${reviewTarget?.payment.tenant_name ?? ""}`
            : `Tolak Pembayaran · ${reviewTarget?.payment.tenant_name ?? ""}`
        }
        subtitle={
          reviewTarget?.decision === "approve"
            ? "Paket langganan usaha ini akan langsung aktif dan diperpanjang otomatis."
            : "Berikan alasan penolakan agar pemilik usaha dapat mengirim ulang bukti yang sesuai."
        }
        size="md"
      >
        {reviewTarget && (
          <form onSubmit={handleConfirmReview} className="space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-1">
              <p className="font-bold text-navy-900">
                Paket {reviewTarget.payment.plan_name} ·{" "}
                {reviewTarget.payment.duration_months} Bulan
              </p>
              <p className="font-extrabold tabular-nums text-accent-600">
                Nominal: {formatRupiah(reviewTarget.payment.amount)}
              </p>
              <p className="text-slate-600">
                Pengirim:{" "}
                {reviewTarget.payment.sender_bank
                  ? `${reviewTarget.payment.sender_bank} - `
                  : ""}
                {reviewTarget.payment.sender_name}
              </p>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Catatan Admin{" "}
                {reviewTarget.decision === "reject"
                  ? "(Disarankan diisi)"
                  : "(Opsional)"}
              </label>
              <input
                type="text"
                value={reviewNote}
                onChange={(e) => setReviewNote(e.target.value)}
                placeholder={
                  reviewTarget.decision === "approve"
                    ? "Contoh: Transfer terverifikasi masuk"
                    : "Contoh: Nominal transfer tidak sesuai / bukti buram"
                }
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-accent-500 focus:bg-white"
              />
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                disabled={submittingReview}
                onClick={() => setReviewTarget(null)}
                className="flex-1 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submittingReview}
                className={cn(
                  "inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60",
                  reviewTarget.decision === "approve"
                    ? "bg-emerald-600 hover:bg-emerald-700"
                    : "bg-rose-600 hover:bg-rose-700"
                )}
              >
                {submittingReview && (
                  <Loader2 className="h-4 w-4 animate-spin" />
                )}
                {reviewTarget.decision === "approve"
                  ? "Ya, Setujui & Aktifkan"
                  : "Ya, Tolak Pembayaran"}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* MODAL: Atur Rekening Tujuan Pembayaran */}
      <Modal
        open={billingModalOpen}
        onClose={() => {
          if (!savingBilling) setBillingModalOpen(false);
        }}
        title="Pengaturan Rekening Tujuan Pembayaran"
        subtitle="Informasi ini ditampilkan kepada Owner saat akan mengunggah bukti transfer."
        size="md"
      >
        <form onSubmit={handleSaveBilling} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Nama Bank / Metode Pembayaran
            </label>
            <input
              type="text"
              required
              value={bBankName}
              onChange={(e) => setBBankName(e.target.value)}
              placeholder="Contoh: BCA / Mandiri / QRIS LavePOS"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-accent-500 focus:bg-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Nomor Rekening / ID Pembayaran
            </label>
            <input
              type="text"
              required
              value={bAccountNumber}
              onChange={(e) => setBAccountNumber(e.target.value)}
              placeholder="Contoh: 1234567890"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-mono font-bold outline-none focus:border-accent-500 focus:bg-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Atas Nama Pemilik Rekening
            </label>
            <input
              type="text"
              required
              value={bAccountHolder}
              onChange={(e) => setBAccountHolder(e.target.value)}
              placeholder="Contoh: PT LavePOS Indonesia"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-accent-500 focus:bg-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Gambar QRIS Pembayaran (Opsional)
            </label>
            <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-3.5">
              {bQrisPreview ? (
                <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-1">
                  <img
                    src={bQrisPreview}
                    alt="Preview QRIS"
                    className="h-full w-full object-contain"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setBQrisFile(null);
                      setBQrisPreview(null);
                      setBQrisUrl(null);
                    }}
                    aria-label="Hapus gambar QRIS"
                    className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-navy-900/80 text-white hover:bg-rose-600"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ) : (
                <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-400">
                  <QrCode className="h-7 w-7" />
                </div>
              )}

              <div className="min-w-0 flex-1 text-xs">
                <p className="font-semibold text-navy-900">
                  {bQrisFile
                    ? bQrisFile.name
                    : bQrisPreview
                    ? "Gambar QRIS terpasang"
                    : "Belum ada gambar QRIS"}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Format JPG, PNG, atau WebP · Maks. 4 MB. Tampil di modal
                  pembayaran Owner.
                </p>
                <label className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-navy-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-navy-800">
                  <ImagePlus className="h-3.5 w-3.5" />
                  {bQrisPreview ? "Ganti Gambar QRIS" : "Upload Gambar QRIS"}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleQrisFileSelect}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Instruksi Tambahan
            </label>
            <input
              type="text"
              value={bInstructions}
              onChange={(e) => setBInstructions(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-accent-500 focus:bg-white"
            />
          </div>
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              disabled={savingBilling}
              onClick={() => setBillingModalOpen(false)}
              className="flex-1 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={savingBilling}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-accent-500 px-4 py-2.5 text-sm font-bold text-white shadow-orange hover:bg-accent-600 disabled:opacity-60"
            >
              {savingBilling && <Loader2 className="h-4 w-4 animate-spin" />}
              Simpan Info Bayar
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
