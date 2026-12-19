"use client";

import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  Download,
  MonitorSmartphone,
  PlusSquare,
  Share,
  Smartphone,
  Sparkles,
  X,
} from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: "accepted" | "dismissed";
    platform: string;
  }>;
  prompt(): Promise<void>;
}

const DISMISS_STORAGE_KEY = "lavepos_pwa_install_dismissed_until";
const DISMISS_DAYS = 7;

export const OPEN_PWA_INSTALL_EVENT = "lavepos:open-pwa-install";

export function triggerPwaInstallModal() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(OPEN_PWA_INSTALL_EVENT));
  }
}

export function PwaInstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [open, setOpen] = useState(false);
  const [isIos, setIsIos] = useState(false);
  const [isStandalone, setIsStandalone] = useState(true);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    // Cek apakah sudah berjalan sebagai aplikasi terinstal (standalone)
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone ===
        true;
    setIsStandalone(standalone);

    if (standalone) return;

    // Daftarkan service worker agar browser mengizinkan instalasi PWA
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // Abaikan bila gagal di mode tertentu
      });
    }

    const ua = window.navigator.userAgent.toLowerCase();
    const iosDevice =
      /iphone|ipad|ipod/.test(ua) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    setIsIos(iosDevice);

    const dismissedUntil = Number(
      window.localStorage.getItem(DISMISS_STORAGE_KEY) || "0"
    );
    const shouldAutoShow = Date.now() > dismissedUntil;

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      if (shouldAutoShow) {
        window.setTimeout(() => setOpen(true), 1200);
      }
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setOpen(false);
      setIsStandalone(true);
    };

    const handleManualOpen = () => {
      setOpen(true);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);
    window.addEventListener(OPEN_PWA_INSTALL_EVENT, handleManualOpen);

    // Di iOS Safari tidak ada event `beforeinstallprompt`, tampilkan panduan otomatis setelah jeda singkat
    let iosTimer: number | undefined;
    if (iosDevice && shouldAutoShow) {
      iosTimer = window.setTimeout(() => setOpen(true), 1800);
    }

    return () => {
      window.removeEventListener(
        "beforeinstallprompt",
        handleBeforeInstallPrompt
      );
      window.removeEventListener("appinstalled", handleAppInstalled);
      window.removeEventListener(OPEN_PWA_INSTALL_EVENT, handleManualOpen);
      if (iosTimer) window.clearTimeout(iosTimer);
    };
  }, []);

  const handleDismiss = () => {
    setOpen(false);
    try {
      const until = Date.now() + DISMISS_DAYS * 24 * 60 * 60 * 1000;
      window.localStorage.setItem(DISMISS_STORAGE_KEY, String(until));
    } catch {
      // Abaikan error storage
    }
  };

  const handleInstallClick = async () => {
    if (!deferredPrompt) return;
    setInstalling(true);
    try {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === "accepted") {
        setOpen(false);
        setDeferredPrompt(null);
      }
    } finally {
      setInstalling(false);
    }
  };

  if (isStandalone || !open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-navy-950/60 p-3 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleDismiss();
      }}
    >
      <div className="auth-pop-in relative w-full max-w-md overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-float">
        {/* Header Navy Banner */}
        <div className="relative bg-gradient-to-br from-navy-900 via-navy-800 to-navy-900 px-6 pb-6 pt-5 text-white">
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Tutup modal install"
            className="absolute right-4 top-4 rounded-xl p-1.5 text-navy-200 transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>

          <div className="flex items-center gap-3.5">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-white/20 bg-white p-1.5 shadow-card">
              <img
                src="/lavepos-icon.png"
                alt="LavePOS"
                className="h-full w-full object-contain"
              />
            </div>
            <div>
              <span className="inline-flex items-center gap-1 rounded-full bg-accent-500/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-accent-300 ring-1 ring-inset ring-accent-400/30">
                <Sparkles className="h-3 w-3" />
                Aplikasi Kasir (PWA)
              </span>
              <h2 className="mt-1 text-lg font-extrabold tracking-tight">
                Install LavePOS di Perangkat
              </h2>
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="space-y-4 p-6">
          <p className="text-xs leading-relaxed text-slate-600 sm:text-sm">
            Pasang <strong className="text-navy-900">LavePOS</strong> di layar
            utama HP, tablet kasir, atau desktop Anda agar lebih cepat dibuka
            dan tampil penuh seperti aplikasi native.
          </p>

          <div className="grid grid-cols-1 gap-2 text-xs text-slate-700">
            {[
              "Akses 1-klik langsung dari Home Screen / Desktop",
              "Tampilan layar penuh tanpa address bar browser",
              "Ringan & selalu sinkron real-time dengan kasir",
            ].map((item) => (
              <div
                key={item}
                className="flex items-center gap-2 rounded-xl bg-navy-50/70 px-3 py-2 font-semibold text-navy-900"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0 text-accent-500" />
                <span>{item}</span>
              </div>
            ))}
          </div>

          {deferredPrompt ? (
            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleDismiss}
                className="flex-1 rounded-2xl border border-slate-200 px-4 py-3 text-xs font-bold text-slate-600 transition hover:bg-slate-50 sm:text-sm"
              >
                Nanti Saja
              </button>
              <button
                type="button"
                disabled={installing}
                onClick={handleInstallClick}
                className="inline-flex flex-[1.4] items-center justify-center gap-2 rounded-2xl bg-accent-500 px-4 py-3 text-xs font-bold text-white shadow-orange transition hover:bg-accent-600 disabled:opacity-60 sm:text-sm"
              >
                <Download className="h-4 w-4" />
                {installing ? "Memasang..." : "Install Sekarang"}
              </button>
            </div>
          ) : isIos ? (
            <div className="space-y-3">
              <div className="rounded-2xl border border-accent-200 bg-accent-50/70 p-3.5 text-xs text-navy-900 space-y-2">
                <p className="flex items-center gap-1.5 font-extrabold text-accent-700">
                  <Smartphone className="h-4 w-4" />
                  Cara Install di iPhone / iPad (Safari):
                </p>
                <ol className="space-y-1.5 pl-4 list-decimal text-slate-700">
                  <li>
                    Ketuk ikon{" "}
                    <span className="inline-flex items-center gap-1 rounded bg-white px-1.5 py-0.5 font-bold text-navy-900 ring-1 ring-slate-200">
                      <Share className="h-3 w-3 text-sky-600" /> Bagikan (Share)
                    </span>{" "}
                    di bagian bawah browser Safari.
                  </li>
                  <li>
                    Pilih{" "}
                    <span className="inline-flex items-center gap-1 rounded bg-white px-1.5 py-0.5 font-bold text-navy-900 ring-1 ring-slate-200">
                      <PlusSquare className="h-3 w-3 text-navy-800" /> Tambah ke
                      Layar Utama
                    </span>
                    .
                  </li>
                  <li>
                    Ketuk <strong>Tambah (Add)</strong> di pojok kanan atas.
                  </li>
                </ol>
              </div>
              <button
                type="button"
                onClick={handleDismiss}
                className="w-full rounded-2xl bg-navy-900 px-4 py-3 text-xs font-bold text-white hover:bg-navy-800 sm:text-sm"
              >
                Mengerti
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="rounded-2xl border border-navy-200 bg-navy-50/70 p-3.5 text-xs text-navy-900 space-y-1.5">
                <p className="flex items-center gap-1.5 font-extrabold">
                  <MonitorSmartphone className="h-4 w-4 text-accent-600" />
                  Cara Install dari Browser:
                </p>
                <p className="leading-relaxed text-slate-600">
                  Klik ikon <strong>Install (⊕)</strong> di sebelah kanan kotak
                  alamat URL browser (Chrome/Edge), atau buka menu browser{" "}
                  <strong>(⋮)</strong> lalu pilih{" "}
                  <strong>&ldquo;Install LavePOS&rdquo;</strong> /{" "}
                  <strong>&ldquo;Tambahkan ke Layar Utama&rdquo;</strong>.
                </p>
              </div>
              <button
                type="button"
                onClick={handleDismiss}
                className="w-full rounded-2xl bg-navy-900 px-4 py-3 text-xs font-bold text-white hover:bg-navy-800 sm:text-sm"
              >
                Tutup
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
