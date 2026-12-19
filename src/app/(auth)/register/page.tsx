"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, CheckCircle2, Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { normalizeWhatsAppNumber } from "@/lib/whatsapp";
import { getReadableErrorMessage } from "@/lib/utils";
import { useToast } from "@/components/ui/ToastProvider";
import { AuthSplitLayout } from "@/components/auth/AuthSplitLayout";

export default function RegisterPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const toast = useToast();
  const isOnboardingOnly = searchParams.get("step") === "onboarding";

  const [ownerName, setOwnerName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [businessPhone, setBusinessPhone] = useState("");
  const [businessAddress, setBusinessAddress] = useState("");
  const [seedSample, setSeedSample] = useState(true);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [verifyPending, setVerifyPending] = useState(false);

  const normalizedPhonePreview = normalizeWhatsAppNumber(businessPhone);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (businessName.trim().length < 2) {
      setErrorMsg("Nama usaha minimal 2 karakter.");
      return;
    }

    setLoading(true);
    try {
      const supabase = createClient();

      if (!isOnboardingOnly) {
        if (password.length < 6) {
          setErrorMsg("Kata sandi minimal 6 karakter.");
          setLoading(false);
          return;
        }

        const { data: signUpData, error: signUpError } =
          await supabase.auth.signUp({
            email: email.trim(),
            password,
            options: {
              data: {
                full_name: ownerName.trim() || "Pemilik",
              },
              emailRedirectTo: `${window.location.origin}/auth/callback?next=/register?step=onboarding`,
            },
          });

        if (signUpError) throw signUpError;

        // Jika session langsung aktif (Confirm email Supabase dimatikan),
        // buat usaha terlebih dahulu agar data tidak hilang saat user nanti login.
        if (signUpData.session) {
          const { error: onboardError } = await supabase.rpc(
            "create_tenant_onboarding",
            {
              p_business_name: businessName.trim(),
              p_owner_name: ownerName.trim() || "Pemilik",
              p_business_phone: businessPhone.trim() || null,
              p_business_address: businessAddress.trim() || null,
              p_seed_sample: seedSample,
            }
          );
          if (onboardError) throw onboardError;
        }

        // Kirim email verifikasi melalui Nodemailer SMTP (server-side)
        const verifyRes = await fetch("/api/auth/send-verification", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: email.trim() }),
        });

        const verifyData = (await verifyRes.json().catch(() => ({}))) as {
          ok?: boolean;
          message?: string;
        };

        // Keluarkan sesi sementara agar user wajib verifikasi email dulu baru masuk di /login
        if (signUpData.session) {
          await supabase.auth.signOut();
        }

        if (!verifyRes.ok || !verifyData.ok) {
          setErrorMsg(
            verifyData.message ||
              "Akun berhasil dibuat, namun gagal mengirim email verifikasi. Coba kirim ulang di halaman /verify-email."
          );
          return;
        }

        // Arahkan langsung ke layar menunggu verifikasi email (tahan refresh!)
        router.replace(
          `/verify-email?sent=1&email=${encodeURIComponent(email.trim())}`
        );
        return;
      }

      // Onboarding-only step (user sudah login & belum punya usaha)
      const { error: onboardError } = await supabase.rpc(
        "create_tenant_onboarding",
        {
          p_business_name: businessName.trim(),
          p_owner_name: ownerName.trim() || "Pemilik",
          p_business_phone: businessPhone.trim() || null,
          p_business_address: businessAddress.trim() || null,
          p_seed_sample: seedSample,
        }
      );

      if (onboardError) throw onboardError;

      toast.success(
        "Usaha berhasil dibuat!",
        "Masa trial gratis 14 hari sudah aktif. Selamat berjualan!"
      );
      router.push("/pos");
      router.refresh();
    } catch (err) {
      setErrorMsg(getReadableErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  if (verifyPending) {
    return (
      <AuthSplitLayout
        mode="register"
        title="Cek Email Anda"
        subtitle="Satu langkah lagi sebelum usaha Anda siap digunakan."
      >
        <div className="space-y-4 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-50 text-accent-600 ring-1 ring-accent-200">
            <CheckCircle2 className="h-7 w-7" />
          </div>
          <p className="text-sm leading-relaxed text-slate-600">
            Kami sudah mengirimkan tautan verifikasi ke{" "}
            <strong className="text-navy-900">{email}</strong>. Klik tautan di
            email tersebut untuk mengaktifkan{" "}
            <strong className="text-navy-900">trial gratis 14 hari</strong>.
          </p>
          <Link
            href="/login"
            className="inline-flex w-full items-center justify-center rounded-xl bg-navy-900 px-4 py-3 text-sm font-bold text-white hover:bg-navy-800"
          >
            Kembali ke Halaman Masuk
          </Link>
        </div>
      </AuthSplitLayout>
    );
  }

  return (
    <AuthSplitLayout
      mode="register"
      title={isOnboardingOnly ? "Lengkapi Profil Usaha" : "Daftar Gratis"}
      subtitle={
        isOnboardingOnly
          ? "Satu langkah lagi sebelum kasir Anda siap digunakan."
          : "Aktifkan trial 14 hari tanpa kartu kredit."
      }
      footer={
        !isOnboardingOnly ? (
          <>
            Sudah punya akun?{" "}
            <Link
              href="/login"
              className="font-bold text-accent-600 hover:text-accent-700"
            >
              Masuk di sini
            </Link>
          </>
        ) : undefined
      }
    >
      {errorMsg && (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
          {errorMsg}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-navy-800">
              Nama Anda
            </label>
            <input
              type="text"
              required
              value={ownerName}
              onChange={(e) => setOwnerName(e.target.value)}
              placeholder="Dika Pratama"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-sm outline-none transition placeholder:text-slate-400 focus:border-navy-600 focus:bg-white focus:ring-4 focus:ring-navy-500/10"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-navy-800">
              Nama Usaha
            </label>
            <input
              type="text"
              required
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              placeholder="Kopi Senja"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-sm outline-none transition placeholder:text-slate-400 focus:border-navy-600 focus:bg-white focus:ring-4 focus:ring-navy-500/10"
            />
          </div>
        </div>

        {!isOnboardingOnly && (
          <div className="grid gap-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-navy-800">
                Email
              </label>
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nama@usaha.com"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-sm outline-none transition placeholder:text-slate-400 focus:border-navy-600 focus:bg-white focus:ring-4 focus:ring-navy-500/10"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-navy-800">
                Kata Sandi
              </label>
              <input
                type="password"
                required
                minLength={6}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Min. 6 karakter"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-sm outline-none transition placeholder:text-slate-400 focus:border-navy-600 focus:bg-white focus:ring-4 focus:ring-navy-500/10"
              />
            </div>
          </div>
        )}

        <div className="grid gap-3.5 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-navy-800">
              No. WA Usaha (Opsional)
            </label>
            <input
              type="tel"
              value={businessPhone}
              onChange={(e) => setBusinessPhone(e.target.value)}
              placeholder="081234567890"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-sm tabular-nums outline-none transition placeholder:text-slate-400 focus:border-navy-600 focus:bg-white focus:ring-4 focus:ring-navy-500/10"
            />
            {normalizedPhonePreview && (
              <p className="mt-1 text-[11px] font-medium tabular-nums text-accent-600">
                Format WA: {normalizedPhonePreview}
              </p>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-navy-800">
              Alamat (Opsional)
            </label>
            <input
              type="text"
              value={businessAddress}
              onChange={(e) => setBusinessAddress(e.target.value)}
              placeholder="Jl. Merdeka No. 10"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-sm outline-none transition placeholder:text-slate-400 focus:border-navy-600 focus:bg-white focus:ring-4 focus:ring-navy-500/10"
            />
          </div>
        </div>

        <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-accent-200/80 bg-accent-50/60 p-3 transition hover:bg-accent-50">
          <input
            type="checkbox"
            checked={seedSample}
            onChange={(e) => setSeedSample(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-accent-300 text-accent-500 focus:ring-accent-500"
          />
          <div className="text-xs leading-snug">
            <p className="font-bold text-navy-900">
              Isi contoh produk &amp; pelanggan otomatis
            </p>
            <p className="text-slate-600">
              Langsung berisi 9 menu contoh agar bisa segera coba kasir.
            </p>
          </div>
        </label>

        <button
          type="submit"
          disabled={loading}
          className="mt-1 flex w-full items-center justify-center gap-2 rounded-xl bg-accent-500 px-4 py-3 text-sm font-bold text-white shadow-orange transition hover:bg-accent-600 disabled:opacity-60"
        >
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Menyiapkan usaha...
            </>
          ) : (
            <>
              Buat Akun Gratis
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </button>
      </form>
    </AuthSplitLayout>
  );
}
