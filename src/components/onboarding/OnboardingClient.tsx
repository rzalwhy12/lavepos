"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  CheckCircle2,
  ImagePlus,
  Loader2,
  PartyPopper,
  ReceiptText,
  Sparkles,
  Store,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { ActiveTenantContext, TaxMode } from "@/types/database";
import { formatDateID } from "@/lib/format";
import { normalizeWhatsAppNumber } from "@/lib/whatsapp";
import { getReadableErrorMessage } from "@/lib/utils";
import { useToast } from "@/components/ui/ToastProvider";

export function OnboardingClient({
  context,
}: {
  context: ActiveTenantContext;
}) {
  const router = useRouter();
  const toast = useToast();

  const [step, setStep] = useState<"form" | "welcome">("form");
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Profil usaha & logo
  const [name, setName] = useState(context.tenant.name);
  const [phone, setPhone] = useState(context.tenant.phone || "");
  const [address, setAddress] = useState(context.tenant.address || "");
  const [receiptFooter, setReceiptFooter] = useState(
    context.tenant.receipt_footer ||
      "Terima kasih sudah berbelanja! Simpan nota ini sebagai bukti pembayaran."
  );

  const [logoUrl, setLogoUrl] = useState<string | null>(
    context.tenant.logo_url ?? null
  );
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(
    context.tenant.logo_url ?? null
  );

  // Pajak sederhana
  const [taxEnabled, setTaxEnabled] = useState(context.tenant.tax_enabled);
  const [taxName, setTaxName] = useState(context.tenant.tax_name || "PB1");
  const [taxRateRaw, setTaxRateRaw] = useState(
    String(context.tenant.tax_rate ?? 10)
  );
  const [taxMode, setTaxMode] = useState<TaxMode>(
    context.tenant.tax_mode || "exclusive"
  );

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (name.trim().length < 2) {
      setErrorMsg("Nama usaha minimal 2 karakter.");
      return;
    }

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
              ? "Bucket logo belum tersedia. Jalankan migrasi 0005_tenant_logos.sql terlebih dahulu atau lewati upload logo sementara."
              : `Gagal mengunggah logo: ${uploadError.message}`
          );
        }

        const { data: urlData } = supabase.storage
          .from("tenant-logos")
          .getPublicUrl(filePath);
        finalLogoUrl = urlData.publicUrl;
        setLogoUrl(finalLogoUrl);
      }

      const taxRate = Math.max(
        0,
        Math.min(100, Number(taxRateRaw.replace(",", ".")) || 0)
      );

      const { error } = await supabase
        .from("tenants")
        .update({
          name: name.trim(),
          phone: normalizeWhatsAppNumber(phone) || null,
          address: address.trim() || null,
          logo_url: finalLogoUrl,
          receipt_footer: receiptFooter.trim(),
          tax_enabled: taxEnabled,
          tax_name: taxName.trim() || "Pajak",
          tax_rate: taxRate,
          tax_mode: taxMode,
          onboarding_completed: true,
        })
        .eq("id", context.tenant.id);

      if (error) throw error;

      setStep("welcome");
    } catch (err) {
      setErrorMsg(getReadableErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const trialEndIso =
    context.subscription?.trial_ends_at ??
    context.subscription?.current_period_end ??
    new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();

  if (step === "welcome") {
    return (
      <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-gradient-to-br from-navy-950 via-navy-900 to-navy-800 px-4 py-12">
        <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-accent-500/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-24 h-80 w-80 rounded-full bg-navy-400/20 blur-3xl" />

        <div className="auth-pop-in relative w-full max-w-lg rounded-3xl border border-white/15 bg-white p-8 text-center shadow-float sm:p-10">
          {/* Celebratory Icon */}
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-accent-50 text-accent-500 ring-1 ring-accent-200">
            <PartyPopper className="h-8 w-8" />
          </div>

          <span className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-accent-50 px-3.5 py-1 text-xs font-bold text-accent-700 ring-1 ring-accent-200">
            <Sparkles className="h-3.5 w-3.5" />
            TRIAL GRATIS 14 HARI AKTIF
          </span>

          <h1 className="mt-4 text-2xl font-extrabold tracking-tight text-navy-900 sm:text-3xl">
            Selamat! Usaha Anda Siap Digunakan 🎉
          </h1>

          <p className="mt-2.5 text-sm leading-relaxed text-slate-600">
            Anda mendapatkan akses penuh{" "}
            <strong className="text-navy-900">Trial Gratis 14 Hari</strong>{" "}
            untuk <strong className="text-navy-900">{name}</strong>, berlaku
            hingga{" "}
            <strong className="text-accent-600">
              {formatDateID(trialEndIso)}
            </strong>
            .
          </p>

          {/* Business Preview Pill */}
          <div className="mt-6 flex items-center justify-center gap-3 rounded-2xl border border-slate-200 bg-canvas px-4 py-3.5">
            {logoPreview ? (
              <img
                src={logoPreview}
                alt={name}
                className="h-12 w-12 rounded-xl border border-slate-200 bg-white object-contain p-1"
              />
            ) : (
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-navy-900 text-accent-400">
                <Store className="h-6 w-6" />
              </div>
            )}
            <div className="text-left">
              <p className="text-sm font-extrabold text-navy-900">{name}</p>
              <p className="text-xs text-slate-500">
                {address || "Alamat siap diatur kapan saja di Pengaturan"}
              </p>
            </div>
          </div>

          {/* What's Unlocked */}
          <div className="mt-5 grid grid-cols-2 gap-2 text-left text-xs text-slate-700">
            {[
              "Kasir 3-tap checkout",
              "Nota WA + foto nota PNG",
              "Stok bahan baku & HPP",
              "Laporan laba bersih & CSV",
            ].map((feat) => (
              <div
                key={feat}
                className="flex items-center gap-1.5 rounded-xl bg-navy-50/70 px-3 py-2 font-semibold text-navy-900"
              >
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-accent-500" />
                {feat}
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              router.push("/pos");
              router.refresh();
            }}
            className="mt-7 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-accent-500 px-6 py-3.5 text-sm font-bold text-white shadow-orange transition hover:bg-accent-600"
          >
            Mulai Gunakan Kasir (POS)
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-canvas to-white px-4 py-8 sm:py-12">
      <div className="mx-auto max-w-2xl">
        {/* Top Logo + Step */}
        <div className="mb-7 flex flex-col items-center text-center">
          <img
            src="/lavepos-logo-wide.png"
            alt="LavePOS"
            className="h-9 w-auto object-contain"
          />
          <span className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-accent-50 px-3 py-1 text-xs font-bold text-accent-700 ring-1 ring-accent-200">
            Langkah 1 dari 2 · Lengkapi Profil Usaha
          </span>
          <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-navy-900 sm:text-3xl">
            Atur Identitas &amp; Nota Usaha Anda
          </h1>
          <p className="mt-1.5 max-w-md text-sm text-slate-500">
            Tambahkan logo dan informasi singkat yang akan tampil di sidebar dan
            nota pelanggan. Setelah ini, trial gratis 14 hari langsung aktif!
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="space-y-6 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-card sm:p-8"
        >
          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
              {errorMsg}
            </div>
          )}

          {/* Upload Logo Usaha */}
          <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-dashed border-navy-200 bg-navy-50/40 p-4">
            {logoPreview ? (
              <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-2xl border border-slate-200 bg-white p-1 shadow-soft">
                <img
                  src={logoPreview}
                  alt="Preview logo"
                  className="h-full w-full object-contain"
                />
                <button
                  type="button"
                  onClick={handleRemoveLogo}
                  aria-label="Hapus logo"
                  className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-navy-900/85 text-white hover:bg-rose-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl border border-slate-200 bg-white text-navy-400">
                <ImagePlus className="h-7 w-7" />
              </div>
            )}

            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-navy-900">
                Logo Usaha (Opsional)
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                JPG, PNG, atau WebP · Maks. 2 MB. Tampil di nota digital &amp; struk cetak.
              </p>
              <label className="mt-2.5 inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-navy-900 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-navy-800">
                <ImagePlus className="h-3.5 w-3.5" />
                {logoPreview ? "Ganti Logo" : "Upload Logo Usaha"}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleLogoSelect}
                  className="sr-only"
                />
              </label>
            </div>
          </div>

          {/* Info Usaha */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-navy-800">
                Nama Usaha / Toko
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Contoh: Kopi Senja"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm outline-none focus:border-navy-600 focus:bg-white"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-navy-800">
                No. WhatsApp Usaha
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="081234567890"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm tabular-nums outline-none focus:border-navy-600 focus:bg-white"
              />
              {normalizeWhatsAppNumber(phone) && (
                <p className="mt-1 text-[11px] font-medium tabular-nums text-accent-600">
                  Format WA: {normalizeWhatsAppNumber(phone)}
                </p>
              )}
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-navy-800">
                Alamat Toko (Tampil di Struk)
              </label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Jl. Merdeka No. 10, Bandung"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm outline-none focus:border-navy-600 focus:bg-white"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-navy-800">
                Pesan Bawah Struk / Nota WA
              </label>
              <input
                type="text"
                value={receiptFooter}
                onChange={(e) => setReceiptFooter(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm outline-none focus:border-navy-600 focus:bg-white"
              />
            </div>
          </div>

          {/* Pajak Sederhana */}
          <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ReceiptText className="h-4 w-4 text-accent-500" />
                <span className="text-sm font-bold text-navy-900">
                  Aktifkan Pajak Usaha? (Opsional)
                </span>
              </div>
              <input
                type="checkbox"
                checked={taxEnabled}
                onChange={(e) => setTaxEnabled(e.target.checked)}
                className="h-5 w-5 rounded border-slate-300 text-accent-500 focus:ring-accent-500"
              />
            </div>

            {taxEnabled && (
              <div className="grid gap-3 pt-1 sm:grid-cols-3">
                <input
                  type="text"
                  value={taxName}
                  onChange={(e) => setTaxName(e.target.value)}
                  placeholder="PB1 / PPN"
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-navy-600"
                />
                <input
                  type="text"
                  inputMode="decimal"
                  value={taxRateRaw}
                  onChange={(e) => setTaxRateRaw(e.target.value)}
                  placeholder="10 (%)"
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold tabular-nums outline-none focus:border-navy-600"
                />
                <select
                  value={taxMode}
                  onChange={(e) => setTaxMode(e.target.value as TaxMode)}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-navy-600"
                >
                  <option value="exclusive">Exclusive (+ di total)</option>
                  <option value="inclusive">Inclusive (sudah masuk)</option>
                </select>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={saving}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-accent-500 px-6 py-3.5 text-sm font-bold text-white shadow-orange transition hover:bg-accent-600 disabled:opacity-60"
          >
            {saving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Menyimpan profil usaha...
              </>
            ) : (
              <>
                Simpan &amp; Klaim Trial 14 Hari
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
