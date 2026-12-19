"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Mail,
  RefreshCw,
} from "lucide-react";
import { AuthSplitLayout } from "@/components/auth/AuthSplitLayout";

export default function ForgotPasswordPage() {
  const searchParams = useSearchParams();
  const [email, setEmail] = useState(searchParams.get("email") ?? "");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const sendResetRequest = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!email.trim() || loading || cooldown > 0) return;

    setErrorMsg(null);
    setInfoMsg(null);
    setLoading(true);

    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        code?: string;
        retryAfter?: number;
        message?: string;
      };

      if (res.status === 429 && payload.code === "cooldown") {
        setCooldown(payload.retryAfter ?? 60);
        setErrorMsg(
          payload.message || "Tunggu sebentar sebelum meminta ulang."
        );
        return;
      }

      if (!res.ok || !payload.ok) {
        setErrorMsg(
          payload.message ||
            "Gagal mengirim email reset kata sandi. Silakan coba lagi."
        );
        return;
      }

      setSent(true);
      setCooldown(60);
      setInfoMsg(
        payload.message ||
          "Tautan reset kata sandi telah dikirim ke email Anda."
      );
    } catch {
      setErrorMsg("Koneksi terputus. Periksa jaringan Anda lalu coba lagi.");
    } finally {
      setLoading(false);
    }
  };

  if (sent) {
    return (
      <AuthSplitLayout
        mode="login"
        title="Cek Email Anda"
        subtitle="Kami telah mengirimkan tautan untuk membuat kata sandi baru."
        footer={
          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 font-bold text-navy-800 hover:text-accent-600"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Kembali ke Halaman Masuk
          </Link>
        }
      >
        <div className="space-y-4 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-50 text-accent-600 ring-1 ring-accent-200">
            <CheckCircle2 className="h-7 w-7" />
          </div>

          <p className="text-sm leading-relaxed text-slate-600">
            Jika <strong className="text-navy-900">{email.trim()}</strong>{" "}
            terdaftar di LavePOS, Anda akan menerima email berisi tombol{" "}
            <strong className="text-navy-900">Atur Kata Sandi Baru</strong>{" "}
            (berlaku 30 menit).
          </p>

          {infoMsg && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
              {infoMsg}
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
              {errorMsg}
            </div>
          )}

          <button
            type="button"
            disabled={loading || cooldown > 0}
            onClick={() => sendResetRequest()}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-bold text-navy-900 transition hover:bg-slate-100 disabled:opacity-60"
          >
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            {cooldown > 0
              ? `Kirim ulang dalam ${cooldown} detik`
              : "Kirim Ulang Tautan Reset"}
          </button>

          <button
            type="button"
            onClick={() => {
              setSent(false);
              setErrorMsg(null);
              setInfoMsg(null);
            }}
            className="text-xs font-semibold text-slate-500 hover:text-navy-800"
          >
            Gunakan alamat email lain
          </button>
        </div>
      </AuthSplitLayout>
    );
  }

  return (
    <AuthSplitLayout
      mode="login"
      title="Lupa Kata Sandi?"
      subtitle="Masukkan email akun Anda untuk menerima tautan reset kata sandi."
      footer={
        <Link
          href="/login"
          className="inline-flex items-center gap-1.5 font-bold text-navy-800 hover:text-accent-600"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Kembali ke Halaman Masuk
        </Link>
      }
    >
      {errorMsg && (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
          {errorMsg}
        </div>
      )}

      <form onSubmit={sendResetRequest} className="space-y-4">
        <div>
          <label
            htmlFor="reset-email"
            className="mb-1.5 block text-xs font-semibold text-navy-800"
          >
            Email Terdaftar
          </label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              id="reset-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="nama@usahaanda.com"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/60 py-2.5 pl-10 pr-3.5 text-sm text-navy-900 outline-none transition placeholder:text-slate-400 focus:border-navy-600 focus:bg-white focus:ring-4 focus:ring-navy-500/10"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={loading || cooldown > 0}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent-500 px-4 py-3 text-sm font-bold text-white shadow-orange transition hover:bg-accent-600 disabled:opacity-60"
        >
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Mengirim tautan...
            </>
          ) : cooldown > 0 ? (
            `Tunggu ${cooldown} detik...`
          ) : (
            <>
              Kirim Tautan Reset Sandi
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </button>
      </form>
    </AuthSplitLayout>
  );
}
