"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Loader2,
  Mail,
  RefreshCw,
} from "lucide-react";

type VerifyState = "idle" | "loading" | "verified" | "used" | "expired" | "invalid" | "error";

export function VerifyEmailClient({
  sessionEmail,
}: {
  sessionEmail: string | null;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token")?.trim() ?? "";
  const isJustSent = searchParams.get("sent") === "1" && !token;
  const emailParam = searchParams.get("email")?.trim() ?? "";

  const [state, setState] = useState<VerifyState>(token ? "loading" : "idle");
  const [message, setMessage] = useState<string>("");
  const [verifiedEmail, setVerifiedEmail] = useState<string | null>(null);

  const [resendEmail, setResendEmail] = useState(
    emailParam || sessionEmail || ""
  );
  const [resending, setResending] = useState(false);
  const [resendFeedback, setResendFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setInterval(() => {
      setCooldown((c) => Math.max(0, c - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [cooldown]);

  // Setelah verifikasi berhasil, arahkan otomatis ke halaman /login
  useEffect(() => {
    if (state !== "verified") return;
    const timer = window.setTimeout(() => {
      router.push("/login?verified=1");
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [state, router]);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;

    const runVerify = async () => {
      setState("loading");
      try {
        const res = await fetch("/api/auth/verify-email", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        });
        const data = (await res.json()) as {
          status?: VerifyState;
          message?: string;
          email?: string | null;
        };
        if (cancelled) return;

        setState(data.status || (res.ok ? "verified" : "invalid"));
        setMessage(
          data.message || "Tautan verifikasi tidak valid atau sudah kedaluwarsa."
        );
        if (data.email) setVerifiedEmail(data.email);
      } catch {
        if (!cancelled) {
          setState("error");
          setMessage("Tidak dapat terhubung ke server. Silakan coba lagi.");
        }
      }
    };

    runVerify();
    return () => {
      cancelled = true;
    };
  }, [token]);

  const handleResend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resendEmail.trim() || cooldown > 0) return;
    setResending(true);
    setResendFeedback(null);

    try {
      const res = await fetch("/api/auth/send-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: resendEmail.trim() }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        message?: string;
        code?: string;
        retryAfter?: number;
      };

      if (res.status === 429 || data.code === "cooldown") {
        setCooldown(data.retryAfter ?? 60);
        setResendFeedback({
          type: "error",
          text: data.message || "Tunggu sebentar sebelum mengirim ulang.",
        });
        return;
      }

      if (!res.ok || !data.ok) {
        setResendFeedback({
          type: "error",
          text: data.message || "Gagal mengirim email verifikasi.",
        });
        return;
      }

      setCooldown(60);
      setResendFeedback({
        type: "success",
        text:
          data.message ||
          "Jika email terdaftar, kami telah mengirim tautan verifikasi baru.",
      });
    } catch {
      setResendFeedback({
        type: "error",
        text: "Koneksi gagal. Silakan coba kembali.",
      });
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-navy-950 via-navy-900 to-navy-800 px-4 py-12">
      <div className="w-full max-w-md rounded-3xl border border-white/15 bg-white p-7 text-center shadow-float sm:p-8">
        <div className="mb-6 flex justify-center">
          <Link href="/">
            <img
              src="/lavepos-logo-wide.png"
              alt="LavePOS"
              className="h-9 w-auto object-contain"
            />
          </Link>
        </div>

        {/* Loading */}
        {state === "loading" && (
          <div className="space-y-4 py-4">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-navy-50 text-navy-700">
              <Loader2 className="h-7 w-7 animate-spin" />
            </div>
            <h1 className="text-xl font-extrabold text-navy-900">
              Memverifikasi Email...
            </h1>
            <p className="text-sm text-slate-500">
              Mohon tunggu sebentar, kami sedang memeriksa tautan verifikasi Anda.
            </p>
          </div>
        )}

        {/* Success */}
        {state === "verified" && (
          <div className="space-y-5">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 ring-1 ring-emerald-200">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <div>
              <h1 className="text-xl font-extrabold text-navy-900">
                Email Berhasil Diverifikasi!
              </h1>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                {verifiedEmail ? (
                  <>
                    Alamat <strong className="text-navy-900">{verifiedEmail}</strong>{" "}
                    sudah aktif. Mengalihkan otomatis ke halaman masuk...
                  </>
                ) : (
                  "Email Anda aktif. Mengalihkan otomatis ke halaman masuk..."
                )}
              </p>
            </div>
            <Link
              href="/login?verified=1"
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-accent-500 px-4 py-3 text-sm font-bold text-white shadow-orange hover:bg-accent-600"
            >
              Masuk Sekarang
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        )}

        {/* Already Used */}
        {state === "used" && (
          <div className="space-y-5">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-navy-50 text-navy-700 ring-1 ring-navy-200">
              <CheckCircle2 className="h-7 w-7" />
            </div>
            <div>
              <h1 className="text-xl font-extrabold text-navy-900">
                Tautan Sudah Digunakan
              </h1>
              <p className="mt-1.5 text-sm text-slate-600">{message}</p>
            </div>
            <Link
              href={sessionEmail ? "/pos" : "/login"}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-navy-900 px-4 py-3 text-sm font-bold text-white hover:bg-navy-800"
            >
              {sessionEmail ? "Buka Kasir" : "Ke Halaman Masuk"}
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        )}

        {/* Expired / Invalid / Idle / Error -> Show Resend Form */}
        {(state === "expired" ||
          state === "invalid" ||
          state === "idle" ||
          state === "error") && (
          <div className="space-y-5">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-50 text-accent-600 ring-1 ring-accent-200">
              {state === "expired" ? (
                <Clock className="h-7 w-7" />
              ) : state === "idle" ? (
                <Mail className="h-7 w-7" />
              ) : (
                <AlertTriangle className="h-7 w-7" />
              )}
            </div>

            <div>
              <h1 className="text-xl font-extrabold text-navy-900">
                {state === "expired"
                  ? "Tautan Kedaluwarsa"
                  : state === "invalid"
                  ? "Tautan Tidak Valid"
                  : state === "error"
                  ? "Gagal Memverifikasi"
                  : isJustSent
                  ? "Cek Email Anda!"
                  : "Kirim Email Verifikasi"}
              </h1>
              <p className="mt-1.5 text-sm text-slate-600">
                {message ||
                  (isJustSent
                    ? `Kami telah mengirim tautan verifikasi ke ${
                        emailParam || "email Anda"
                      }. Klik tombol "Verifikasi Email" di email tersebut (cek juga folder Spam / Promosi) sebelum masuk ke LavePOS.`
                    : "Masukkan email akun Anda untuk mengirim tautan verifikasi baru.")}
              </p>
            </div>

            {resendFeedback && (
              <div
                className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                  resendFeedback.type === "success"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border-rose-200 bg-rose-50 text-rose-700"
                }`}
              >
                {resendFeedback.text}
              </div>
            )}

            <form onSubmit={handleResend} className="space-y-3 text-left">
              <div>
                <label className="mb-1 block text-xs font-semibold text-navy-800">
                  Alamat Email
                </label>
                <input
                  type="email"
                  required
                  value={resendEmail}
                  onChange={(e) => setResendEmail(e.target.value)}
                  placeholder="nama@usahaanda.com"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-navy-600 focus:bg-white"
                />
              </div>
              <button
                type="submit"
                disabled={resending || cooldown > 0}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-accent-500 px-4 py-3 text-sm font-bold text-white shadow-orange hover:bg-accent-600 disabled:opacity-55"
              >
                {resending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="h-4 w-4" />
                )}
                {cooldown > 0
                  ? `Kirim Ulang (${cooldown}d)`
                  : "Kirim Ulang Email Verifikasi"}
              </button>
            </form>

            <div className="border-t border-slate-100 pt-4">
              <Link
                href="/login"
                className="text-xs font-bold text-navy-700 hover:text-accent-600"
              >
                Kembali ke halaman Masuk
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
