import React from "react";
import Link from "next/link";
import {
  Check,
  MessageCircle,
  Printer,
  ReceiptText,
  TrendingUp,
} from "lucide-react";

interface AuthSplitLayoutProps {
  mode: "login" | "register";
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export function AuthSplitLayout({
  mode,
  title,
  subtitle,
  children,
  footer,
}: AuthSplitLayoutProps) {
  const isRegister = mode === "register";

  return (
    <div className="grid min-h-screen bg-white lg:grid-cols-2">
      {/* LEFT PANEL: Light editorial showcase + device mockup (hidden on mobile) */}
      <div className="relative hidden flex-col items-center justify-center overflow-hidden bg-[#F4F6FA] px-10 py-14 lg:flex xl:px-16">
        {/* Subtle decorative circles & squares matching reference aesthetic */}
        <div className="pointer-events-none absolute left-14 top-16 h-14 w-14 rounded-full border border-navy-200/80 bg-white/70" />
        <div className="pointer-events-none absolute right-20 top-24 h-6 w-6 rounded-md border border-navy-300/70" />
        <div className="pointer-events-none absolute bottom-28 left-20 h-20 w-20 rounded-full border border-accent-200 bg-accent-50/70" />
        <div className="pointer-events-none absolute bottom-24 right-14 h-7 w-7 rounded-md border border-navy-300/60" />

        {/* Central Mockup Composition */}
        <div
          key={`mockup-${mode}`}
          className={`relative w-full max-w-[440px] ${
            isRegister ? "auth-slide-left" : "auth-slide-right"
          }`}
        >
          {/* Floating Checkmark Badge */}
          <div className="auth-pop-in absolute -top-7 left-1/2 z-20 flex h-14 w-14 -translate-x-1/2 items-center justify-center rounded-full border border-navy-200 bg-white shadow-card">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-accent-50">
              <Check className="h-5 w-5 stroke-[2.5] text-accent-500" />
            </div>
          </div>

          {/* Floating Left Card */}
          <div className="auth-float absolute -left-6 top-16 z-20 flex items-center gap-2.5 rounded-xl border border-slate-200/80 bg-white px-3.5 py-2.5 shadow-card">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-navy-900 text-accent-400">
              {isRegister ? (
                <ReceiptText className="h-4 w-4" />
              ) : (
                <Printer className="h-4 w-4" />
              )}
            </div>
            <div>
              <p className="text-[10px] font-semibold text-slate-400">
                {isRegister ? "Nota Digital" : "Siap Cetak"}
              </p>
              <p className="text-xs font-extrabold text-navy-900">
                {isRegister ? "Kirim WA + Foto" : "Thermal & A4"}
              </p>
            </div>
          </div>

          {/* Floating Right Card */}
          <div className="auth-float-delayed absolute -right-5 bottom-16 z-20 rounded-xl border border-slate-200/80 bg-white px-3.5 py-2.5 shadow-card">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent-50 text-accent-600">
                {isRegister ? (
                  <TrendingUp className="h-3.5 w-3.5" />
                ) : (
                  <MessageCircle className="h-3.5 w-3.5" />
                )}
              </div>
              <div>
                <p className="text-[10px] font-semibold text-slate-400">
                  {isRegister ? "Laba Bersih" : "Status Transaksi"}
                </p>
                <p className="text-xs font-extrabold tabular-nums text-navy-900">
                  {isRegister ? "+Rp 1.480.000" : "LV-2612 · LUNAS"}
                </p>
              </div>
            </div>
          </div>

          {/* Device Frame (Monitor for Register, Laptop-style for Login) */}
          <div className="relative mx-auto mt-3">
            <div className="overflow-hidden rounded-2xl border-[6px] border-navy-900 bg-white shadow-float">
              {/* Top App Bar inside Mockup */}
              <div className="flex items-center justify-between border-b border-slate-100 bg-navy-900 px-4 py-2.5">
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-rose-400" />
                  <span className="h-2 w-2 rounded-full bg-amber-400" />
                  <span className="h-2 w-2 rounded-full bg-emerald-400" />
                </div>
                <span className="text-[10px] font-bold tracking-wide text-navy-200">
                  LavePOS · {isRegister ? "Dashboard Usaha" : "Kasir Cepat"}
                </span>
                <span className="rounded bg-accent-500/20 px-1.5 py-0.5 text-[9px] font-bold text-accent-300">
                  LIVE
                </span>
              </div>

              {/* Screen Body */}
              <div className="grid grid-cols-12 gap-2.5 bg-canvas p-3.5">
                {/* Mini sidebar */}
                <div className="col-span-2 space-y-2 rounded-xl bg-navy-900 p-2">
                  <div className="h-2 w-full rounded bg-accent-500" />
                  <div className="h-1.5 w-4/5 rounded bg-white/25" />
                  <div className="h-1.5 w-full rounded bg-white/15" />
                  <div className="h-1.5 w-3/4 rounded bg-white/15" />
                  <div className="h-1.5 w-4/5 rounded bg-white/15" />
                </div>

                {/* Mini Content */}
                <div className="col-span-10 space-y-2.5">
                  <div className="grid grid-cols-3 gap-2">
                    <div className="rounded-lg border border-slate-200 bg-white p-2">
                      <p className="text-[8px] font-semibold text-slate-400">
                        Omzet
                      </p>
                      <p className="text-[10px] font-extrabold tabular-nums text-navy-900">
                        Rp 4,2jt
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white p-2">
                      <p className="text-[8px] font-semibold text-slate-400">
                        Transaksi
                      </p>
                      <p className="text-[10px] font-extrabold tabular-nums text-navy-900">
                        86 Nota
                      </p>
                    </div>
                    <div className="rounded-lg border border-accent-200 bg-accent-50 p-2">
                      <p className="text-[8px] font-semibold text-accent-700">
                        Laba
                      </p>
                      <p className="text-[10px] font-extrabold tabular-nums text-accent-600">
                        Rp 1,4jt
                      </p>
                    </div>
                  </div>

                  {/* Mini Rows / Products */}
                  <div className="space-y-1.5 rounded-xl border border-slate-200 bg-white p-2.5">
                    {[
                      { name: "Es Kopi Susu Gula Aren", qty: "2×", val: "Rp 36.000" },
                      { name: "Croissant Butter", qty: "1×", val: "Rp 22.000" },
                      { name: "Matcha Latte Dingin", qty: "1×", val: "Rp 24.000" },
                    ].map((row) => (
                      <div
                        key={row.name}
                        className="flex items-center justify-between border-b border-slate-50 pb-1 text-[9px] last:border-0 last:pb-0"
                      >
                        <span className="font-semibold text-navy-900">
                          {row.name}
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-slate-100 px-1 py-0.5 font-bold text-slate-500">
                            {row.qty}
                          </span>
                          <span className="font-extrabold tabular-nums text-navy-900">
                            {row.val}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Mini Action Bar */}
                  <div className="flex gap-2">
                    <div className="flex-1 rounded-lg bg-accent-500 py-1.5 text-center text-[9px] font-bold text-white">
                      Bayar · Rp 82.000
                    </div>
                    <div className="rounded-lg bg-navy-900 px-3 py-1.5 text-[9px] font-bold text-white">
                      Cetak
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Stand for Monitor (Register) / Base for Laptop (Login) */}
            {isRegister ? (
              <div className="flex flex-col items-center">
                <div className="h-8 w-16 bg-gradient-to-b from-slate-300 to-slate-200" />
                <div className="h-2.5 w-36 rounded-full bg-slate-300 shadow-sm" />
              </div>
            ) : (
              <div className="mx-auto h-3 w-[106%] -translate-x-[3%] rounded-b-xl bg-gradient-to-b from-slate-300 to-slate-200 shadow-md" />
            )}
          </div>
        </div>

        {/* Left Panel Caption */}
        <div
          key={`caption-${mode}`}
          className="auth-pop-in mt-10 max-w-sm text-center"
        >
          <h2 className="text-2xl font-extrabold tracking-tight text-navy-900">
            {isRegister
              ? "Catat, Kelola & Cetak"
              : "Jualan Lebih Cepat & Rapi"}
          </h2>
          <p className="mt-2.5 text-sm leading-relaxed text-slate-500">
            {isRegister
              ? "LavePOS membantu UMKM mengatur kasir, stok, pajak sederhana, dan nota WhatsApp dalam satu platform digital."
              : "Pantau transaksi, stok menipis, dan laba bersih harian usaha Anda langsung dari HP, tablet, atau laptop."}
          </p>
        </div>
      </div>

      {/* RIGHT PANEL: Crisp Pure White Form Column */}
      <div className="flex flex-col items-center justify-center bg-white px-5 py-10 sm:px-10">
        <div className="w-full max-w-[430px]">
          {/* Centered Logo */}
          <div className="mb-7 flex justify-center">
            <Link href="/" aria-label="Beranda LavePOS">
              <img
                src="/lavepos-logo-wide.png"
                alt="LavePOS — Sistem Kasir & Usaha"
                className="h-9 w-auto object-contain"
              />
            </Link>
          </div>

          {/* Centered Title */}
          <div
            key={`title-${mode}`}
            className="auth-pop-in mb-6 text-center"
          >
            <h1 className="text-2xl font-extrabold tracking-tight text-navy-900 sm:text-[26px]">
              {title}
            </h1>
            {subtitle && (
              <p className="mt-1.5 text-sm text-slate-500">{subtitle}</p>
            )}
          </div>

          {/* Framed White Form Card matching reference */}
          <div
            key={`card-${mode}`}
            className={`rounded-2xl border border-slate-200/80 bg-white p-6 shadow-card sm:p-7 ${
              isRegister ? "auth-slide-right" : "auth-slide-left"
            }`}
          >
            {children}
          </div>

          {footer && (
            <div className="mt-6 text-center text-sm text-slate-500">
              {footer}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
