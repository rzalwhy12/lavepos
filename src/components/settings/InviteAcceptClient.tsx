"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  LogIn,
  ShieldCheck,
  UserPlus,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { getReadableErrorMessage } from "@/lib/utils";
import { useToast } from "@/components/ui/ToastProvider";
import { Badge } from "@/components/ui/Badge";

export interface InvitationPreview {
  id: string;
  tenant_name: string;
  email: string;
  display_name: string | null;
  role: "admin" | "cashier";
  status: "pending" | "accepted" | "revoked" | "expired";
  expires_at: string;
}

export function InviteAcceptClient({
  token,
  preview,
  currentUserEmail,
}: {
  token: string;
  preview: InvitationPreview;
  currentUserEmail: string | null;
}) {
  const router = useRouter();
  const toast = useToast();

  const [accepting, setAccepting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Form buat kata sandi untuk anggota baru langsung di halaman undangan
  const [fullName, setFullName] = useState(preview.display_name || "");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [creating, setCreating] = useState(false);

  const roleLabel = preview.role === "admin" ? "Admin" : "Kasir";
  const isExpired = preview.status === "expired";
  const isRevoked = preview.status === "revoked";
  const isAccepted = preview.status === "accepted";
  const emailMismatch =
    currentUserEmail &&
    currentUserEmail.toLowerCase() !== preview.email.toLowerCase();

  const handleAccept = async () => {
    setErrorMsg(null);
    setAccepting(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("accept_team_invitation", {
        p_token: token,
      });
      if (error) throw error;
      toast.success(
        `Selamat bergabung di ${preview.tenant_name}!`,
        `Akses Anda aktif sebagai ${roleLabel}.`
      );
      router.push("/pos");
      router.refresh();
    } catch (err) {
      setErrorMsg(getReadableErrorMessage(err));
    } finally {
      setAccepting(false);
    }
  };

  const handleCreatePasswordAndJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (password.length < 6) {
      setErrorMsg("Kata sandi minimal 6 karakter.");
      return;
    }

    setCreating(true);
    try {
      const supabase = createClient();

      // 1. Daftarkan akun Supabase Auth dengan email undangan & password pilihan anggota
      const { data: signUpData, error: signUpError } =
        await supabase.auth.signUp({
          email: preview.email,
          password,
          options: {
            data: {
              full_name: fullName.trim() || preview.email.split("@")[0],
            },
          },
        });

      if (signUpError) throw signUpError;

      // 2. Pastikan session aktif lalu terima undangan tim secara otomatis
      if (signUpData.session) {
        const { error: acceptErr } = await supabase.rpc(
          "accept_team_invitation",
          { p_token: token }
        );
        if (acceptErr) throw acceptErr;

        toast.success(
          `Selamat bergabung di ${preview.tenant_name}!`,
          `Akun Anda aktif sebagai ${roleLabel}.`
        );
        router.push("/pos");
        router.refresh();
        return;
      }

      // Fallback bila Confirm email Supabase aktif
      toast.info(
        "Akun dibuat",
        "Silakan masuk menggunakan email dan kata sandi baru Anda."
      );
      router.push(`/login?next=/invite/${token}`);
    } catch (err) {
      setErrorMsg(getReadableErrorMessage(err));
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-navy-950 via-navy-900 to-navy-800 px-4 py-12">
      <div className="w-full max-w-md rounded-3xl border border-white/15 bg-white p-7 shadow-float sm:p-8">
        <div className="mb-5 flex justify-center">
          <img
            src="/lavepos-logo-wide.png"
            alt="LavePOS"
            className="h-9 w-auto object-contain"
          />
        </div>

        {isExpired || isRevoked || isAccepted ? (
          <div className="space-y-4 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-500">
              {isAccepted ? (
                <CheckCircle2 className="h-7 w-7 text-emerald-600" />
              ) : (
                <AlertTriangle className="h-7 w-7 text-accent-600" />
              )}
            </div>
            <h1 className="text-xl font-extrabold text-navy-900">
              {isAccepted
                ? "Undangan Sudah Digunakan"
                : isExpired
                ? "Undangan Sudah Kedaluwarsa"
                : "Undangan Dibatalkan"}
            </h1>
            <p className="text-sm text-slate-600">
              {isAccepted
                ? `Anda sudah bergabung di ${preview.tenant_name}.`
                : "Hubungi Pemilik usaha untuk meminta link undangan baru."}
            </p>
            <Link
              href={isAccepted ? "/pos" : "/login"}
              className="inline-flex w-full items-center justify-center rounded-xl bg-navy-900 px-4 py-3 text-sm font-bold text-white hover:bg-navy-800"
            >
              {isAccepted ? "Buka Kasir" : "Ke Halaman Masuk"}
            </Link>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="text-center">
              <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-50 text-accent-600 ring-1 ring-accent-200">
                <ShieldCheck className="h-7 w-7" />
              </div>
              <h1 className="text-xl font-extrabold text-navy-900">
                Undangan Tim Usaha
              </h1>
              <p className="mt-1.5 text-sm text-slate-600">
                Anda diundang bergabung ke{" "}
                <strong className="text-navy-900">{preview.tenant_name}</strong>{" "}
                sebagai <Badge variant="orange">{roleLabel}</Badge>.
              </p>
            </div>

            {errorMsg && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                {errorMsg}
              </div>
            )}

            {emailMismatch && (
              <div className="rounded-xl border border-accent-200 bg-accent-50 px-3.5 py-2.5 text-xs text-accent-900">
                Anda sedang login sebagai <strong>{currentUserEmail}</strong>.
                Silakan keluar dan masuk memakai email{" "}
                <strong>{preview.email}</strong>.
              </div>
            )}

            {currentUserEmail ? (
              <button
                type="button"
                disabled={accepting || Boolean(emailMismatch)}
                onClick={handleAccept}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-accent-500 px-4 py-3 text-sm font-bold text-white shadow-orange hover:bg-accent-600 disabled:opacity-50"
              >
                {accepting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                Terima Undangan &amp; Masuk
              </button>
            ) : (
              <form
                onSubmit={handleCreatePasswordAndJoin}
                className="space-y-3.5"
              >
                <div>
                  <label className="mb-1 block text-xs font-semibold text-navy-800">
                    Email Undangan
                  </label>
                  <input
                    type="email"
                    disabled
                    value={preview.email}
                    className="w-full rounded-xl border border-slate-200 bg-slate-100 px-3.5 py-2.5 text-sm font-semibold text-slate-600"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-navy-800">
                    Nama Lengkap
                  </label>
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Contoh: Budi Santoso"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-navy-600 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-navy-800">
                    Buat Kata Sandi Baru
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? "text" : "password"}
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Minimal 6 karakter"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 pr-11 text-sm outline-none focus:border-navy-600 focus:bg-white"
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
                  disabled={creating}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-accent-500 px-4 py-3 text-sm font-bold text-white shadow-orange hover:bg-accent-600 disabled:opacity-60"
                >
                  {creating ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <UserPlus className="h-4 w-4" />
                  )}
                  Buat Password &amp; Gabung Tim
                </button>

                <div className="border-t border-slate-100 pt-3 text-center">
                  <Link
                    href={`/login?next=/invite/${token}`}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-navy-700 hover:text-accent-600"
                  >
                    <LogIn className="h-3.5 w-3.5" />
                    Sudah punya akun? Masuk di sini
                  </Link>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
