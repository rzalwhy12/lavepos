"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { getReadableErrorMessage } from "@/lib/utils";
import { useToast } from "@/components/ui/ToastProvider";

export default function AdminLoginPage() {
  const router = useRouter();
  const toast = useToast();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLoading(true);

    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error) throw error;

      // Pastikan akun yang masuk benar-benar terdaftar sebagai Admin Developer
      const { data: isAdmin, error: checkError } = await supabase.rpc(
        "is_platform_admin"
      );

      if (checkError) {
        await supabase.auth.signOut();
        throw new Error(
          "Migrasi 0004_platform_admin.sql belum dijalankan di Supabase."
        );
      }

      if (!isAdmin) {
        await supabase.auth.signOut();
        setErrorMsg(
          "Akun ini bukan Admin Developer. Silakan gunakan halaman masuk biasa untuk akun kasir/usaha."
        );
        return;
      }

      toast.success("Berhasil masuk ke Portal Admin Developer!");
      router.push("/admin");
      router.refresh();
    } catch (err) {
      setErrorMsg(getReadableErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-gradient-to-br from-navy-950 via-navy-900 to-navy-800 px-4 py-10">
      {/* Decorative glow */}
      <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-accent-500/15 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 -left-24 h-80 w-80 rounded-full bg-navy-400/20 blur-3xl" />

      <div className="auth-pop-in relative w-full max-w-md">
        {/* Top Logo + Badge */}
        <div className="mb-7 flex flex-col items-center gap-3 text-center">
          <div className="inline-flex items-center rounded-2xl bg-white px-5 py-2.5 shadow-card">
            <img
              src="/lavepos-logo-wide.png"
              alt="LavePOS — Sistem Kasir & Usaha"
              className="h-9 w-auto object-contain"
            />
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-accent-400/30 bg-accent-500/15 px-3.5 py-1 text-[11px] font-bold uppercase tracking-wider text-accent-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            Portal Admin Developer
          </span>
        </div>

        {/* White Card */}
        <div className="rounded-3xl border border-white/15 bg-white p-6 shadow-float sm:p-8">
          <h1 className="text-xl font-extrabold text-navy-900">
            Masuk Admin Developer
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            Khusus pengelola platform untuk memantau usaha, paket, dan langganan.
          </p>

          {errorMsg && (
            <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
              {errorMsg}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div>
              <label
                htmlFor="admin-email"
                className="mb-1.5 block text-xs font-semibold text-navy-800"
              >
                Email Developer
              </label>
              <input
                id="admin-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="lavepos@gmail.com"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm text-navy-900 outline-none transition placeholder:text-slate-400 focus:border-navy-600 focus:bg-white focus:ring-4 focus:ring-navy-500/10"
              />
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label
                  htmlFor="admin-password"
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
                  id="admin-password"
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Masukkan kata sandi"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 pr-11 text-sm text-navy-900 outline-none transition placeholder:text-slate-400 focus:border-navy-600 focus:bg-white focus:ring-4 focus:ring-navy-500/10"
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
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent-500 px-4 py-3 text-sm font-bold text-white shadow-orange transition hover:bg-accent-600 disabled:opacity-60"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Memverifikasi akses...
                </>
              ) : (
                <>
                  Masuk ke Console Admin
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </form>

          <div className="mt-6 border-t border-slate-100 pt-4 text-center">
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-navy-700 transition hover:text-accent-600"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Bukan admin? Masuk ke Kasir / Usaha
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
