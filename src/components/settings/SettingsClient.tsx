"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Crown,
  ExternalLink,
  Eye,
  Headset,
  ImagePlus,
  Landmark,
  Link2,
  Loader2,
  Mail,
  MessageCircle,
  QrCode,
  ReceiptText,
  RefreshCw,
  Save,
  ShieldCheck,
  Store,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type {
  ActiveTenantContext,
  MemberRole,
  Plan,
  PlatformBillingSettings,
  SubscriptionPayment,
  TaxMode,
  TenantInvitation,
  TenantMember,
} from "@/types/database";
import { formatDateID, formatDateTimeID, formatRupiah } from "@/lib/format";
import { buildSupportWhatsAppUrl, SUPPORT_WA_DISPLAY } from "@/lib/constants";
import { calculateCheckoutTotals } from "@/lib/tax";
import { normalizeWhatsAppNumber } from "@/lib/whatsapp";
import { cn, getAppBaseUrl, getReadableErrorMessage } from "@/lib/utils";
import { useToast } from "@/components/ui/ToastProvider";
import { Badge } from "@/components/ui/Badge";
import { Modal } from "@/components/ui/Modal";
import { MenuQrModal } from "@/components/storefront/MenuQrModal";

const ROLE_LABELS = {
  owner: "Pemilik",
  admin: "Admin",
  cashier: "Kasir",
};

export function SettingsClient({
  context,
  plans,
  members,
  initialInvitations = [],
  billingSettings = null,
  initialPayments = [],
}: {
  context: ActiveTenantContext;
  plans: Plan[];
  members: TenantMember[];
  initialInvitations?: TenantInvitation[];
  billingSettings?: PlatformBillingSettings | null;
  initialPayments?: SubscriptionPayment[];
}) {
  const router = useRouter();
  const toast = useToast();
  const isOwner = context.member.role === "owner";
  const canEdit = isOwner;
  const [team, setTeam] = useState<TenantMember[]>(members);
  const [invitations, setInvitations] =
    useState<TenantInvitation[]>(initialInvitations);
  const [updatingMemberId, setUpdatingMemberId] = useState<string | null>(null);

  // Payment confirmation (Upload Bukti Transfer) state
  const [payments, setPayments] =
    useState<SubscriptionPayment[]>(initialPayments);
  const [payModalOpen, setPayModalOpen] = useState(false);
  const [payPlanId, setPayPlanId] = useState<string>(
    context.subscription?.plan_id ?? plans[0]?.id ?? ""
  );
  const [payDuration, setPayDuration] = useState<1 | 3 | 6 | 12>(1);
  const [paySenderBank, setPaySenderBank] = useState("");
  const [paySenderName, setPaySenderName] = useState("");
  const [payNotes, setPayNotes] = useState("");
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofPreview, setProofPreview] = useState<string | null>(null);
  const [submittingPay, setSubmittingPay] = useState(false);

  // Proof viewer modal state
  const [viewProofUrl, setViewProofUrl] = useState<string | null>(null);
  const [loadingProofId, setLoadingProofId] = useState<string | null>(null);

  const hasPendingPayment = payments.some((p) => p.status === "pending");
  const selectedPayPlan =
    plans.find((p) => p.id === payPlanId) ?? plans[0] ?? null;
  const totalPayAmount = (selectedPayPlan?.price_monthly ?? 0) * payDuration;

  const openPaymentModal = (planId?: string) => {
    if (!isOwner) return;
    if (planId) setPayPlanId(planId);
    else if (!payPlanId && plans[0]) setPayPlanId(plans[0].id);
    setPayModalOpen(true);
  };

  const handleProofFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const allowed = ["image/jpeg", "image/png", "image/webp"];
    if (!allowed.includes(file.type)) {
      toast.error("Format file tidak didukung", "Gunakan JPG, PNG, atau WebP.");
      e.target.value = "";
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      toast.error("Ukuran gambar terlalu besar", "Maksimal 4 MB.");
      e.target.value = "";
      return;
    }
    setProofFile(file);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setProofPreview(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner || !selectedPayPlan) return;
    if (!proofFile) {
      toast.error("Bukti transfer belum dipilih", "Unggah foto/screenshot bukti transfer terlebih dahulu.");
      return;
    }
    if (paySenderName.trim().length < 2) {
      toast.error("Nama pengirim wajib diisi.");
      return;
    }

    setSubmittingPay(true);
    try {
      const supabase = createClient();
      const ext = proofFile.name.split(".").pop()?.toLowerCase() || "jpg";
      const safeExt = ["jpg", "jpeg", "png", "webp"].includes(ext) ? ext : "jpg";
      const filePath = `${context.tenant.id}/proof-${Date.now()}.${safeExt}`;

      const { error: uploadError } = await supabase.storage
        .from("payment-proofs")
        .upload(filePath, proofFile, {
          cacheControl: "3600",
          upsert: false,
          contentType: proofFile.type,
        });

      if (uploadError) {
        throw new Error(
          uploadError.message.includes("Bucket not found")
            ? "Bucket bukti transfer belum tersedia. Jalankan migrasi 0019_subscription_payments.sql di Supabase SQL Editor."
            : `Gagal mengunggah bukti transfer: ${uploadError.message}`
        );
      }

      const { error: rpcError } = await supabase.rpc(
        "submit_subscription_payment",
        {
          p_tenant_id: context.tenant.id,
          p_plan_id: selectedPayPlan.id,
          p_duration_months: payDuration,
          p_sender_name: paySenderName.trim(),
          p_sender_bank: paySenderBank.trim() || null,
          p_proof_path: filePath,
          p_notes: payNotes.trim() || null,
        }
      );

      if (rpcError) throw rpcError;

      const { data: refreshed } = await supabase
        .from("subscription_payments")
        .select("*, plans(id, name, code)")
        .eq("tenant_id", context.tenant.id)
        .order("created_at", { ascending: false })
        .limit(20);

      if (refreshed) {
        setPayments(refreshed as SubscriptionPayment[]);
      }

      toast.success(
        "Konfirmasi pembayaran terkirim!",
        "Super Admin akan memverifikasi bukti transfer dan mengaktifkan paket Anda."
      );
      setPayModalOpen(false);
      setProofFile(null);
      setProofPreview(null);
      setPayNotes("");
      router.refresh();
    } catch (err) {
      toast.error(
        "Gagal mengirim konfirmasi pembayaran",
        getReadableErrorMessage(err)
      );
    } finally {
      setSubmittingPay(false);
    }
  };

  const handleOpenProof = async (payment: SubscriptionPayment) => {
    setLoadingProofId(payment.id);
    try {
      const supabase = createClient();
      const { data, error } = await supabase.storage
        .from("payment-proofs")
        .createSignedUrl(payment.proof_path, 3600);
      if (error || !data?.signedUrl) throw error || new Error("Gagal memuat gambar.");
      setViewProofUrl(data.signedUrl);
    } catch (err) {
      toast.error("Tidak dapat membuka bukti transfer", getReadableErrorMessage(err));
    } finally {
      setLoadingProofId(null);
    }
  };

  // Add / Invite Member form state
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteName, setInviteName] = useState("");
  const [inviteRole, setInviteRole] = useState<"admin" | "cashier">("cashier");
  const [inviting, setInviting] = useState(false);
  const [latestInviteUrl, setLatestInviteUrl] = useState<string | null>(null);

  const activeOwnerCount = team.filter(
    (m) => m.role === "owner" && m.is_active
  ).length;

  const handleAddOrInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    if (!inviteEmail.trim()) return;

    setInviting(true);
    setLatestInviteUrl(null);
    try {
      const supabase = createClient();
      const { data, error } = await supabase.rpc("owner_add_or_invite_member", {
        p_tenant_id: context.tenant.id,
        p_email: inviteEmail.trim(),
        p_display_name: inviteName.trim() || null,
        p_role: inviteRole,
      });
      if (error) throw error;

      const res = data as {
        mode: "added" | "reactivated" | "invited";
        member?: TenantMember;
        invitation?: TenantInvitation;
      };

      if ((res.mode === "added" || res.mode === "reactivated") && res.member) {
        setTeam((prev) => {
          const exists = prev.some((m) => m.id === res.member!.id);
          return exists
            ? prev.map((m) => (m.id === res.member!.id ? res.member! : m))
            : [...prev, res.member!];
        });
        toast.success(
          res.mode === "reactivated"
            ? "Anggota diaktifkan kembali!"
            : "Anggota langsung ditambahkan ke tim!",
          `${res.member.display_name} sekarang memiliki akses sebagai ${
            ROLE_LABELS[res.member.role]
          }.`
        );
      } else if (res.mode === "invited" && res.invitation) {
        setInvitations((prev) => [
          res.invitation!,
          ...prev.filter((inv) => inv.id !== res.invitation!.id),
        ]);
        const url = `${getAppBaseUrl()}/invite/${res.invitation.token}`;
        setLatestInviteUrl(url);

        // Kirim email undangan otomatis lewat Nodemailer SMTP
        const mailRes = await fetch("/api/team/send-invite", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            tenantId: context.tenant.id,
            email: res.invitation.email,
            displayName: res.invitation.display_name,
            role: res.invitation.role,
            token: res.invitation.token,
            businessName: context.tenant.name,
          }),
        });
        const mailData = (await mailRes.json().catch(() => ({}))) as {
          ok?: boolean;
          message?: string;
        };

        if (mailRes.ok && mailData.ok) {
          toast.success(
            "Undangan terkirim ke email!",
            `Email undangan telah dikirim ke ${res.invitation.email}.`
          );
        } else {
          toast.info(
            "Undangan dibuat, email belum terkirim",
            mailData.message || "Salin & bagikan link undangan secara manual."
          );
        }
      }

      setInviteEmail("");
      setInviteName("");
      router.refresh();
    } catch (err) {
      toast.error("Gagal menambah anggota", getReadableErrorMessage(err));
    } finally {
      setInviting(false);
    }
  };

  const handleToggleMemberActive = async (member: TenantMember) => {
    if (!isOwner) return;
    if (member.user_id === context.userId) {
      toast.error("Anda tidak dapat menonaktifkan akun sendiri.");
      return;
    }
    if (member.role === "owner" && member.is_active && activeOwnerCount <= 1) {
      toast.error("Pemilik terakhir tidak dapat dinonaktifkan.");
      return;
    }

    const nextActive = !member.is_active;
    setUpdatingMemberId(member.id);
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("owner_update_member", {
        p_tenant_id: context.tenant.id,
        p_member_id: member.id,
        p_role: member.role,
        p_is_active: nextActive,
      });
      if (error) throw error;
      setTeam((prev) =>
        prev.map((m) =>
          m.id === member.id ? { ...m, is_active: nextActive } : m
        )
      );
      toast.success(
        nextActive
          ? `"${member.display_name}" diaktifkan`
          : `"${member.display_name}" dinonaktifkan`
      );
      router.refresh();
    } catch (err) {
      toast.error("Gagal mengubah status anggota", getReadableErrorMessage(err));
    } finally {
      setUpdatingMemberId(null);
    }
  };

  const handleCopyInviteLink = async (token: string) => {
    const url = `${getAppBaseUrl()}/invite/${token}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link undangan disalin!");
    } catch {
      toast.error("Gagal menyalin link otomatis.");
    }
  };

  const handleResendInvite = async (inv: TenantInvitation) => {
    setUpdatingMemberId(inv.id);
    try {
      const supabase = createClient();
      const { data, error } = await supabase.rpc("owner_resend_invitation", {
        p_tenant_id: context.tenant.id,
        p_invitation_id: inv.id,
      });
      if (error) throw error;
      const updated = data as {
        id: string;
        token: string;
        expires_at: string;
        status: TenantInvitation["status"];
      };
      setInvitations((prev) =>
        prev.map((x) => (x.id === inv.id ? { ...x, ...updated } : x))
      );
      const url = `${getAppBaseUrl()}/invite/${updated.token}`;
      setLatestInviteUrl(url);

      // Kirim ulang email undangan lewat Nodemailer SMTP
      const mailRes = await fetch("/api/team/send-invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tenantId: context.tenant.id,
          email: inv.email,
          displayName: inv.display_name,
          role: inv.role,
          token: updated.token,
          businessName: context.tenant.name,
        }),
      });
      const mailData = (await mailRes.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
      };

      if (mailRes.ok && mailData.ok) {
        toast.success(
          "Email undangan dikirim ulang!",
          `Tautan baru (+7 hari) terkirim ke ${inv.email}.`
        );
      } else {
        toast.info(
          "Link diperbarui (+7 hari)",
          mailData.message || "Salin & bagikan link undangan secara manual."
        );
      }
    } catch (err) {
      toast.error("Gagal memperbarui undangan", getReadableErrorMessage(err));
    } finally {
      setUpdatingMemberId(null);
    }
  };

  const handleRevokeInvite = async (inv: TenantInvitation) => {
    if (!window.confirm(`Batalkan undangan untuk ${inv.email}?`)) return;
    setUpdatingMemberId(inv.id);
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("owner_revoke_invitation", {
        p_tenant_id: context.tenant.id,
        p_invitation_id: inv.id,
      });
      if (error) throw error;
      setInvitations((prev) => prev.filter((x) => x.id !== inv.id));
      toast.success(`Undangan untuk ${inv.email} dibatalkan`);
    } catch (err) {
      toast.error("Gagal membatalkan undangan", getReadableErrorMessage(err));
    } finally {
      setUpdatingMemberId(null);
    }
  };

  const handleUpdateMemberRole = async (
    member: TenantMember,
    newRole: MemberRole
  ) => {
    if (!isOwner) return;
    if (member.role === "owner" && newRole !== "owner" && activeOwnerCount <= 1) {
      toast.error(
        "Tidak dapat menurunkan role",
        "Minimal harus ada 1 Pemilik (owner) aktif di usaha ini."
      );
      return;
    }

    setUpdatingMemberId(member.id);
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("owner_update_member", {
        p_tenant_id: context.tenant.id,
        p_member_id: member.id,
        p_role: newRole,
        p_is_active: member.is_active,
      });
      if (error) throw error;
      setTeam((prev) =>
        prev.map((m) => (m.id === member.id ? { ...m, role: newRole } : m))
      );
      toast.success(
        `Role "${member.display_name}" diubah ke ${ROLE_LABELS[newRole]}`
      );
      router.refresh();
    } catch (err) {
      toast.error("Gagal mengubah role", getReadableErrorMessage(err));
    } finally {
      setUpdatingMemberId(null);
    }
  };

  const handleDeleteMember = async (member: TenantMember) => {
    if (!isOwner) return;
    if (member.user_id === context.userId) {
      toast.error("Anda tidak dapat menghapus akun Anda sendiri.");
      return;
    }
    if (member.role === "owner" && activeOwnerCount <= 1) {
      toast.error(
        "Tidak dapat menghapus",
        "Minimal harus ada 1 Pemilik (owner) aktif di usaha ini."
      );
      return;
    }
    if (!window.confirm(`Hapus "${member.display_name}" dari tim usaha ini?`)) {
      return;
    }

    setUpdatingMemberId(member.id);
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("owner_delete_member", {
        p_tenant_id: context.tenant.id,
        p_member_id: member.id,
      });
      if (error) throw error;
      setTeam((prev) => prev.filter((m) => m.id !== member.id));
      toast.success(`"${member.display_name}" dihapus dari tim`);
      router.refresh();
    } catch (err) {
      toast.error("Gagal menghapus anggota", getReadableErrorMessage(err));
    } finally {
      setUpdatingMemberId(null);
    }
  };

  // Business profile
  const [name, setName] = useState(context.tenant.name);
  const [phone, setPhone] = useState(context.tenant.phone || "");
  const [address, setAddress] = useState(context.tenant.address || "");
  const [receiptFooter, setReceiptFooter] = useState(
    context.tenant.receipt_footer || ""
  );
  const [logoUrl, setLogoUrl] = useState<string | null>(
    context.tenant.logo_url ?? null
  );
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(
    context.tenant.logo_url ?? null
  );

  // Tenant receiving payment settings (QRIS & bank account)
  const [paymentBankName, setPaymentBankName] = useState(
    context.tenant.payment_bank_name || ""
  );
  const [paymentAccountNumber, setPaymentAccountNumber] = useState(
    context.tenant.payment_account_number || ""
  );
  const [paymentAccountHolder, setPaymentAccountHolder] = useState(
    context.tenant.payment_account_holder || ""
  );
  const [qrisUrl, setQrisUrl] = useState<string | null>(
    context.tenant.payment_qris_url ?? null
  );
  const [qrisFile, setQrisFile] = useState<File | null>(null);
  const [qrisPreview, setQrisPreview] = useState<string | null>(
    context.tenant.payment_qris_url ?? null
  );
  const [storefrontEnabled, setStorefrontEnabled] = useState(
    context.tenant.storefront_enabled ?? true
  );
  const [menuQrModalOpen, setMenuQrModalOpen] = useState(false);

  // Tax settings
  const [taxEnabled, setTaxEnabled] = useState(context.tenant.tax_enabled);
  const [taxName, setTaxName] = useState(context.tenant.tax_name || "PB1");
  const [taxRateRaw, setTaxRateRaw] = useState(
    String(context.tenant.tax_rate ?? 10)
  );
  const [taxMode, setTaxMode] = useState<TaxMode>(
    context.tenant.tax_mode || "exclusive"
  );

  const [saving, setSaving] = useState(false);

  const taxRateNum = Math.max(
    0,
    Math.min(100, Number(taxRateRaw.replace(",", ".")) || 0)
  );

  const taxPreview = calculateCheckoutTotals({
    subtotal: 100000,
    discountType: null,
    discountValue: 0,
    taxEnabled,
    taxRate: taxRateNum,
    taxMode,
  });

  const handleLogoSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const allowed = ["image/jpeg", "image/png", "image/webp"];
    if (!allowed.includes(file.type)) {
      toast.error("Format logo tidak didukung", "Gunakan JPG, PNG, atau WebP.");
      e.target.value = "";
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      toast.error("Ukuran logo terlalu besar", "Maksimal 2 MB.");
      e.target.value = "";
      return;
    }

    setLogoFile(file);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setLogoPreview(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveLogo = () => {
    setLogoFile(null);
    setLogoPreview(null);
    setLogoUrl(null);
  };

  const handleTenantQrisSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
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

    setQrisFile(file);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setQrisPreview(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveTenantQris = () => {
    setQrisFile(null);
    setQrisPreview(null);
    setQrisUrl(null);
  };

  const storefrontUrl = `${getAppBaseUrl()}/menu/${context.tenant.slug}`;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setSaving(true);
    try {
      const supabase = createClient();

      let finalLogoUrl = logoUrl;
      if (logoFile) {
        const ext = logoFile.name.split(".").pop()?.toLowerCase() || "png";
        const safeExt = ["jpg", "jpeg", "png", "webp"].includes(ext) ? ext : "png";
        const filePath = `${context.tenant.id}/logo-${Date.now()}.${safeExt}`;

        const { error: uploadError } = await supabase.storage
          .from("tenant-logos")
          .upload(filePath, logoFile, {
            cacheControl: "3600",
            upsert: false,
            contentType: logoFile.type,
          });

        if (uploadError) {
          throw new Error(
            uploadError.message.includes("Bucket not found")
              ? "Bucket penyimpanan logo belum dibuat. Jalankan migrasi 0005_tenant_logos.sql di Supabase SQL Editor."
              : `Gagal mengunggah logo: ${uploadError.message}`
          );
        }

        const { data: urlData } = supabase.storage
          .from("tenant-logos")
          .getPublicUrl(filePath);
        finalLogoUrl = urlData.publicUrl;
        setLogoUrl(finalLogoUrl);
        setLogoFile(null);
      }

      let finalQrisUrl = qrisUrl;
      if (qrisFile) {
        const ext = qrisFile.name.split(".").pop()?.toLowerCase() || "png";
        const safeExt = ["jpg", "jpeg", "png", "webp"].includes(ext) ? ext : "png";
        const filePath = `${context.tenant.id}/qris-${Date.now()}.${safeExt}`;

        const { error: qrisUploadError } = await supabase.storage
          .from("tenant-qris")
          .upload(filePath, qrisFile, {
            cacheControl: "3600",
            upsert: false,
            contentType: qrisFile.type,
          });

        if (qrisUploadError) {
          throw new Error(
            qrisUploadError.message.includes("Bucket not found")
              ? "Bucket penyimpanan QRIS usaha belum tersedia. Jalankan migrasi 0021_tenant_payment_and_storefront.sql di Supabase SQL Editor."
              : `Gagal mengunggah gambar QRIS: ${qrisUploadError.message}`
          );
        }

        const { data: qrisUrlData } = supabase.storage
          .from("tenant-qris")
          .getPublicUrl(filePath);
        finalQrisUrl = qrisUrlData.publicUrl;
        setQrisUrl(finalQrisUrl);
        setQrisFile(null);
      }

      const { error } = await supabase
        .from("tenants")
        .update({
          name: name.trim(),
          phone: normalizeWhatsAppNumber(phone) || null,
          address: address.trim() || null,
          logo_url: finalLogoUrl,
          receipt_footer: receiptFooter.trim(),
          payment_bank_name: paymentBankName.trim() || null,
          payment_account_number: paymentAccountNumber.trim() || null,
          payment_account_holder: paymentAccountHolder.trim() || null,
          payment_qris_url: finalQrisUrl,
          storefront_enabled: storefrontEnabled,
          tax_enabled: taxEnabled,
          tax_name: taxName.trim() || "Pajak",
          tax_rate: taxRateNum,
          tax_mode: taxMode,
        })
        .eq("id", context.tenant.id);

      if (error) throw error;
      toast.success(
        "Pengaturan tersimpan",
        "Profil usaha, metode pembayaran (QRIS/rekening), link menu online & pajak telah diperbarui."
      );
      router.refresh();
    } catch (err) {
      toast.error("Gagal menyimpan pengaturan", getReadableErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const sub = context.subscription;
  const expiryDate =
    sub?.status === "trialing"
      ? sub.trial_ends_at
      : sub?.current_period_end ?? sub?.grace_until;

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
          Pengaturan Usaha
        </h1>
        <p className="mt-0.5 text-sm text-slate-500">
          Atur identitas nota, pajak sederhana, dan pantau status langganan LavePOS.
        </p>
      </div>

      {/* Subscription Status & Plans */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-soft sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-navy-900 text-accent-400">
              <Crown className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-slate-900">
                  Paket {sub?.plans?.name ?? "Starter"}
                </h2>
                {!context.subscriptionUsable ? (
                  <Badge variant="rose">Berakhir</Badge>
                ) : context.isGracePeriod ? (
                  <Badge variant="amber">Masa Tenggang</Badge>
                ) : sub?.status === "trialing" ? (
                  <Badge variant="teal">Trial 14 Hari</Badge>
                ) : (
                  <Badge variant="emerald">Aktif</Badge>
                )}
              </div>
              <p className="mt-1 text-xs text-slate-500">
                {expiryDate
                  ? `Berlaku hingga ${formatDateID(expiryDate)}`
                  : "Status aktif"}
                {context.subscriptionDaysLeft !== null &&
                  ` · Tersisa ${context.subscriptionDaysLeft} hari`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isOwner && (
              <button
                type="button"
                disabled={hasPendingPayment}
                onClick={() => openPaymentModal(sub?.plan_id)}
                className="inline-flex items-center gap-2 rounded-xl bg-accent-500 px-4 py-2.5 text-xs font-bold text-white shadow-orange transition hover:bg-accent-600 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Upload className="h-3.5 w-3.5" />
                {hasPendingPayment
                  ? "Menunggu Verifikasi Admin"
                  : "Konfirmasi Pembayaran"}
              </button>
            )}
            <a
              href={buildSupportWhatsAppUrl(
                `Halo Technical Support LavePOS, saya dari usaha "${context.tenant.name}" (${context.tenant.slug}) ingin bertanya mengenai langganan.`
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              Admin WA · {SUPPORT_WA_DISPLAY}
            </a>
          </div>
        </div>

        {hasPendingPayment && (
          <div className="mt-4 flex items-center gap-2.5 rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-xs font-medium text-amber-900">
            <Clock className="h-4 w-4 shrink-0 text-amber-600" />
            <span>
              Bukti transfer Anda sedang menunggu verifikasi{" "}
              <strong>Super Admin</strong>. Paket akan otomatis aktif begitu
              disetujui.
            </span>
          </div>
        )}

        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {plans.map((plan) => {
            const isCurrent = sub?.plan_id === plan.id;
            return (
              <div
                key={plan.id}
                className={cn(
                  "flex flex-col justify-between rounded-2xl border p-4",
                  isCurrent
                    ? "border-accent-300 bg-accent-50/40"
                    : "border-slate-200 bg-slate-50/40"
                )}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-navy-900">
                      {plan.name}
                    </h3>
                    {isCurrent && <Badge variant="orange">Paket Saat Ini</Badge>}
                  </div>
                  <p className="mt-1 text-lg font-extrabold tabular-nums text-navy-900">
                    {formatRupiah(plan.price_monthly)}
                    <span className="text-xs font-medium text-slate-500">
                      {" "}
                      / bulan
                    </span>
                  </p>
                  <p className="mt-1 text-xs text-slate-500">{plan.description}</p>
                  <ul className="mt-3 space-y-1.5 text-xs text-slate-600">
                    {(plan.features ?? []).map((feat) => (
                      <li key={feat} className="flex items-start gap-1.5">
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent-500" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {isOwner && (
                  <button
                    type="button"
                    disabled={hasPendingPayment}
                    onClick={() => openPaymentModal(plan.id)}
                    className={cn(
                      "mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-50",
                      isCurrent
                        ? "bg-accent-500 text-white shadow-orange hover:bg-accent-600"
                        : "bg-navy-900 text-white hover:bg-navy-800"
                    )}
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {isCurrent
                      ? "Perpanjang & Upload Bukti Transfer"
                      : `Pilih ${plan.name} & Upload Bukti`}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* Riwayat Konfirmasi Pembayaran */}
        {payments.length > 0 && (
          <div className="mt-5 border-t border-slate-100 pt-4">
            <h3 className="mb-2.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">
              <CreditCard className="h-3.5 w-3.5 text-accent-500" />
              Riwayat Konfirmasi Pembayaran ({payments.length})
            </h3>
            <div className="space-y-2">
              {payments.map((p) => (
                <div
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold text-navy-900">
                        Paket {p.plans?.name ?? "Langganan"} ·{" "}
                        {p.duration_months} Bulan
                      </span>
                      <span className="font-extrabold tabular-nums text-accent-600">
                        ({formatRupiah(p.amount)})
                      </span>
                      {p.status === "pending" ? (
                        <Badge variant="orange">Menunggu Verifikasi</Badge>
                      ) : p.status === "approved" ? (
                        <Badge variant="emerald">Disetujui</Badge>
                      ) : (
                        <Badge variant="rose">Ditolak</Badge>
                      )}
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Pengirim:{" "}
                      <strong>
                        {p.sender_bank ? `${p.sender_bank} - ` : ""}
                        {p.sender_name}
                      </strong>{" "}
                      · Dikirim {formatDateTimeID(p.created_at)}
                    </p>
                    {p.admin_note && (
                      <p className="mt-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-medium text-navy-800 ring-1 ring-slate-200">
                        Catatan Admin: {p.admin_note}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={loadingProofId === p.id}
                    onClick={() => handleOpenProof(p)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-navy-800 hover:bg-navy-50"
                  >
                    {loadingProofId === p.id ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Eye className="h-3 w-3" />
                    )}
                    Bukti Transfer
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Profile & Tax Form */}
      <form onSubmit={handleSave} className="space-y-6">
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-soft sm:p-6">
          <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3.5">
            <Store className="h-5 w-5 text-navy-700" />
            <h2 className="text-base font-bold text-navy-900">
              Profil Usaha & Nota Digital
            </h2>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-4 rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-4">
            {logoPreview ? (
              <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-2xl border border-slate-200 bg-white p-1 shadow-soft">
                <img
                  src={logoPreview}
                  alt="Logo usaha"
                  className="h-full w-full object-contain"
                />
                {canEdit && (
                  <button
                    type="button"
                    onClick={handleRemoveLogo}
                    aria-label="Hapus logo usaha"
                    className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-navy-900/85 text-white hover:bg-rose-600"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ) : (
              <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl border border-slate-200 bg-white text-slate-400">
                <ImagePlus className="h-7 w-7" />
              </div>
            )}

            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-navy-900">
                Logo Usaha (Tampil di Sidebar &amp; Nota Digital)
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Format JPG, PNG, atau WebP · Maks. 2 MB. Disarankan rasio persegi.
              </p>
              {canEdit && (
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-navy-900 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-navy-800">
                    <ImagePlus className="h-3.5 w-3.5" />
                    {logoPreview ? "Ganti Logo" : "Upload Logo"}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleLogoSelect}
                      className="sr-only"
                    />
                  </label>
                  {logoPreview && (
                    <button
                      type="button"
                      onClick={handleRemoveLogo}
                      className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                    >
                      Hapus
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Nama Usaha
              </label>
              <input
                type="text"
                required
                disabled={!canEdit}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500 focus:bg-white disabled:opacity-60"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                No. WhatsApp Usaha
              </label>
              <input
                type="tel"
                disabled={!canEdit}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="081234567890"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm tabular-nums outline-none focus:border-emerald-500 focus:bg-white disabled:opacity-60"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Alamat Toko (tampil di struk)
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Jl. Braga No. 25, Bandung"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500 focus:bg-white disabled:opacity-60"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Pesan Bawah Struk / Nota WA
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={receiptFooter}
                onChange={(e) => setReceiptFooter(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500 focus:bg-white disabled:opacity-60"
              />
            </div>
          </div>
        </section>

        {/* Metode Pembayaran Usaha (QRIS & Rekening Bank) */}
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-soft sm:p-6">
          <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3.5">
            <Landmark className="h-5 w-5 text-accent-500" />
            <div>
              <h2 className="text-base font-bold text-navy-900">
                Metode Pembayaran Usaha (QRIS &amp; Rekening Bank)
              </h2>
              <p className="text-xs text-slate-500">
                Otomatis ditampilkan saat pelanggan membayar via QRIS / Transfer di{" "}
                <strong>Kasir (POS)</strong> maupun di{" "}
                <strong>Link Menu Online</strong>.
              </p>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-4 rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-4">
            {qrisPreview ? (
              <div className="relative h-28 w-28 shrink-0 overflow-hidden rounded-2xl border border-slate-200 bg-white p-1.5 shadow-soft">
                <img
                  src={qrisPreview}
                  alt="QRIS usaha"
                  className="h-full w-full object-contain"
                />
                {canEdit && (
                  <button
                    type="button"
                    onClick={handleRemoveTenantQris}
                    aria-label="Hapus gambar QRIS"
                    className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-navy-900/85 text-white hover:bg-rose-600"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ) : (
              <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-2xl border border-slate-200 bg-white text-slate-400">
                <QrCode className="h-8 w-8" />
              </div>
            )}

            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-navy-900">
                Gambar QRIS Toko / Usaha
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Format JPG, PNG, atau WebP · Maks. 4 MB. Gunakan gambar QRIS yang
                jelas agar mudah di-scan pelanggan.
              </p>
              {canEdit && (
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-navy-900 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-navy-800">
                    <ImagePlus className="h-3.5 w-3.5" />
                    {qrisPreview ? "Ganti QRIS" : "Upload Gambar QRIS"}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleTenantQrisSelect}
                      className="sr-only"
                    />
                  </label>
                  {qrisPreview && (
                    <button
                      type="button"
                      onClick={handleRemoveTenantQris}
                      className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                    >
                      Hapus
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Nama Bank / E-Wallet
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={paymentBankName}
                onChange={(e) => setPaymentBankName(e.target.value)}
                placeholder="Contoh: BCA / BRI / Mandiri"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-accent-500 focus:bg-white disabled:opacity-60"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Nomor Rekening
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={paymentAccountNumber}
                onChange={(e) => setPaymentAccountNumber(e.target.value)}
                placeholder="Contoh: 1234567890"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-mono font-bold tabular-nums outline-none focus:border-accent-500 focus:bg-white disabled:opacity-60"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Atas Nama Pemilik Rekening
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={paymentAccountHolder}
                onChange={(e) => setPaymentAccountHolder(e.target.value)}
                placeholder="Contoh: Kopi Senja"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-accent-500 focus:bg-white disabled:opacity-60"
              />
            </div>
          </div>
        </section>

        {/* Link Menu & Pemesanan Online */}
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-soft sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
            <div className="flex items-center gap-2.5">
              <Link2 className="h-5 w-5 text-navy-700" />
              <div>
                <h2 className="text-base font-bold text-navy-900">
                  Link Menu &amp; Pemesanan Online
                </h2>
                <p className="text-xs text-slate-500">
                  Bagikan link ini ke WhatsApp atau Instagram agar pelanggan bisa
                  melihat katalog menu &amp; langsung memesan.
                </p>
              </div>
            </div>

            <label className="inline-flex cursor-pointer items-center gap-2.5">
              <span className="text-xs font-bold text-slate-700">
                {storefrontEnabled ? "Aktif" : "Nonaktif"}
              </span>
              <input
                type="checkbox"
                disabled={!canEdit}
                checked={storefrontEnabled}
                onChange={(e) => setStorefrontEnabled(e.target.checked)}
                className="h-5 w-5 rounded border-slate-300 text-accent-500 focus:ring-accent-500"
              />
            </label>
          </div>

          <div className="mt-4 flex flex-col gap-3 rounded-2xl border border-navy-200/80 bg-navy-50/60 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-bold uppercase tracking-wide text-navy-500">
                URL Katalog Menu Usaha Anda
              </p>
              <p className="mt-1 truncate font-mono text-sm font-bold text-navy-900">
                {storefrontUrl}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setMenuQrModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-accent-500 px-3.5 py-2 text-xs font-bold text-white shadow-orange hover:bg-accent-600"
              >
                <QrCode className="h-3.5 w-3.5" />
                QR / Barcode Menu
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(storefrontUrl);
                    toast.success("Link menu disalin!");
                  } catch {
                    toast.error("Gagal menyalin link otomatis.");
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-navy-800"
              >
                <Copy className="h-3.5 w-3.5" />
                Salin Link
              </button>
              <a
                href={`/menu/${context.tenant.slug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-navy-200 bg-white px-3.5 py-2 text-xs font-bold text-navy-800 hover:bg-navy-50"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Buka Link
              </a>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(
                  `Halo! Lihat menu & pesan langsung dari ${context.tenant.name} di sini:\n${storefrontUrl}`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                Bagikan WA
              </a>
            </div>
          </div>

          <p className="mt-2.5 text-[11px] text-slate-500">
            Pesanan yang dikirim pelanggan akan masuk ke tombol{" "}
            <strong className="text-navy-900">Pesanan Online</strong> di halaman{" "}
            <strong>Kasir (/pos)</strong> dan siap dimuat ke keranjang dengan
            1 klik.
          </p>
        </section>

        {/* Simple Tax Settings */}
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-soft sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
            <div className="flex items-center gap-2.5">
              <ReceiptText className="h-5 w-5 text-accent-500" />
              <div>
                <h2 className="text-base font-bold text-navy-900">
                  Pajak Sederhana
                </h2>
                <p className="text-xs text-slate-500">
                  Perubahan tidak memengaruhi transaksi lama (tersimpan sebagai snapshot).
                </p>
              </div>
            </div>

            <label className="inline-flex cursor-pointer items-center gap-2.5">
              <span className="text-xs font-bold text-slate-700">
                {taxEnabled ? "Aktif" : "Nonaktif"}
              </span>
              <input
                type="checkbox"
                disabled={!canEdit}
                checked={taxEnabled}
                onChange={(e) => setTaxEnabled(e.target.checked)}
                className="h-5 w-5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
            </label>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Nama Pajak
              </label>
              <input
                type="text"
                disabled={!canEdit || !taxEnabled}
                value={taxName}
                onChange={(e) => setTaxName(e.target.value)}
                placeholder="PB1 / PPN"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500 focus:bg-white disabled:opacity-60"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Tarif Pajak (%)
              </label>
              <input
                type="text"
                inputMode="decimal"
                disabled={!canEdit || !taxEnabled}
                value={taxRateRaw}
                onChange={(e) => setTaxRateRaw(e.target.value)}
                placeholder="10"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-bold tabular-nums outline-none focus:border-emerald-500 focus:bg-white disabled:opacity-60"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Mode Perhitungan
              </label>
              <select
                disabled={!canEdit || !taxEnabled}
                value={taxMode}
                onChange={(e) => setTaxMode(e.target.value as TaxMode)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500 focus:bg-white disabled:opacity-60"
              >
                <option value="exclusive">Exclusive (ditambahkan di total)</option>
                <option value="inclusive">Inclusive (sudah di dalam harga)</option>
              </select>
            </div>
          </div>

          {/* Live Preview */}
          <div className="mt-4 rounded-2xl border border-navy-200/70 bg-navy-50/70 p-4 text-xs text-navy-900">
            <p className="font-bold">
              Simulasi pada belanja Rp 100.000:
            </p>
            <div className="mt-2 grid grid-cols-3 gap-2 tabular-nums">
              <div>
                <p className="text-navy-600">Subtotal Produk</p>
                <p className="text-sm font-bold">{formatRupiah(taxPreview.subtotal)}</p>
              </div>
              <div>
                <p className="text-navy-600">
                  {taxEnabled ? `${taxName} (${taxRateNum}%)` : "Pajak"}
                </p>
                <p className="text-sm font-bold">{formatRupiah(taxPreview.taxAmount)}</p>
              </div>
              <div>
                <p className="text-accent-700">Total Bayar Pembeli</p>
                <p className="text-sm font-extrabold text-accent-700">
                  {formatRupiah(taxPreview.totalAmount)}
                </p>
              </div>
            </div>
          </div>

          {canEdit && (
            <div className="mt-5 flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-2xl bg-accent-500 px-6 py-3 text-sm font-bold text-white shadow-orange hover:bg-accent-600 disabled:opacity-60"
              >
                {saving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                Simpan Pengaturan
              </button>
            </div>
          )}
        </section>
      </form>

      {/* Team Members Management (Owner-only) */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-soft sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3.5">
          <div className="flex items-center gap-2.5">
            <Users className="h-5 w-5 text-navy-700" />
            <div>
              <h2 className="text-base font-bold text-navy-900">
                Manajemen Tim ({team.length})
              </h2>
              <p className="text-xs text-slate-500">
                Tambah <strong>Admin</strong> atau <strong>Kasir</strong>. User yang sudah punya akun langsung aktif; user baru akan menerima link undangan.
              </p>
            </div>
          </div>
        </div>

        {/* Form Tambah / Undang Anggota */}
        {isOwner && (
          <form
            onSubmit={handleAddOrInvite}
            className="rounded-2xl border border-navy-100 bg-navy-50/50 p-4 space-y-3"
          >
            <p className="flex items-center gap-1.5 text-xs font-bold text-navy-900">
              <UserPlus className="h-4 w-4 text-accent-500" />
              Tambah / Undang Anggota Tim
            </p>
            <div className="grid gap-3 sm:grid-cols-12">
              <div className="sm:col-span-4">
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="email@anggota.com"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-navy-600"
                />
              </div>
              <div className="sm:col-span-3">
                <input
                  type="text"
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                  placeholder="Nama (opsional)"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-navy-600"
                />
              </div>
              <div className="sm:col-span-2">
                <select
                  value={inviteRole}
                  onChange={(e) =>
                    setInviteRole(e.target.value as "admin" | "cashier")
                  }
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-navy-900 outline-none focus:border-navy-600"
                >
                  <option value="cashier">Kasir</option>
                  <option value="admin">Admin</option>
                </select>
              </div>
              <div className="sm:col-span-3">
                <button
                  type="submit"
                  disabled={inviting}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-accent-500 px-4 py-2.5 text-sm font-bold text-white shadow-orange hover:bg-accent-600 disabled:opacity-60"
                >
                  {inviting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <UserPlus className="h-4 w-4" />
                  )}
                  Tambah / Undang
                </button>
              </div>
            </div>

            {latestInviteUrl && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent-200 bg-white px-3.5 py-2.5 text-xs">
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-navy-900">
                    Link Undangan Siap Dibagikan (berlaku 7 hari):
                  </p>
                  <p className="truncate font-mono text-[11px] text-accent-700">
                    {latestInviteUrl}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(latestInviteUrl);
                    toast.success("Link undangan disalin!");
                  }}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-navy-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-navy-800"
                >
                  <Copy className="h-3 w-3" />
                  Salin Link
                </button>
              </div>
            )}
          </form>
        )}

        {/* Daftar Anggota Aktif & Nonaktif */}
        <div className="divide-y divide-slate-100">
          {team.map((m) => {
            const isLastOwner =
              m.role === "owner" && m.is_active && activeOwnerCount <= 1;
            const isSelf = m.user_id === context.userId;
            const busy = updatingMemberId === m.id;

            return (
              <div
                key={m.id}
                className={cn(
                  "flex flex-wrap items-center justify-between gap-3 py-3 text-sm",
                  !m.is_active && "opacity-60"
                )}
              >
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-full bg-navy-900 text-xs font-extrabold text-accent-400">
                    {m.display_name.slice(0, 1).toUpperCase()}
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="font-bold text-navy-900">
                        {m.display_name}
                      </p>
                      {isSelf && <Badge variant="navy">Anda</Badge>}
                      <Badge variant={m.is_active ? "emerald" : "slate"}>
                        {m.is_active ? "Aktif" : "Nonaktif"}
                      </Badge>
                    </div>
                    <p className="text-xs text-slate-400">
                      Bergabung {formatDateID(m.created_at)}
                    </p>
                  </div>
                </div>

                {isOwner ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      disabled={busy || isLastOwner}
                      value={m.role}
                      onChange={(e) =>
                        handleUpdateMemberRole(m, e.target.value as MemberRole)
                      }
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-navy-900 outline-none focus:border-navy-600 disabled:opacity-60"
                    >
                      <option value="owner">Pemilik (Owner)</option>
                      <option value="admin">Admin</option>
                      <option value="cashier">Kasir</option>
                    </select>

                    {!isSelf && !isLastOwner && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleToggleMemberActive(m)}
                        className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        {m.is_active ? "Nonaktifkan" : "Aktifkan"}
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={busy || isSelf || isLastOwner}
                      onClick={() => handleDeleteMember(m)}
                      title={
                        isSelf
                          ? "Tidak bisa menghapus akun sendiri"
                          : isLastOwner
                          ? "Pemilik terakhir tidak dapat dihapus"
                          : "Hapus anggota"
                      }
                      className="rounded-xl border border-rose-200 bg-rose-50 p-2 text-rose-600 hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-35"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <Badge
                    variant={
                      m.role === "owner"
                        ? "navy"
                        : m.role === "admin"
                        ? "orange"
                        : "slate"
                    }
                  >
                    <ShieldCheck className="h-3 w-3" />
                    {ROLE_LABELS[m.role]}
                  </Badge>
                )}
              </div>
            );
          })}
        </div>

        {/* Undangan Pending */}
        {invitations.length > 0 && (
          <div className="border-t border-slate-100 pt-4">
            <h3 className="mb-2.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">
              <Mail className="h-3.5 w-3.5 text-accent-500" />
              Undangan Pending ({invitations.length})
            </h3>
            <div className="space-y-2">
              {invitations.map((inv) => {
                const busy = updatingMemberId === inv.id;
                return (
                  <div
                    key={inv.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs"
                  >
                    <div>
                      <p className="font-bold text-navy-900">
                        {inv.email}
                        {inv.display_name ? ` (${inv.display_name})` : ""}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Role: <strong>{inv.role === "admin" ? "Admin" : "Kasir"}</strong>{" "}
                        · Berlaku s/d {formatDateID(inv.expires_at)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleCopyInviteLink(inv.token)}
                        className="inline-flex items-center gap-1 rounded-lg bg-navy-900 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-navy-800"
                      >
                        <Copy className="h-3 w-3" />
                        Salin
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleResendInvite(inv)}
                        title="Perbarui token & perpanjang 7 hari"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-navy-800 hover:bg-navy-50"
                      >
                        <RefreshCw className="h-3 w-3" />
                        Resend
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleRevokeInvite(inv)}
                        className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                      >
                        Batalkan
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Kartu Bantuan & Technical Support WhatsApp */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-navy-800 bg-gradient-to-br from-navy-900 to-navy-800 p-5 text-white shadow-card sm:p-6">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/30">
            <Headset className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-extrabold text-white">
              Butuh Bantuan / Technical Support?
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed text-navy-200">
              Kendala teknis aplikasi, printer struk, atau pertanyaan konfirmasi
              pembayaran? Hubungi Admin LavePOS via WhatsApp{" "}
              <strong className="tabular-nums text-white">
                {SUPPORT_WA_DISPLAY}
              </strong>
              .
            </p>
          </div>
        </div>
        <a
          href={buildSupportWhatsAppUrl(
            `Halo Technical Support LavePOS, saya dari usaha "${context.tenant.name}" (${context.tenant.slug} · ${context.userEmail}) membutuhkan bantuan teknis.`
          )}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-600"
        >
          <MessageCircle className="h-4 w-4" />
          Hubungi WA {SUPPORT_WA_DISPLAY}
        </a>
      </section>

      {/* MODAL: Konfirmasi Pembayaran & Upload Bukti Transfer */}
      <Modal
        open={payModalOpen}
        onClose={() => {
          if (!submittingPay) setPayModalOpen(false);
        }}
        title="Konfirmasi Pembayaran Langganan"
        subtitle="Pilih paket & durasi, transfer sesuai tagihan, lalu unggah bukti transfer Anda."
        size="md"
      >
        <form onSubmit={handleSubmitPayment} className="space-y-4">
          {/* Pilihan Paket & Durasi */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Pilih Paket
              </label>
              <select
                value={payPlanId}
                onChange={(e) => setPayPlanId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-bold text-navy-900 outline-none focus:border-accent-500 focus:bg-white"
              >
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — {formatRupiah(p.price_monthly)}/bln
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Durasi Langganan
              </label>
              <select
                value={payDuration}
                onChange={(e) =>
                  setPayDuration(Number(e.target.value) as 1 | 3 | 6 | 12)
                }
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-bold text-navy-900 outline-none focus:border-accent-500 focus:bg-white"
              >
                <option value={1}>1 Bulan</option>
                <option value={3}>3 Bulan</option>
                <option value={6}>6 Bulan</option>
                <option value={12}>12 Bulan (1 Tahun)</option>
              </select>
            </div>
          </div>

          {/* Info Rekening Tujuan & Total Tagihan */}
          <div className="rounded-2xl border border-navy-200 bg-navy-50/70 p-4 text-xs">
            <div className="flex items-center justify-between border-b border-navy-200/70 pb-2.5">
              <span className="font-semibold text-navy-700">
                Total Nominal Transfer
              </span>
              <span className="text-lg font-extrabold tabular-nums text-accent-600">
                {formatRupiah(totalPayAmount)}
              </span>
            </div>

            <div className="mt-2.5 space-y-2.5 text-navy-900">
              <p className="text-[11px] font-bold uppercase tracking-wide text-navy-500">
                Metode Pembayaran (Transfer Bank / QRIS)
              </p>

              {/* Transfer Bank / Rekening */}
              <div className="rounded-xl border border-navy-200/70 bg-white p-3 space-y-1">
                <p className="font-bold text-navy-900">
                  {billingSettings?.bank_name ?? "Transfer Bank / QRIS"}
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-mono text-sm font-extrabold text-navy-900">
                    {billingSettings?.account_number ??
                      `Konfirmasi ke Admin WA ${SUPPORT_WA_DISPLAY}`}
                  </p>
                  {billingSettings?.account_number && (
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(
                          billingSettings.account_number
                        );
                        toast.success("Nomor rekening disalin!");
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-navy-50 px-2.5 py-1 text-[11px] font-bold text-navy-800 ring-1 ring-navy-200 hover:bg-navy-100"
                    >
                      <Copy className="h-3 w-3" />
                      Salin
                    </button>
                  )}
                </div>
                <p className="text-slate-600">
                  a.n.{" "}
                  <strong>
                    {billingSettings?.account_holder ?? "Admin LavePOS"}
                  </strong>
                </p>
              </div>

              {/* QRIS Image (bila diunggah oleh Super Admin) */}
              {billingSettings?.qris_image_url && (
                <div className="rounded-xl border border-navy-200/70 bg-white p-3 text-center">
                  <p className="mb-2 inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-navy-800">
                    <QrCode className="h-3.5 w-3.5 text-accent-500" />
                    Scan QRIS Pembayaran
                  </p>
                  <div className="mx-auto w-48 overflow-hidden rounded-xl border border-slate-200 bg-white p-1.5">
                    <img
                      src={billingSettings.qris_image_url}
                      alt="QRIS Pembayaran LavePOS"
                      className="h-auto w-full object-contain"
                    />
                  </div>
                  <a
                    href={billingSettings.qris_image_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 inline-flex items-center gap-1 text-[11px] font-bold text-accent-600 hover:underline"
                  >
                    Buka / Simpan Gambar QRIS
                  </a>
                </div>
              )}

              {billingSettings?.instructions && (
                <p className="text-[11px] leading-relaxed text-slate-500">
                  {billingSettings.instructions}
                </p>
              )}
            </div>
          </div>

          {/* Data Pengirim */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Bank / Metode Pengirim
              </label>
              <input
                type="text"
                required
                value={paySenderBank}
                onChange={(e) => setPaySenderBank(e.target.value)}
                placeholder="Contoh: BCA / Mandiri / QRIS"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-accent-500 focus:bg-white"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Nama Pemilik Rekening Pengirim
              </label>
              <input
                type="text"
                required
                value={paySenderName}
                onChange={(e) => setPaySenderName(e.target.value)}
                placeholder="Contoh: Budi Santoso"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-accent-500 focus:bg-white"
              />
            </div>
          </div>

          {/* Upload Bukti Transfer */}
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Upload Foto / Screenshot Bukti Transfer
            </label>
            <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-3.5">
              {proofPreview ? (
                <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-white">
                  <img
                    src={proofPreview}
                    alt="Preview bukti transfer"
                    className="h-full w-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setProofFile(null);
                      setProofPreview(null);
                    }}
                    className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-navy-900/80 text-white hover:bg-rose-600"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ) : (
                <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-400">
                  <Upload className="h-6 w-6" />
                </div>
              )}

              <div className="min-w-0 flex-1 text-xs">
                <p className="font-semibold text-navy-900">
                  {proofFile ? proofFile.name : "Belum ada gambar dipilih"}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Format JPG, PNG, atau WebP · Maks. 4 MB
                </p>
                <label className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-navy-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-navy-800">
                  <ImagePlus className="h-3.5 w-3.5" />
                  {proofFile ? "Ganti Bukti Transfer" : "Pilih Gambar Bukti"}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleProofFileSelect}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Catatan Tambahan (Opsional)
            </label>
            <input
              type="text"
              value={payNotes}
              onChange={(e) => setPayNotes(e.target.value)}
              placeholder="Contoh: Pembayaran paket Pro 1 bulan"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-accent-500 focus:bg-white"
            />
          </div>

          <div className="flex items-center justify-between rounded-xl bg-emerald-50/80 px-3 py-2 text-[11px] text-emerald-900">
            <span>Butuh bantuan pembayaran?</span>
            <a
              href={buildSupportWhatsAppUrl(
                `Halo Admin LavePOS, saya ingin konfirmasi pembayaran paket ${
                  selectedPayPlan?.name ?? ""
                } (${payDuration} bulan - ${formatRupiah(
                  totalPayAmount
                )}) untuk usaha "${context.tenant.name}".`
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="font-bold text-emerald-700 underline hover:text-emerald-800"
            >
              Chat WA {SUPPORT_WA_DISPLAY}
            </a>
          </div>

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              disabled={submittingPay}
              onClick={() => setPayModalOpen(false)}
              className="flex-1 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submittingPay}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-accent-500 px-4 py-2.5 text-sm font-bold text-white shadow-orange hover:bg-accent-600 disabled:opacity-60"
            >
              {submittingPay ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Upload className="h-4 w-4" />
              )}
              Kirim Konfirmasi
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL: Preview Bukti Transfer */}
      <Modal
        open={Boolean(viewProofUrl)}
        onClose={() => setViewProofUrl(null)}
        title="Bukti Transfer Pembayaran"
        size="md"
      >
        {viewProofUrl && (
          <div className="space-y-3">
            <div className="max-h-[65vh] overflow-auto rounded-2xl border border-slate-200 bg-slate-50 p-2">
              <img
                src={viewProofUrl}
                alt="Bukti transfer"
                className="mx-auto max-h-[60vh] w-auto rounded-xl object-contain"
              />
            </div>
            <div className="flex justify-end gap-2">
              <a
                href={viewProofUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-xl bg-navy-900 px-4 py-2 text-xs font-bold text-white hover:bg-navy-800"
              >
                Buka Ukuran Penuh
              </a>
              <button
                type="button"
                onClick={() => setViewProofUrl(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600"
              >
                Tutup
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* MODAL: QR / Barcode Katalog Menu */}
      <MenuQrModal
        open={menuQrModalOpen}
        onClose={() => setMenuQrModalOpen(false)}
        businessName={name || context.tenant.name}
        businessSlug={context.tenant.slug}
        businessAddress={address || context.tenant.address}
        businessLogoUrl={logoPreview || context.tenant.logo_url}
        menuUrl={storefrontUrl}
      />
    </div>
  );
}
