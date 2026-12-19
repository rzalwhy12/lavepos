"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, Eye, EyeOff, Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { getReadableErrorMessage } from "@/lib/utils";
import { useToast } from "@/components/ui/ToastProvider";
import { AuthSplitLayout } from "@/components/auth/AuthSplitLayout";

export default function LoginPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const toast = useToast();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(
    searchParams.get("error") === "auth_callback_failed"
      ? "Verifikasi akun gagal atau tautan sudah kedaluwarsa. Silakan coba masuk kembali."
      : null
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLoading(true);

    try {
      const supabase = createClient();
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error) throw error;

      // Wajibkan verifikasi email Nodemailer sebelum masuk ke /pos
      const { data: verifyStatus } = await supabase.rpc(
        "get_my_email_verification_status"
      );
      const isEmailVerified = Boolean(
        (verifyStatus as { email_verified?: boolean } | null)?.email_verified
      );

      if (!isEmailVerified) {
        await supabase.auth.signOut();
        router.push(
          `/verify-email?sent=1&email=${encodeURIComponent(email.trim())}`
        );
        return;
      }

      // Pastikan user sudah memiliki usaha (tenant); jika belum arahkan ke pembuatan usaha,
      // atau jika login pertama (onboarding_completed === false) arahkan ke /onboarding
      let isFirstOnboarding = false;
      if (data.user) {
        const { data: membership } = await supabase
          .from("tenant_members")
          .select("tenant_id, role, tenant:tenants(onboarding_completed)")
          .eq("user_id", data.user.id)
          .eq("is_active", true)
          .limit(1)
          .maybeSingle();

        if (!membership) {
          toast.info("Selesaikan pembuatan usaha Anda untuk mulai memakai LavePOS.");
          router.push("/register?step=onboarding");
          router.refresh();
          return;
        }

        const tenantObj = Array.isArray(membership.tenant)
          ? membership.tenant[0]
          : membership.tenant;
        if (
          membership.role === "owner" &&
          tenantObj &&
          (tenantObj as { onboarding_completed?: boolean }).onboarding_completed === false
        ) {
          isFirstOnboarding = true;
        }
      }

      if (isFirstOnboarding) {
        toast.info("Selamat datang! Lengkapi data & logo usaha Anda terlebih dahulu.");
        router.push("/onboarding");
        router.refresh();
        return;
      }

      const nextPath = searchParams.get("next");
      const target =
        nextPath && nextPath.startsWith("/") ? nextPath : "/pos";

      toast.success("Selamat datang kembali!");
      router.push(target);
      router.refresh();
    } catch (err) {
      setErrorMsg(getReadableErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const isJustVerified = searchParams.get("verified") === "1";
  const isJustReset = searchParams.get("reset") === "1";

  return (
    <AuthSplitLayout
      mode="login"
      title="Masuk"
      subtitle="Lanjutkan kelola kasir dan pantau usaha Anda."
      footer={
        <>
          Belum punya akun?{" "}
          <Link
            href="/register"
            className="font-bold text-accent-600 hover:text-accent-700"
          >
            Daftar gratis 14 hari
          </Link>
        </>
      }
    >
      {isJustVerified && !errorMsg && (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
          Email Anda berhasil diverifikasi! Silakan masuk untuk melanjutkan.
        </div>
      )}

      {isJustReset && !errorMsg && (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
          Kata sandi berhasil diperbarui! Silakan masuk dengan kata sandi baru Anda.
        </div>
      )}

      {errorMsg && (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
          {errorMsg}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label
            htmlFor="email"
            className="mb-1.5 block text-xs font-semibold text-navy-800"
          >
            Email
          </label>
          <input
            id="email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="nama@usahaanda.com"
            className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-sm text-navy-900 outline-none transition placeholder:text-slate-400 focus:border-navy-600 focus:bg-white focus:ring-4 focus:ring-navy-500/10"
          />
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label
              htmlFor="password"
              className="block text-xs font-semibold text-navy-800"
            >
              Kata Sandi
            </label>
            <Link
              href={
                email.trim()
                  ? `/forgot-password?email=${encodeURIComponent(email.trim())}`
                  : "/forgot-password"
              }
              className="text-xs font-bold text-accent-600 transition hover:text-accent-700"
            >
              Lupa kata sandi?
            </Link>
          </div>
          <div className="relative">
            <input
              id="password"
              type={showPassword ? "text" : "password"}
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Masukkan kata sandi"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 pr-11 text-sm text-navy-900 outline-none transition placeholder:text-slate-400 focus:border-navy-600 focus:bg-white focus:ring-4 focus:ring-navy-500/10"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label="Tampilkan sandi"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-navy-700"
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        <button
          type="submit"
          disabled={loading}
          className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-navy-900 px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-navy-800 disabled:opacity-60"
        >
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Memproses...
            </>
          ) : (
            <>
              Lanjutkan
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </button>
      </form>
    </AuthSplitLayout>
  );
}
