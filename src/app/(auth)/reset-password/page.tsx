"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
} from "lucide-react";
import { AuthSplitLayout } from "@/components/auth/AuthSplitLayout";
import { useToast } from "@/components/ui/ToastProvider";

type TokenState = "checking" | "valid" | "expired" | "used" | "invalid" | "done";

export default function ResetPasswordPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const toast = useToast();
  const token = searchParams.get("token")?.trim() ?? "";

  const [tokenState, setTokenState] = useState<TokenState>("checking");
  const [accountEmail, setAccountEmail] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function checkToken() {
      if (!token || token.length < 32) {
        if (active) setTokenState("invalid");
        return;
      }

      try {
        const res = await fetch(
          `/api/auth/reset-password?token=${encodeURIComponent(token)}`,
          { cache: "no-store" }
        );
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          status?: string;
          email?: string | null;
          message?: string;
        };

        if (!active) return;

        if (data.status === "valid") {
          setAccountEmail(data.email ?? null);
          setTokenState("valid");
        } else if (data.status === "expired") {
          setTokenState("expired");
        } else if (data.status === "used") {
          setTokenState("used");
        } else {
          if (data.message) setErrorMsg(data.message);
          setTokenState("invalid");
        }
      } catch {
        if (active) {
          setErrorMsg("Gagal memeriksa tautan reset. Coba muat ulang halaman.");
          setTokenState("invalid");
        }
      }
    }

    checkToken();
    return () => {
      active = false;
    };
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (password.length < 6) {
      setErrorMsg("Kata sandi baru minimal 6 karakter.");
      return;
    }

    if (password !== confirmPassword) {
      setErrorMsg("Konfirmasi kata sandi tidak cocok.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        status?: string;
        message?: string;
      };

      if (!res.ok || !data.ok) {
        if (data.status === "expired") setTokenState("expired");
        else if (data.status === "used") setTokenState("used");
        setErrorMsg(data.message || "Gagal memperbarui kata sandi.");
        return;
      }

      setTokenState("done");
      toast.success(
        "Kata sandi berhasil diperbarui!",
        "Silakan masuk menggunakan kata sandi baru Anda."
      );
      window.setTimeout(() => {
        router.replace("/login?reset=1");
      }, 1200);
    } catch {
      setErrorMsg("Koneksi terputus. Silakan coba lagi.");
    } finally {
      setSubmitting(false);
    }
  };

  if (tokenState === "checking") {
    return (
      <AuthSplitLayout
        mode="login"
        title="Memeriksa Tautan..."
        subtitle="Mohon tunggu sebentar."
      >
        <div className="flex flex-col items-center justify-center py-8 text-center">
          <Loader2 className="h-8 w-8 animate-spin text-accent-500" />
          <p className="mt-3 text-xs font-medium text-slate-500">
            Memvalidasi token reset kata sandi Anda...
          </p>
        </div>
      </AuthSplitLayout>
    );
  }

  if (tokenState === "done") {
    return (
      <AuthSplitLayout
        mode="login"
        title="Kata Sandi Diperbarui"
        subtitle="Anda akan diarahkan ke halaman masuk."
      >
        <div className="space-y-4 py-2 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 ring-1 ring-emerald-200">
            <CheckCircle2 className="h-7 w-7" />
          </div>
          <p className="text-sm text-slate-600">
            Kata sandi baru Anda sudah aktif. Silakan masuk kembali ke akun
            LavePOS Anda.
          </p>
          <Link
            href="/login?reset=1"
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-navy-900 px-4 py-3 text-sm font-bold text-white hover:bg-navy-800"
          >
            Masuk Sekarang
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </AuthSplitLayout>
    );
  }

  if (tokenState !== "valid") {
    const reasonTitle =
      tokenState === "expired"
        ? "Tautan Sudah Kedaluwarsa"
        : tokenState === "used"
        ? "Tautan Sudah Digunakan"
        : "Tautan Tidak Valid";

    const reasonDesc =
      errorMsg ||
      (tokenState === "expired"
        ? "Demi keamanan, tautan reset kata sandi hanya berlaku selama 30 menit."
        : tokenState === "used"
        ? "Tautan ini sudah pernah dipakai untuk mengganti kata sandi."
        : "Tautan reset kata sandi tidak ditemukan atau sudah tidak berlaku.");

    return (
      <AuthSplitLayout
        mode="login"
        title={reasonTitle}
        subtitle="Silakan minta tautan reset kata sandi yang baru."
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
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 ring-1 ring-amber-200">
            <AlertTriangle className="h-7 w-7" />
          </div>
          <p className="text-sm leading-relaxed text-slate-600">{reasonDesc}</p>
          <Link
            href="/forgot-password"
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-accent-500 px-4 py-3 text-sm font-bold text-white shadow-orange transition hover:bg-accent-600"
          >
            Minta Tautan Reset Baru
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </AuthSplitLayout>
    );
  }

  return (
    <AuthSplitLayout
      mode="login"
      title="Buat Kata Sandi Baru"
      subtitle={
        accountEmail
          ? `Atur kata sandi baru untuk ${accountEmail}`
          : "Masukkan kata sandi baru untuk akun LavePOS Anda."
      }
      footer={
        <Link
          href="/login"
          className="inline-flex items-center gap-1.5 font-bold text-navy-800 hover:text-accent-600"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Batal &amp; Kembali ke Masuk
        </Link>
      }
    >
      {errorMsg && (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
          {errorMsg}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label
            htmlFor="new-password"
            className="mb-1.5 block text-xs font-semibold text-navy-800"
          >
            Kata Sandi Baru
          </label>
          <div className="relative">
            <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              id="new-password"
              type={showPassword ? "text" : "password"}
              required
              minLength={6}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimal 6 karakter"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/60 py-2.5 pl-10 pr-11 text-sm text-navy-900 outline-none transition placeholder:text-slate-400 focus:border-navy-600 focus:bg-white focus:ring-4 focus:ring-navy-500/10"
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

        <div>
          <label
            htmlFor="confirm-password"
            className="mb-1.5 block text-xs font-semibold text-navy-800"
          >
            Ulangi Kata Sandi Baru
          </label>
          <input
            id="confirm-password"
            type={showPassword ? "text" : "password"}
            required
            minLength={6}
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Ketik ulang kata sandi baru"
            className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-sm text-navy-900 outline-none transition placeholder:text-slate-400 focus:border-navy-600 focus:bg-white focus:ring-4 focus:ring-navy-500/10"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="mt-1 flex w-full items-center justify-center gap-2 rounded-xl bg-accent-500 px-4 py-3 text-sm font-bold text-white shadow-orange transition hover:bg-accent-600 disabled:opacity-60"
        >
          {submitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Menyimpan kata sandi...
            </>
          ) : (
            <>
              Simpan Kata Sandi Baru
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </button>
      </form>
    </AuthSplitLayout>
  );
}
